import pool from '../db.js';

const EVENT_COLUMNS = `
  id,
  organization_id,
  created_by,
  title,
  location,
  description,
  deadline,
  capacity,
  current_count,
  created_at,
  updated_at
`;

const UPDATABLE_FIELDS = [
  'title',
  'location',
  'description',
  'deadline',
  'capacity',
];

export const insertEvent = async ({
  organizationId,
  createdBy,
  title,
  location,
  description = null,
  deadline,
  capacity,
}) => {
  const { rows } = await pool.query(
    `INSERT INTO events (
       organization_id,
       created_by,
       title,
       location,
       description,
       deadline,
       capacity
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${EVENT_COLUMNS}`,
    [
      organizationId,
      createdBy,
      title,
      location,
      description ?? null,
      deadline,
      capacity,
    ]
  );

  return rows[0];
};

export const findEventsByOrganization = async ({ organizationId }) => {
  const { rows } = await pool.query(
    `SELECT
       ${EVENT_COLUMNS}
     FROM events
     WHERE organization_id = $1
     ORDER BY deadline ASC`,
    [organizationId]
  );

  return rows;
};

export const findEventByIdAndOrganization = async ({ id, organizationId }) => {
  const { rows } = await pool.query(
    `SELECT
       ${EVENT_COLUMNS}
     FROM events
     WHERE id = $1
       AND organization_id = $2`,
    [id, organizationId]
  );

  return rows[0] ?? null;
};

/**
 * Atomically updates an event scoped by id and organization_id.
 * Locks the row to guarantee capacity cannot drop below current_count concurrently.
 */
export const updateEventByIdAndOrganization = async ({
  id,
  organizationId,
  fields,
}) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const existingResult = await client.query(
      `SELECT id, capacity, current_count
       FROM events
       WHERE id = $1 AND organization_id = $2
       FOR UPDATE`,
      [id, organizationId]
    );

    if (existingResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return { status: 'not_found' };
    }

    const existing = existingResult.rows[0];
    if (
      fields.capacity !== undefined &&
      fields.capacity < existing.current_count
    ) {
      await client.query('ROLLBACK');
      return {
        status: 'capacity_conflict',
        currentCount: existing.current_count,
      };
    }

    const setClauses = [];
    const values = [id, organizationId];
    let paramIndex = 3;

    for (const key of UPDATABLE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(fields, key) && fields[key] !== undefined) {
        setClauses.push(`${key} = $${paramIndex}`);
        values.push(fields[key]);
        paramIndex += 1;
      }
    }

    setClauses.push('updated_at = NOW()');

    const updatedResult = await client.query(
      `UPDATE events
       SET ${setClauses.join(', ')}
       WHERE id = $1 AND organization_id = $2
       RETURNING ${EVENT_COLUMNS}`,
      values
    );

    await client.query('COMMIT');
    return { status: 'updated', event: updatedResult.rows[0] };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
};

export const deleteEventByIdAndOrganization = async ({
  id,
  organizationId,
}) => {
  const { rows } = await pool.query(
    `DELETE FROM events
     WHERE id = $1 AND organization_id = $2
     RETURNING id, organization_id, title`,
    [id, organizationId]
  );

  return rows[0] ?? null;
};
