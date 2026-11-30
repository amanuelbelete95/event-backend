import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import {
  logInUser,
  getMe,
  registerUser,
} from './controllers/authController.js';
import {
  createEvent,
  deleteEvent,
  getallEvents,
  getSingleEvent,
  updateEvent,
} from './controllers/eventController.js';
import {
  checkUserRegistration,
  getallRegisteredEvents,
  registerToEvent,
} from './controllers/eventRegistration.js';
import {
  deleteUser,
  getallUsers,
  getUser,
  updateUser,
} from './controllers/userController.js';
import { verifyToken } from './middleware/auth.js';

// Configure express app
const app = express();
app.use(cors());
app.use(express.json());
const PORT = 4000;

// Auth route
app.post('/api/register', registerUser);
app.post('/api/login', logInUser);

// User route
app.get('/api/me', getMe);
app.get('/api/users', getallUsers);

// Update a user
app.put('/api/users/:id', updateUser);
// Get a single user
app.get('/api/users/:id', getUser);
// Delete a user
app.delete('/api/users/:id/delete', deleteUser);
// Event Route
app.post('/api/events', createEvent);
// get All Events
app.get('/api/events', getallEvents);
// get single event
app.get('/api/events/:id', getSingleEvent);
// Update an event
app.put('/api/events/:id/update', updateEvent);
// delete event
app.delete('/api/events/:id/delete', deleteEvent);

// Event Registration route
app.post('/api/events/:id/register', verifyToken, registerToEvent);
// app.get('/api/event/:id/registrations', getallRegisteredEvents);
// app.get('/api/event/:id/registrations/check', checkUserRegistration);

app.listen(PORT, () => {
  console.log('Server has started');
});
