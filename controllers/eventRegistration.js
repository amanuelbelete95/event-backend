import pool from '../db.js';
import { isValidUuidV4 } from '../validators/eventValidator.js';

export const registerToEvent = async (req, res) => {
  const client = await pool.connect();
  let inTransaction = false;

  try {
    const { event_id, reason, position } = req.body;
    const userId = req.user.id;
    const organizationId = req.organizationId;

    if (!event_id || !reason || typeof reason !== 'string' || !reason.trim()) {
      return res.status(400).json({
        message: 'event_id and reason are required.',
        code: 400,
      });
    }

    if (!isValidUuidV4(event_id)) {
      return res.status(400).json({
        message: 'event_id must be a valid UUID v4.',
        code: 400,
      });
    }

    await client.query('BEGIN');
    inTransaction = true;

    const eventResult = await client.query(
      `SELECT id, organization_id, title, location, description, deadline, capacity, current_count
       FROM events
       WHERE id = $1 AND organization_id = $2
       FOR UPDATE`,
      [event_id, organizationId]
    );

    if (eventResult.rows.length === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(404).json({
        message: 'Event not found in your organization.',
        code: 404,
      });
    }

    const event = eventResult.rows[0];
    if (new Date(event.deadline) <= new Date()) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(400).json({
        message: 'Event deadline has passed. Registration is closed.',
        code: 400,
      });
    }

    if (event.current_count >= event.capacity) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(409).json({
        message: 'Event capacity reached. Registration is closed.',
        code: 409,
      });
    }

    const registrationResult = await client.query(
      `INSERT INTO registrations (event_id, user_id, reason, position)
       VALUES ($1, $2, $3, $4)
       RETURNING id, event_id, user_id, registered_on, position, reason`,
      [event_id, userId, reason.trim(), position ?? null]
    );

    const updatedEventResult = await client.query(
      `UPDATE events
       SET current_count = current_count + 1, updated_at = NOW()
       WHERE id = $1 AND organization_id = $2
       RETURNING id, organization_id, created_by, title, location, description, deadline, capacity, current_count, created_at, updated_at`,
      [event_id, organizationId]
    );

    await client.query('COMMIT');
    inTransaction = false;

    return res.status(201).json({
      ...registrationResult.rows[0],
      event: updatedEventResult.rows[0],
    });
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK').catch(() => {});
    }

    if (error?.code === '23505') {
      return res.status(409).json({
        message: 'User already registered for this event.',
        code: 409,
      });
    }

    if (error?.code === '23514') {
      return res.status(409).json({
        message: 'Event capacity reached. Registration is closed.',
        code: 409,
      });
    }

    if (error?.code === '22P02' || error?.code === '23503') {
      return res.status(400).json({
        message: 'Invalid event or user reference.',
        code: 400,
      });
    }

    console.error('registerToEvent error:', error);
    return res.status(500).json({
      message: 'Internal Server Error: An unexpected error occurred.',
      code: 500,
    });
  } finally {
    client.release();
  }
};

export const getallRegisteredEvents = async (req, res) => {
  try {
    const userId = req.user.id;
    const organizationId = req.organizationId;

    const result = await pool.query(
      `SELECT
         r.id,
         r.event_id,
         r.user_id,
         r.registered_on,
         r.position,
         r.reason,
         e.organization_id,
         e.title,
         e.description,
         e.deadline,
         e.location,
         e.capacity,
         e.current_count
       FROM registrations r
       JOIN events e ON r.event_id = e.id
       WHERE r.user_id = $1
         AND e.organization_id = $2
       ORDER BY e.deadline ASC`,
      [userId, organizationId]
    );

    const now = new Date();
    const eventsWithStatus = result.rows.map((row) => ({
      ...row,
      status: new Date(row.deadline) < now ? 'completed' : 'upcoming',
    }));

    return res.status(200).json(eventsWithStatus);
  } catch (error) {
    if (error?.code === '22P02') {
      return res.status(400).json({
        message: 'Invalid UUID format.',
        code: 400,
      });
    }

    console.error('getallRegisteredEvents error:', error);
    return res.status(500).json({
      message: 'Internal Server Error: An unexpected error occurred.',
      code: 500,
    });
  }
};

export const checkUserRegistration = async (req, res) => {
  try {
    const eventId = req.query.eventId;
    const userId = req.query.userId ?? req.user.id;
    const organizationId = req.organizationId;

    if (!eventId || !userId) {
      return res.status(400).json({
        message: 'eventId and userId are required.',
        code: 400,
      });
    }

    if (!isValidUuidV4(eventId) || !isValidUuidV4(userId)) {
      return res.status(400).json({
        message: 'eventId and userId must be valid UUID v4 values.',
        code: 400,
      });
    }

    const result = await pool.query(
      `SELECT 1
       FROM registrations r
       JOIN events e ON e.id = r.event_id
       WHERE r.event_id = $1
         AND r.user_id = $2
         AND e.organization_id = $3`,
      [eventId, userId, organizationId]
    );

    return res.status(200).json({ hasRegistered: result.rows.length > 0 });
  } catch (error) {
    if (error?.code === '22P02') {
      return res.status(400).json({
        message: 'Invalid UUID format.',
        code: 400,
      });
    }

    console.error('checkUserRegistration error:', error);
    return res.status(500).json({
      message: 'Internal Server Error: An unexpected error occurred.',
      code: 500,
    });
  }
};
