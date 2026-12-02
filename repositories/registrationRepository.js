import crypto from 'node:crypto';
import pool from '../db.js';

const TICKET_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

const generateTicketCode = () => {
  const bytes = crypto.randomBytes(8);
  let suffix = '';
  for (let i = 0; i < 8; i += 1) {
    suffix += TICKET_ALPHABET[bytes[i] % TICKET_ALPHABET.length];
  }
  return `EVT-${suffix}`;
};

const REGISTRATION_COLUMNS = `
  id,
  event_id,
  attendee_name,
  phone_number,
  email,
  ticket_code,
  qr_token,
  status,
  payment_status,
  payment_ref,
  checked_in_at,
  checked_in_by,
  created_at,
  updated_at
`;

/**
 * Atomically registers a guest for an event inside a transaction with FOR UPDATE row locking.
 */
export const registerGuestForEvent = async ({
  eventId,
  attendeeName,
  phoneNumber,
  email = null,
}) => {
  const client = await pool.connect();
  let inTransaction = false;

  try {
    await client.query('BEGIN');
    inTransaction = true;

    const eventResult = await client.query(
      `SELECT id, organization_id, title, location, deadline, capacity, current_count
       FROM events
       WHERE id = $1
       FOR UPDATE`,
      [eventId]
    );

    if (eventResult.rows.length === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { status: 'event_not_found' };
    }

    const event = eventResult.rows[0];
    if (new Date(event.deadline) <= new Date()) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { status: 'deadline_expired' };
    }

    if (event.current_count >= event.capacity) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { status: 'event_full' };
    }

    let registration = null;
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const ticketCode = generateTicketCode();
      await client.query('SAVEPOINT sp_insert_registration');

      try {
        const insertResult = await client.query(
          `INSERT INTO registrations (
             event_id,
             attendee_name,
             phone_number,
             email,
             ticket_code,
             status,
             payment_status
           )
           VALUES ($1, $2, $3, $4, $5, 'registered', 'free')
           RETURNING ${REGISTRATION_COLUMNS}`,
          [eventId, attendeeName, phoneNumber, email ?? null, ticketCode]
        );
        await client.query('RELEASE SAVEPOINT sp_insert_registration');
        registration = insertResult.rows[0];
        break;
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT sp_insert_registration');

        if (
          err?.code === '23505' &&
          err?.constraint?.includes('ticket_code') &&
          attempt < maxAttempts
        ) {
          continue;
        }

        if (err?.code === '23505') {
          await client.query('ROLLBACK');
          inTransaction = false;
          return { status: 'duplicate_phone' };
        }

        throw err;
      }
    }

    const updatedEventResult = await client.query(
      `UPDATE events
       SET current_count = current_count + 1,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, organization_id, title, location, deadline, capacity, current_count`,
      [eventId]
    );

    await client.query('COMMIT');
    inTransaction = false;

    return {
      status: 'created',
      registration,
      event: updatedEventResult.rows[0],
    };
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw error;
  } finally {
    client.release();
  }
};

/**
 * Public pass lookup by qr_token (UUID) or ticket_code without exposing PII.
 */
export const findPublicTicketPass = async ({ identifier, isUuid }) => {
  const { rows } = await pool.query(
    `SELECT
       r.id,
       r.event_id,
       r.attendee_name,
       r.ticket_code,
       r.qr_token,
       r.status,
       r.payment_status,
       r.checked_in_at,
       r.created_at,
       r.updated_at,
       e.title AS event_title,
       e.location AS event_location,
       e.deadline AS event_deadline
     FROM registrations r
     JOIN events e ON e.id = r.event_id
     WHERE ${isUuid ? 'r.qr_token = $1' : 'r.ticket_code = $1'}`,
    [identifier]
  );

  return rows[0] ?? null;
};

/**
 * Atomically checks in a ticket scoped to the organization of the authenticated staff member.
 */
export const checkInTicketForOrganization = async ({
  organizationId,
  checkedInBy,
  qrToken,
  ticketCode,
}) => {
  const client = await pool.connect();
  let inTransaction = false;

  try {
    await client.query('BEGIN');
    inTransaction = true;

    const params = [organizationId];
    const filters = ['e.organization_id = $1'];

    if (qrToken) {
      params.push(qrToken);
      filters.push(`r.qr_token = $${params.length}`);
    }

    if (ticketCode) {
      params.push(ticketCode);
      filters.push(`r.ticket_code = $${params.length}`);
    }

    const lookupResult = await client.query(
      `SELECT
         r.id,
         r.event_id,
         r.attendee_name,
         r.phone_number,
         r.email,
         r.ticket_code,
         r.qr_token,
         r.status,
         r.payment_status,
         r.checked_in_at,
         r.checked_in_by,
         e.organization_id,
         e.title AS event_title,
         e.location AS event_location,
         e.deadline AS event_deadline
       FROM registrations r
       JOIN events e ON e.id = r.event_id
       WHERE ${filters.join(' AND ')}
       FOR UPDATE OF r`,
      params
    );

    if (lookupResult.rows.length === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { status: 'not_found' };
    }

    const record = lookupResult.rows[0];

    if (record.status === 'cancelled') {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { status: 'cancelled' };
    }

    if (record.status === 'pending_payment') {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { status: 'pending_payment' };
    }

    if (record.status === 'attended' || record.checked_in_at !== null) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return {
        status: 'already_checked_in',
        checkedInAt: record.checked_in_at,
        registration: record,
      };
    }

    const updateResult = await client.query(
      `UPDATE registrations
       SET status = 'attended',
           checked_in_at = NOW(),
           checked_in_by = $2,
           updated_at = NOW()
       WHERE id = $1
       RETURNING ${REGISTRATION_COLUMNS}`,
      [record.id, checkedInBy]
    );

    await client.query('COMMIT');
    inTransaction = false;

    return {
      status: 'checked_in',
      registration: {
        ...updateResult.rows[0],
        event_title: record.event_title,
        event_location: record.event_location,
        event_deadline: record.event_deadline,
      },
    };
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw error;
  } finally {
    client.release();
  }
};

/**
 * Cancels an active 'registered' registration and decrements event.current_count atomically.
 * Locks the parent event row first (consistent lock order with registerGuestForEvent).
 */
export const cancelRegistrationForOrganization = async ({
  id,
  organizationId,
}) => {
  const client = await pool.connect();
  let inTransaction = false;

  try {
    await client.query('BEGIN');
    inTransaction = true;

    const eventLockResult = await client.query(
      `SELECT e.id
       FROM events e
       JOIN registrations r ON r.event_id = e.id
       WHERE r.id = $1 AND e.organization_id = $2
       FOR UPDATE OF e`,
      [id, organizationId]
    );

    if (eventLockResult.rows.length === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { status: 'not_found' };
    }

    const regResult = await client.query(
      `SELECT ${REGISTRATION_COLUMNS}
       FROM registrations
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );

    const registration = regResult.rows[0];
    if (!registration) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { status: 'not_found' };
    }

    if (registration.status === 'cancelled') {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { status: 'already_cancelled' };
    }

    if (registration.status !== 'registered') {
      await client.query('ROLLBACK');
      inTransaction = false;
      return {
        status: 'invalid_state',
        currentStatus: registration.status,
      };
    }

    const updatedRegResult = await client.query(
      `UPDATE registrations
       SET status = 'cancelled',
           updated_at = NOW()
       WHERE id = $1
       RETURNING ${REGISTRATION_COLUMNS}`,
      [id]
    );

    const updatedEventResult = await client.query(
      `UPDATE events
       SET current_count = GREATEST(current_count - 1, 0),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, organization_id, title, current_count, capacity`,
      [registration.event_id]
    );

    await client.query('COMMIT');
    inTransaction = false;

    return {
      status: 'cancelled',
      registration: updatedRegResult.rows[0],
      event: updatedEventResult.rows[0],
    };
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw error;
  } finally {
    client.release();
  }
};
