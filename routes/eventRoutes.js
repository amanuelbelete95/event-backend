import { Router } from 'express';
import {
  createEvent,
  deleteEvent,
  getAllEvents,
  getSingleEvent,
  updateEvent,
} from '../controllers/eventController.js';
import {
  authenticate,
  resolveOrganization,
} from '../middleware/authMiddleware.js';
import {
  createEventSchema,
  eventIdParamSchema,
  organizationHeaderSchema,
  updateEventSchema,
  validate,
} from '../validators/eventValidator.js';

const router = Router();

router.post(
  '/',
  authenticate,
  validate({ headers: organizationHeaderSchema, body: createEventSchema }),
  resolveOrganization(['owner', 'admin']),
  createEvent
);

router.get(
  '/',
  authenticate,
  validate({ headers: organizationHeaderSchema }),
  resolveOrganization(['owner', 'admin', 'scanner']),
  getAllEvents
);

router.get(
  '/:id',
  authenticate,
  validate({ headers: organizationHeaderSchema, params: eventIdParamSchema }),
  resolveOrganization(['owner', 'admin', 'scanner']),
  getSingleEvent
);

router.put(
  '/:id',
  authenticate,
  validate({
    headers: organizationHeaderSchema,
    params: eventIdParamSchema,
    body: updateEventSchema,
  }),
  resolveOrganization(['owner', 'admin']),
  updateEvent
);

router.patch(
  '/:id',
  authenticate,
  validate({
    headers: organizationHeaderSchema,
    params: eventIdParamSchema,
    body: updateEventSchema,
  }),
  resolveOrganization(['owner', 'admin']),
  updateEvent
);

router.delete(
  '/:id',
  authenticate,
  validate({ headers: organizationHeaderSchema, params: eventIdParamSchema }),
  resolveOrganization(['owner', 'admin']),
  deleteEvent
);

export default router;
