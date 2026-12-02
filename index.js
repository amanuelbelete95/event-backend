import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import {
  getMe,
  logInUser,
  registerUser,
} from './controllers/authController.js';
import {
  checkUserRegistration,
  getallRegisteredEvents,
  registerToEvent,
} from './controllers/eventRegistration.js';
import {
  deleteUser,
  getUser,
  getallUsers,
  updateUser,
} from './controllers/userController.js';
import {
  authenticate,
  resolveOrganization,
} from './middleware/authMiddleware.js';
import eventRoutes from './routes/eventRoutes.js';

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

// Multi-tenant Event routes
app.use('/api/events', eventRoutes);

// Event Registration routes (tenant-scoped)
app.post(
  '/api/event-register',
  authenticate,
  resolveOrganization(['owner', 'admin', 'member']),
  registerToEvent
);
app.get(
  '/api/event-register',
  authenticate,
  resolveOrganization(['owner', 'admin', 'member']),
  getallRegisteredEvents
);
app.get(
  '/api/event-register/check',
  authenticate,
  resolveOrganization(['owner', 'admin', 'member']),
  checkUserRegistration
);

app.listen(PORT, () => {
  console.log(`Server has started on port ${PORT}`);
});
