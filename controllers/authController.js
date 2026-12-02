import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pool from '../db.js';

const createUser = async (firstname, lastname, username, hashedPassword) => {
  const { rows } = await pool.query(
    `INSERT INTO users (firstname, lastname, username, password)
     VALUES ($1, $2, $3, $4)
     RETURNING id, firstname, lastname, username, role, created_at`,
    [firstname ?? null, lastname ?? null, username, hashedPassword]
  );
  return rows[0];
};

export const registerUser = async (req, res) => {
  try {
    const { firstname, lastname, username, password, confirmPassword } =
      req.body;

    if (!username || !password || !confirmPassword) {
      return res.status(400).json({
        message: 'Please provide username, password, and confirmPassword.',
        code: 400,
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        message: 'Passwords do not match.',
        code: 400,
      });
    }

    const existingUser = await pool.query(
      'SELECT id FROM users WHERE username = $1',
      [username]
    );
    if (existingUser.rows.length > 0) {
      return res.status(409).json({
        message: 'User already exists.',
        code: 409,
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = await createUser(
      firstname,
      lastname,
      username,
      hashedPassword
    );

    return res.status(201).json({
      message: `User ${newUser.username} created successfully.`,
      user: newUser,
    });
  } catch (error) {
    if (error?.code === '23505') {
      return res.status(409).json({
        message: 'User already exists.',
        code: 409,
      });
    }

    console.error('Registration error:', error);
    return res.status(500).json({
      message: 'Internal server error',
      code: 500,
    });
  }
};

export const logInUser = async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({
        message: 'Please provide username and password.',
        code: 400,
      });
    }

    const userResult = await pool.query(
      `SELECT id, firstname, lastname, username, password, role, created_at
       FROM users
       WHERE username = $1`,
      [username]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        message: "The user doesn't exist.",
        code: 404,
      });
    }

    const userRecord = userResult.rows[0];
    const isMatch = await bcrypt.compare(password, userRecord.password);
    if (!isMatch) {
      return res.status(401).json({
        message: 'Invalid credentials.',
        code: 401,
      });
    }

    if (!process.env.JWT_SECRET) {
      throw new Error('JWT_SECRET is not defined in .env');
    }

    const orgMembership = await pool.query(
      `SELECT organization_id
       FROM organization_members
       WHERE user_id = $1
       ORDER BY created_at ASC
       LIMIT 1`,
      [userRecord.id]
    );
    const activeOrganizationId =
      orgMembership.rows[0]?.organization_id ?? null;

    const token = jwt.sign(
      {
        id: userRecord.id,
        role: userRecord.role,
        activeOrganizationId,
      },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const { password: _removed, ...safeUser } = userRecord;

    return res.status(200).json({
      token,
      user: {
        ...safeUser,
        activeOrganizationId,
      },
      message: 'You have successfully logged in.',
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({
      message: 'Internal server error',
      code: 500,
    });
  }
};

export const getMe = async (req, res) => {
  try {
    const user = await pool.query(
      'SELECT id, firstname, lastname, username, role, created_at FROM users WHERE id = $1',
      [req.user.id]
    );

    if (user.rows.length === 0) {
      return res.status(404).json({
        message: 'User not found.',
        code: 404,
      });
    }

    return res.status(200).json({
      ...user.rows[0],
      activeOrganizationId: req.user.activeOrganizationId ?? null,
    });
  } catch (error) {
    if (error?.code === '22P02') {
      return res.status(400).json({
        message: 'Invalid user ID.',
        code: 400,
      });
    }

    console.error('getMe error:', error);
    return res.status(500).json({
      message: 'Internal server error',
      code: 500,
    });
  }
};
