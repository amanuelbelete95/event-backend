import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { ensureDatabaseSchema } from './db.js';
import authRoutes from './routes/authRoutes.js';
import eventRoutes from './routes/eventRoutes.js';
import organizationRoutes from './routes/organizationRoutes.js';
import registrationRoutes from './routes/registrationRoutes.js';
import userRoutes from './routes/userRoutes.js';

const app = express();
app.use(cors());
app.use(express.json());
const PORT = process.env.PORT || 4000;

// Auth & User routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);

// Organization & RBAC routes
app.use('/api/organizations', organizationRoutes);

// Multi-tenant Event & Registration routes
app.use('/api/events', eventRoutes);
app.use('/api', registrationRoutes);

const startServer = async () => {
  try {
    await ensureDatabaseSchema();
    app.listen(PORT, () => {
      console.log(`Server has started on port ${PORT}`);
    });
  } catch (error) {
    console.error('Failed to initialize database schema:', error);
    process.exit(1);
  }
};

startServer();
