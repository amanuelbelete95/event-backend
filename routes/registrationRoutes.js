import { Router } from 'express';
import {
  cancelRegistration,
  checkInTicket,
  getTicketPass,
  registerForEvent,
} from '../controllers/registrationController.js';
import {
  authenticate,
  resolveOrganization,
} from '../middleware/authMiddleware.js';
import {
  organizationHeaderSchema,
  validate,
} from '../validators/eventValidator.js';
import {
  checkInSchema,
  eventIdParamSchema,
  registerGuestSchema,
  registrationIdParamSchema,
  ticketLookupParamSchema,
} from '../validators/registrationValidator.js';

const router = Router();

// Public guest event registration
router.post(
  '/events/:eventId/register',
  validate({ params: eventIdParamSchema, body: registerGuestSchema }),
  registerForEvent
);

// Public pass lookup by qr_token (UUID v4) or ticket_code
router.get(
  '/registrations/ticket/:qrToken',
  validate({ params: ticketLookupParamSchema }),
  getTicketPass
);

// Gate check-in restricted to authenticated org owner, admin, or scanner
router.post(
  '/registrations/check-in',
  authenticate,
  validate({ headers: organizationHeaderSchema, body: checkInSchema }),
  resolveOrganization(['owner', 'admin', 'scanner']),
  checkInTicket
);

// Registration cancellation & capacity release restricted to org owner or admin
router.patch(
  '/registrations/:id/cancel',
  authenticate,
  validate({
    headers: organizationHeaderSchema,
    params: registrationIdParamSchema,
  }),
  resolveOrganization(['owner', 'admin']),
  cancelRegistration
);

export default router;
