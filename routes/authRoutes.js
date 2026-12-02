import { Router } from 'express';
import {
  getMe,
  logInUser,
  registerUser,
} from '../controllers/authController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { loginSchema, registerSchema } from '../validators/authValidator.js';
import { validate } from '../validators/eventValidator.js';

const router = Router();

router.post('/register', validate({ body: registerSchema }), registerUser);
router.post('/login', validate({ body: loginSchema }), logInUser);
router.get('/me', authenticate, getMe);

export default router;
