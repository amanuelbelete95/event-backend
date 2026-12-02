import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import {
  getMe,
  logInUser,
  registerUser,
} from './controllers/authController.js';
import {
  deleteUser,
  getUser,
  getallUsers,
  updateUser,
} from './controllers/userController.js';
import { authenticate } from './middleware/authMiddleware.js';
import eventRoutes from './routes/eventRoutes.js';
import registrationRoutes from './routes/registrationRoutes.js';

const app = express();
app.use(cors());
app.use(express.json());
const PORT = process.env.PORT || 4000;

// Auth routes
app.post('/api/register', registerUser);
app.post('/api/login', logInUser);

// User routes
app.get('/api/me', authenticate, getMe);
app.get('/api/users', getallUsers);
app.put('/api/users/:id', updateUser);
app.get('/api/users/:id', getUser);
app.delete('/api/users/:id/delete', deleteUser);

// Multi-tenant Event & Registration routes
app.use('/api/events', eventRoutes);
app.use('/api', registrationRoutes);

app.listen(PORT, () => {
  console.log(`Server has started on port ${PORT}`);
});
