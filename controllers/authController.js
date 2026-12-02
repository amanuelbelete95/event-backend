import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  findUserByEmailWithHash,
  findUserById,
  findUserOrganizations,
  insertUser,
} from '../repositories/userRepository.js';

const BCRYPT_ROUNDS = 10;

const signAccessToken = ({ id, email, activeOrganizationId = null }) => {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not defined in .env');
  }

  return jwt.sign(
    {
      id,
      email,
      activeOrganizationId,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '1h' }
  );
};

const handleAuthPgError = (res, error, operation) => {
  if (error?.code === '22P02') {
    return res.status(400).json({
      message: 'Bad Request: Invalid UUID format.',
      code: 400,
    });
  }

  if (error?.code === '23505') {
    return res.status(409).json({
      message: 'Conflict: An account with this email already exists.',
      code: 409,
    });
  }

  console.error(`authController.${operation} error:`, error);
  return res.status(500).json({
    message: 'Internal Server Error: An unexpected error occurred.',
    code: 500,
  });
};

export const registerUser = async (req, res) => {
  try {
    const { firstname, lastname, email, password } = req.body;
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const newUser = await insertUser({
      firstname,
      lastname,
      email,
      passwordHash,
    });

    const token = signAccessToken({
      id: newUser.id,
      email: newUser.email,
      activeOrganizationId: null,
    });

    return res.status(201).json({
      message: 'User registered successfully.',
      token,
      user: newUser,
      organizations: [],
      activeOrganizationId: null,
    });
  } catch (error) {
    return handleAuthPgError(res, error, 'registerUser');
  }
};

export const logInUser = async (req, res) => {
  try {
    const { email, password } = req.body;
    const userRecord = await findUserByEmailWithHash(email);

    if (!userRecord) {
      return res.status(401).json({
        message: 'Invalid email or password.',
        code: 401,
      });
    }

    const isMatch = await bcrypt.compare(password, userRecord.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        message: 'Invalid email or password.',
        code: 401,
      });
    }

    const organizations = await findUserOrganizations(userRecord.id);
    const activeOrganizationId = organizations[0]?.organization_id ?? null;

    const token = signAccessToken({
      id: userRecord.id,
      email: userRecord.email,
      activeOrganizationId,
    });

    const { password_hash: _removed, ...safeUser } = userRecord;

    return res.status(200).json({
      message: 'You have successfully logged in.',
      token,
      user: safeUser,
      organizations,
      activeOrganizationId,
    });
  } catch (error) {
    return handleAuthPgError(res, error, 'logInUser');
  }
};

export const getMe = async (req, res) => {
  try {
    const [user, organizations] = await Promise.all([
      findUserById(req.user.id),
      findUserOrganizations(req.user.id),
    ]);

    if (!user) {
      return res.status(404).json({
        message: 'User not found.',
        code: 404,
      });
    }

    const activeOrganizationId =
      req.user.activeOrganizationId ??
      organizations[0]?.organization_id ??
      null;

    return res.status(200).json({
      user,
      organizations,
      activeOrganizationId,
    });
  } catch (error) {
    return handleAuthPgError(res, error, 'getMe');
  }
};
