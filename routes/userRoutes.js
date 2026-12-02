import { Router } from 'express';
import { updateMe } from '../controllers/userController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { updateMeSchema } from '../validators/authValidator.js';
import { validate } from '../validators/eventValidator.js';

const router = Router();

router.patch('/me', authenticate, validate({ body: updateMeSchema }), updateMe);

export default router;
