import {
  cancelRegistrationForOrganization,
  checkInTicketForOrganization,
  findPublicTicketPass,
  registerGuestForEvent,
} from '../repositories/registrationRepository.js';
import { sendRegistrationConfirmationSms } from '../services/smsService.js';
import { isValidUuidV4 } from '../validators/eventValidator.js';

const handleRegistrationPgError = (res, error, operation) => {
  if (error?.code === '22P02') {
    return res.status(400).json({
      message: 'Bad Request: Invalid UUID or parameter syntax.',
      code: 400,
    });
  }

  if (error?.code === '23505') {
    return res.status(409).json({
      message: 'Conflict: Duplicate registration or payment reference.',
      code: 409,
    });
  }

  if (error?.code === '23503' || error?.code === '23514') {
    return res.status(400).json({
      message: 'Bad Request: Registration violates database constraints.',
      code: 400,
    });
  }

  console.error(`registrationController.${operation} error:`, error);
  return res.status(500).json({
    message: 'Internal Server Error: An unexpected error occurred.',
    code: 500,
  });
};

export const registerForEvent = async (req, res) => {
  try {
    const { eventId } = req.params;
    const { attendee_name, phone_number, email } = req.body;

    const result = await registerGuestForEvent({
      eventId,
      attendeeName: attendee_name,
      phoneNumber: phone_number,
      email,
    });

    if (result.status === 'event_not_found') {
      return res.status(404).json({
        message: `Event with ID ${eventId} not found.`,
        code: 404,
      });
    }

    if (result.status === 'deadline_expired') {
      return res.status(400).json({
        message: 'Event registration deadline has passed.',
        code: 400,
      });
    }

    if (result.status === 'event_full') {
      return res.status(400).json({
        message: 'Event capacity reached. Registration is closed.',
        code: 400,
      });
    }

    if (result.status === 'duplicate_phone') {
      return res.status(409).json({
        message:
          'Conflict: An active registration already exists for this phone number on this event.',
        code: 409,
      });
    }

    // Fire-and-forget SMS confirmation strictly after transaction COMMIT.
    void sendRegistrationConfirmationSms({
      phoneNumber: result.registration.phone_number,
      attendeeName: result.registration.attendee_name,
      eventTitle: result.event.title,
      deadline: result.event.deadline,
      ticketCode: result.registration.ticket_code,
    });

    return res.status(201).json({
      registration: result.registration,
      event: result.event,
    });
  } catch (error) {
    return handleRegistrationPgError(res, error, 'registerForEvent');
  }
};

export const getTicketPass = async (req, res) => {
  try {
    const { qrToken } = req.params;
    const isUuid = isValidUuidV4(qrToken);

    const pass = await findPublicTicketPass({
      identifier: qrToken,
      isUuid,
    });

    if (!pass) {
      return res.status(404).json({
        message: 'Ticket not found.',
        code: 404,
      });
    }

    return res.status(200).json({
      id: pass.id,
      attendee_name: pass.attendee_name,
      ticket_code: pass.ticket_code,
      qr_token: pass.qr_token,
      status: pass.status,
      payment_status: pass.payment_status,
      checked_in_at: pass.checked_in_at,
      created_at: pass.created_at,
      updated_at: pass.updated_at,
      event: {
        id: pass.event_id,
        title: pass.event_title,
        location: pass.event_location,
        deadline: pass.event_deadline,
      },
    });
  } catch (error) {
    return handleRegistrationPgError(res, error, 'getTicketPass');
  }
};

export const checkInTicket = async (req, res) => {
  try {
    const { qr_token, ticket_code } = req.body;

    const result = await checkInTicketForOrganization({
      organizationId: req.organizationId,
      checkedInBy: req.user.id,
      qrToken: qr_token,
      ticketCode: ticket_code,
    });

    if (result.status === 'not_found') {
      return res.status(404).json({
        message: 'Ticket not found for your organization.',
        code: 404,
      });
    }

    if (result.status === 'cancelled') {
      return res.status(400).json({
        message: 'Cannot check in a cancelled registration.',
        code: 400,
      });
    }

    if (result.status === 'pending_payment') {
      return res.status(400).json({
        message: 'Cannot check in a registration with pending payment.',
        code: 400,
      });
    }

    if (result.status === 'already_checked_in') {
      return res.status(409).json({
        message: 'Conflict: Ticket has already been checked in.',
        code: 409,
        checked_in_at: result.checkedInAt,
        registration_id: result.registration.id,
        ticket_code: result.registration.ticket_code,
      });
    }

    return res.status(200).json({
      message: 'Check-in successful.',
      registration: result.registration,
    });
  } catch (error) {
    return handleRegistrationPgError(res, error, 'checkInTicket');
  }
};

export const cancelRegistration = async (req, res) => {
  try {
    const { id } = req.params;

    const result = await cancelRegistrationForOrganization({
      id,
      organizationId: req.organizationId,
    });

    if (result.status === 'not_found') {
      return res.status(404).json({
        message: `Registration with ID ${id} not found for your organization.`,
        code: 404,
      });
    }

    if (result.status === 'already_cancelled') {
      return res.status(409).json({
        message: 'Conflict: Registration is already cancelled.',
        code: 409,
      });
    }

    if (result.status === 'invalid_state') {
      return res.status(400).json({
        message: `Cannot cancel registration in '${result.currentStatus}' status.`,
        code: 400,
      });
    }

    return res.status(200).json({
      message: 'Registration cancelled successfully.',
      registration: result.registration,
      event: result.event,
    });
  } catch (error) {
    return handleRegistrationPgError(res, error, 'cancelRegistration');
  }
};
