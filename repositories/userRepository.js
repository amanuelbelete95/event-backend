import pool from '../db.js';

const SAFE_USER_COLUMNS = `
  id,
  firstname,
  lastname,
  email,
  created_at,
  updated_at
`;

export const insertUser = async ({
  firstname = null,
  lastname = null,
  email,
  passwordHash,
}) => {
  const { rows } = await pool.query(
    `INSERT INTO users (firstname, lastname, email, password_hash)
     VALUES ($1, $2, $3, $4)
     RETURNING ${SAFE_USER_COLUMNS}`,
    [firstname ?? null, lastname ?? null, email, passwordHash]
  );

  return rows[0];
};

export const findUserByEmailWithHash = async (email) => {
  const { rows } = await pool.query(
    `SELECT
       id,
       firstname,
       lastname,
       email,
       password_hash,
       created_at,
       updated_at
     FROM users
     WHERE email = $1`,
    [email]
  );

  return rows[0] ?? null;
};

export const findUserById = async (id) => {
  const { rows } = await pool.query(
    `SELECT ${SAFE_USER_COLUMNS}
     FROM users
     WHERE id = $1`,
    [id]
  );

  return rows[0] ?? null;
};

export const findUserWithHashById = async (id) => {
  const { rows } = await pool.query(
    `SELECT
       id,
       firstname,
       lastname,
       email,
       password_hash,
       created_at,
       updated_at
     FROM users
     WHERE id = $1`,
    [id]
  );

  return rows[0] ?? null;
};

export const findUserOrganizations = async (userId) => {
  const { rows } = await pool.query(
    `SELECT
       om.organization_id,
       o.name AS organization_name,
       o.slug,
       o.is_verified,
       om.role
     FROM organization_members om
     JOIN organizations o ON o.id = om.organization_id
     WHERE om.user_id = $1
     ORDER BY om.created_at ASC`,
    [userId]
  );

  return rows;
};

export const updateUserProfile = async ({
  id,
  firstname,
  lastname,
  passwordHash,
}) => {
  const setClauses = [];
  const values = [id];
  let paramIndex = 2;

  if (firstname !== undefined) {
    setClauses.push(`firstname = $${paramIndex}`);
    values.push(firstname);
    paramIndex += 1;
  }

  if (lastname !== undefined) {
    setClauses.push(`lastname = $${paramIndex}`);
    values.push(lastname);
    paramIndex += 1;
  }

  if (passwordHash !== undefined) {
    setClauses.push(`password_hash = $${paramIndex}`);
    values.push(passwordHash);
    paramIndex += 1;
  }

  setClauses.push('updated_at = NOW()');

  const { rows } = await pool.query(
    `UPDATE users
     SET ${setClauses.join(', ')}
     WHERE id = $1
     RETURNING ${SAFE_USER_COLUMNS}`,
    values
  );

  return rows[0] ?? null;
};
