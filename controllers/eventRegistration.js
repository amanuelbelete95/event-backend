import pool from '../db.js';
import jwt from 'jsonwebtoken';

export const registerToEvent = async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const userId = req.user?.id;
    const { reason, position } = req.body;

    if (!id) {
      return res.status(400).json({ message: 'Event ID is required in URL parameters' });
    }

    if (!reason || !reason.trim()) {
      return res.status(400).json({ message: 'Reason is required for registration' });
    }

    await client.query('BEGIN');

    // 1. Lock and fetch event row to prevent concurrent capacity overbooking
    const eventResult = await client.query(
      `SELECT * FROM event WHERE id = $1 FOR UPDATE`,
      [id]
    );

    if (eventResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Event not found' });
    }

    const event = eventResult.rows[0];

    // 2. Validate event status
    if (event.event_status !== 'published') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Event is not published' });
    }

    // 3. Validate event date
    const eventDate = new Date(event.event_date);
    const currentDate = new Date();
    if (eventDate < currentDate) {
      await client.query('ROLLBACK');
      return res
        .status(400)
        .json({ message: 'Event date has passed. Registration is closed.' });
    }

    // 4. Validate capacity if set
    if (event.capacity !== null && event.capacity !== undefined) {
      const currentRegistrationCount = event.registration_count || 0;
      if (currentRegistrationCount >= event.capacity) {
        await client.query('ROLLBACK');
        return res
          .status(400)
          .json({ message: 'Event capacity reached. Registration is closed.' });
      }
    }

    // 5. Fetch user profile (excluding sensitive fields like password)
    const userResult = await client.query(
      `SELECT id, firstname, lastname, username, role FROM users WHERE id = $1`,
      [userId]
    );

    if (userResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'User not found' });
    }

    // 6. Check if user already registered for this event
    const registeredEvents = await client.query(
      `SELECT id FROM event_registration WHERE event_id = $1 AND user_id = $2`,
      [id, userId]
    );

    if (registeredEvents.rows.length > 0) {
      await client.query('ROLLBACK');
      return res
        .status(409)
        .json({ message: 'User already registered for this event' });
    }

    // 7. Insert registration
    const registration = await client.query(
      `INSERT INTO event_registration (event_id, user_id, reason, position, registered_on)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
       RETURNING *`,
      [id, userId, reason.trim(), position ? position.trim() : null]
    );

    // 8. Increment event registration_count atomically
    const updatedEventResult = await client.query(
      `UPDATE event SET registration_count = COALESCE(registration_count, 0) + 1 WHERE id = $1 RETURNING *`,
      [id]
    );

    await client.query('COMMIT');

    const registrationData = registration.rows[0];
    registrationData.event = updatedEventResult.rows[0];
    registrationData.user = userResult.rows[0];

    return res.status(201).json({
      message: 'Successfully registered for event',
      registration: registrationData,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Registration error:', error);

    // Handle Postgres unique constraint violation
    if (error.code === '23505') {
      return res
        .status(409)
        .json({ message: 'User already registered for this event' });
    }

    return res.status(500).json({
      message: 'Internal Server Error: An unexpected error occurred.',
      code: 500,
    });
  } finally {
    client.release();
  }
};

// get all registered events for a user that signed in:
// export const getallRegisteredEvents = async (req, res) => {
//   try {
//     const token = req.headers.authorization?.split(' ')[1];
//     if (!token) {
//       return res.status(401).json({ message: 'Unauthorized' });
//     }

//     const decoded = jwt.verify(token, process.env.JWT_SECRET);
//     const userId = decoded.id;

//     const result = await pool.query(
//       `SELECT er.*, e.name, e.description, e.event_date, e.location, e.capacity, e.registration_count, e.event_status
//        FROM event_registration er
//        JOIN event e ON er.event_id = e.id
//        WHERE er.user_id = $1`,
//       [userId]
//     );

//     if (result.rows.length === 0) {
//       return res.status(404).json({
//         message: 'No registered event found.',
//         code: 404,
//       });
//     }

//     return res.json(result.rows);
//   } catch (error) {
//     console.log('error', error);
//     return res.status(500).json({
//       message: 'Internal Server Error: An unexpected error occurred.',
//       code: 500,
//     });
//   }
// };

export const getallRegisteredEvents = async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded.id;

    const result = await pool.query(
      `SELECT er.*, e.name, e.description, e.event_date, e.location, 
              e.capacity, e.registration_count, e.event_status
       FROM event_registration er
       LEFT JOIN event e ON er.event_id = e.id
       WHERE er.user_id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'No registered event found.',
        code: 404,
      });
    }

    const now = new Date();

    const eventsWithStatus = result.rows.map((event) => {
      let status;
      // 1. Event removed (no matching event row)
      if (!event.event_date) {
        status = 'removed';
      } 
      // 2. Completed
      else if (new Date(event.event_date) < now) {
        status = 'completed';
      } 
      // 3. Upcoming
      else {
        status = 'upcoming';
      }

      return {
        ...event,
        status,
      };
    });

    return res.json(eventsWithStatus);

  } catch (error) {
    console.log('error', error);
    return res.status(500).json({
      message: 'Internal Server Error: An unexpected error occurred.',
      code: 500,
    });
  }
};

export const checkUserRegistration = async (req, res) => {
  try {
    const { eventId, userId } = req.query;

    if (!eventId || !userId) {
      return res
        .status(400)
        .json({ message: 'eventId and userId are required' });
    }

    const result = await pool.query(
      `select * from event_registration where event_id = $1 and user_id = $2`,
      [eventId, userId]
    );

    const hasRegistered = result.rows.length > 0;
    res.json({ hasRegistered });
  } catch (error) {
    console.log('error', error);
    return res.status(500).json({
      message: 'Internal Server Error: An unexpected error occurred.',
      code: 500,
    });
  }
};
