import bcrypt from 'bcryptjs';
import {
  findUserWithHashById,
  updateUserProfile,
} from '../repositories/userRepository.js';

const BCRYPT_ROUNDS = 10;

export const updateMe = async (req, res) => {
  try {
    const { firstname, lastname, currentPassword, newPassword } = req.body;
    let passwordHash;

    if (newPassword !== undefined) {
      const existingUser = await findUserWithHashById(req.user.id);
      if (!existingUser) {
        return res.status(404).json({
          message: 'User not found.',
          code: 404,
        });
      }

      const isCurrentValid = await bcrypt.compare(
        currentPassword,
        existingUser.password_hash
      );
      if (!isCurrentValid) {
        return res.status(401).json({
          message: 'Current password is incorrect.',
          code: 401,
        });
      }

      passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    }

    const updatedUser = await updateUserProfile({
      id: req.user.id,
      firstname,
      lastname,
      passwordHash,
    });

    if (!updatedUser) {
      return res.status(404).json({
        message: 'User not found.',
        code: 404,
      });
    }

    return res.status(200).json({
      message: 'Profile updated successfully.',
      user: updatedUser,
    });
  } catch (error) {
    if (error?.code === '22P02') {
      return res.status(400).json({
        message: 'Bad Request: Invalid UUID format.',
        code: 400,
      });
    }

    if (error?.code === '23505') {
      return res.status(409).json({
        message: 'Conflict: Duplicate value violates unique constraint.',
        code: 409,
      });
    }

    console.error('userController.updateMe error:', error);
    return res.status(500).json({
      message: 'Internal Server Error: An unexpected error occurred.',
      code: 500,
    });
  }
};
