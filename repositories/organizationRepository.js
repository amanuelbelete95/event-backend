import crypto from 'node:crypto';
import pool from '../db.js';

const ORGANIZATION_COLUMNS = `
  id,
  name,
  slug,
  is_verified,
  created_at,
  updated_at
`;

const MEMBER_COLUMNS = `
  id,
  organization_id,
  user_id,
  role,
  invited_by,
  created_at,
  updated_at
`;

const slugifyName = (name) => {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 88);

  return base.length >= 2 ? base : 'org';
};

/**
 * Atomically creates an organization and assigns the creator as its founding owner.
 * If slug was omitted, retries with a random suffix on uniqueness collision.
 */
export const createOrganizationWithOwner = async ({
  name,
  slug,
  ownerUserId,
}) => {
  const client = await pool.connect();
  let inTransaction = false;

  try {
    await client.query('BEGIN');
    inTransaction = true;

    const isExplicitSlug = Boolean(slug);
    const baseSlug = slug || slugifyName(name);
    const maxAttempts = isExplicitSlug ? 1 : 5;
    let organization = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const candidateSlug =
        attempt === 1
          ? baseSlug
          : `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;

      await client.query('SAVEPOINT sp_insert_org');
      try {
        const orgResult = await client.query(
          `INSERT INTO organizations (name, slug)
           VALUES ($1, $2)
           RETURNING ${ORGANIZATION_COLUMNS}`,
          [name, candidateSlug]
        );
        await client.query('RELEASE SAVEPOINT sp_insert_org');
        organization = orgResult.rows[0];
        break;
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT sp_insert_org');

        if (err?.code === '23505') {
          if (isExplicitSlug || attempt === maxAttempts) {
            await client.query('ROLLBACK');
            inTransaction = false;
            return { status: 'slug_conflict' };
          }
          continue;
        }

        throw err;
      }
    }

    const memberResult = await client.query(
      `INSERT INTO organization_members (
         organization_id,
         user_id,
         role,
         invited_by
       )
       VALUES ($1, $2, 'owner', NULL)
       RETURNING ${MEMBER_COLUMNS}`,
      [organization.id, ownerUserId]
    );

    await client.query('COMMIT');
    inTransaction = false;

    return {
      status: 'created',
      organization,
      membership: memberResult.rows[0],
    };
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw error;
  } finally {
    client.release();
  }
};

export const findOrganizationsByUserId = async (userId) => {
  const { rows } = await pool.query(
    `SELECT
       o.id,
       o.name,
       o.slug,
       o.is_verified,
       o.created_at,
       o.updated_at,
       om.role,
       om.created_at AS joined_at
     FROM organization_members om
     JOIN organizations o ON o.id = om.organization_id
     WHERE om.user_id = $1
     ORDER BY o.created_at ASC`,
    [userId]
  );

  return rows;
};

export const findOrganizationWithMembership = async ({
  organizationId,
  userId,
}) => {
  const { rows } = await pool.query(
    `SELECT
       o.id,
       o.name,
       o.slug,
       o.is_verified,
       o.created_at,
       o.updated_at,
       om.role
     FROM organizations o
     JOIN organization_members om
       ON om.organization_id = o.id
      AND om.user_id = $2
     WHERE o.id = $1`,
    [organizationId, userId]
  );

  return rows[0] ?? null;
};

export const updateOrganizationById = async ({
  organizationId,
  name,
  slug,
}) => {
  const setClauses = [];
  const values = [organizationId];
  let paramIndex = 2;

  if (name !== undefined) {
    setClauses.push(`name = $${paramIndex}`);
    values.push(name);
    paramIndex += 1;
  }

  if (slug !== undefined) {
    setClauses.push(`slug = $${paramIndex}`);
    values.push(slug);
    paramIndex += 1;
  }

  setClauses.push('updated_at = NOW()');

  const { rows } = await pool.query(
    `UPDATE organizations
     SET ${setClauses.join(', ')}
     WHERE id = $1
     RETURNING ${ORGANIZATION_COLUMNS}`,
    values
  );

  return rows[0] ?? null;
};

export const listOrganizationMembers = async (organizationId) => {
  const { rows } = await pool.query(
    `SELECT
       om.id,
       om.organization_id,
       om.user_id,
       om.role,
       om.invited_by,
       om.created_at,
       om.updated_at,
       u.email,
       u.firstname,
       u.lastname
     FROM organization_members om
     JOIN users u ON u.id = om.user_id
     WHERE om.organization_id = $1
     ORDER BY
       CASE om.role
         WHEN 'owner' THEN 1
         WHEN 'admin' THEN 2
         ELSE 3
       END,
       om.created_at ASC`,
    [organizationId]
  );

  return rows;
};

export const addOrganizationMemberByEmail = async ({
  organizationId,
  email,
  role,
  invitedBy,
}) => {
  const userResult = await pool.query(
    `SELECT id, email, firstname, lastname
     FROM users
     WHERE email = $1`,
    [email]
  );

  if (userResult.rows.length === 0) {
    return { status: 'user_not_found' };
  }

  const targetUser = userResult.rows[0];

  try {
    const memberResult = await pool.query(
      `INSERT INTO organization_members (
         organization_id,
         user_id,
         role,
         invited_by
       )
       VALUES ($1, $2, $3, $4)
       RETURNING ${MEMBER_COLUMNS}`,
      [organizationId, targetUser.id, role, invitedBy]
    );

    return {
      status: 'added',
      member: {
        ...memberResult.rows[0],
        email: targetUser.email,
        firstname: targetUser.firstname,
        lastname: targetUser.lastname,
      },
    };
  } catch (error) {
    if (error?.code === '23505') {
      return { status: 'already_member' };
    }
    throw error;
  }
};

/**
 * Serializes membership mutations on an organization via FOR UPDATE on the parent row
 * and guards against leaving the organization with zero owners.
 */
const withMemberOwnerGuard = async ({
  organizationId,
  memberId,
  shouldCheckLastOwner,
  mutate,
}) => {
  const client = await pool.connect();
  let inTransaction = false;

  try {
    await client.query('BEGIN');
    inTransaction = true;

    await client.query(
      `SELECT id FROM organizations WHERE id = $1 FOR UPDATE`,
      [organizationId]
    );

    const targetResult = await client.query(
      `SELECT ${MEMBER_COLUMNS}
       FROM organization_members
       WHERE id = $1 AND organization_id = $2
       FOR UPDATE`,
      [memberId, organizationId]
    );

    if (targetResult.rows.length === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { status: 'not_found' };
    }

    const targetMember = targetResult.rows[0];

    if (shouldCheckLastOwner(targetMember)) {
      const ownerCountResult = await client.query(
        `SELECT COUNT(*)::int AS owner_count
         FROM organization_members
         WHERE organization_id = $1 AND role = 'owner'`,
        [organizationId]
      );

      if (ownerCountResult.rows[0].owner_count <= 1) {
        await client.query('ROLLBACK');
        inTransaction = false;
        return { status: 'last_owner_conflict' };
      }
    }

    const outcome = await mutate(client);
    await client.query('COMMIT');
    inTransaction = false;

    return outcome;
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw error;
  } finally {
    client.release();
  }
};

export const updateOrganizationMemberRole = ({
  organizationId,
  memberId,
  role,
}) =>
  withMemberOwnerGuard({
    organizationId,
    memberId,
    shouldCheckLastOwner: (target) =>
      target.role === 'owner' && role !== 'owner',
    mutate: async (client) => {
      const { rows } = await client.query(
        `UPDATE organization_members
         SET role = $1,
             updated_at = NOW()
         WHERE id = $2 AND organization_id = $3
         RETURNING ${MEMBER_COLUMNS}`,
        [role, memberId, organizationId]
      );

      return { status: 'updated', member: rows[0] };
    },
  });

export const removeOrganizationMember = ({ organizationId, memberId }) =>
  withMemberOwnerGuard({
    organizationId,
    memberId,
    shouldCheckLastOwner: (target) => target.role === 'owner',
    mutate: async (client) => {
      const { rows } = await client.query(
        `DELETE FROM organization_members
         WHERE id = $1 AND organization_id = $2
         RETURNING ${MEMBER_COLUMNS}`,
        [memberId, organizationId]
      );

      return { status: 'deleted', member: rows[0] };
    },
  });
