import {
  deleteEventByIdAndOrganization,
  findEventByIdAndOrganization,
  findEventsByOrganization,
  insertEvent,
  updateEventByIdAndOrganization,
} from '../repositories/eventRepository.js';

const formatEventResponse = (row) => {
  const event = {
    id: row.id,
    organization_id: row.organization_id,
    created_by: row.created_by,
    title: row.title,
    location: row.location,
    description: row.description,
    deadline: row.deadline,
    capacity: row.capacity,
    current_count: row.current_count,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };

  if (Object.prototype.hasOwnProperty.call(row, 'is_registered')) {
    event.is_registered = row.is_registered;
  }

  return event;
};

const handlePgError = (res, error, operation) => {
  if (error?.code === '22P02') {
    return res.status(400).json({
      message: 'Bad Request: Invalid UUID or input syntax.',
      code: 400,
    });
  }

  if (error?.code === '23503') {
    if (operation === 'delete') {
      return res.status(409).json({
        message:
          'Conflict: Cannot delete event because it has active registrations.',
        code: 409,
      });
    }

    return res.status(400).json({
      message: 'Bad Request: Referenced organization or user does not exist.',
      code: 400,
    });
  }

  if (error?.code === '23514') {
    if (error.constraint === 'chk_events_current_count_bounds') {
      return res.status(409).json({
        message:
          'Conflict: capacity cannot be reduced below current registration count.',
        code: 409,
      });
    }

    return res.status(400).json({
      message: 'Bad Request: Event data violates schema constraints.',
      code: 400,
    });
  }

  if (error?.code === '23505') {
    return res.status(409).json({
      message: 'Conflict: Resource already exists.',
      code: 409,
    });
  }

  console.error(`eventController.${operation} error:`, error);
  return res.status(500).json({
    message: 'Internal Server Error: An unexpected error occurred.',
    code: 500,
  });
};

export const createEvent = async (req, res) => {
  try {
    const { title, location, description, deadline, capacity } = req.body;

    const created = await insertEvent({
      organizationId: req.organizationId,
      createdBy: req.user.id,
      title,
      location,
      description,
      deadline,
      capacity,
    });

    return res.status(201).json(formatEventResponse(created));
  } catch (error) {
    return handlePgError(res, error, 'create');
  }
};

export const getAllEvents = async (req, res) => {
  try {
    const events = await findEventsByOrganization({
      organizationId: req.organizationId,
      userId: req.user.id,
    });

    return res.status(200).json(events.map(formatEventResponse));
  } catch (error) {
    return handlePgError(res, error, 'list');
  }
};

export const getSingleEvent = async (req, res) => {
  try {
    const event = await findEventByIdAndOrganization({
      id: req.params.id,
      organizationId: req.organizationId,
      userId: req.user.id,
    });

    if (!event) {
      return res.status(404).json({
        message: `Event with ID ${req.params.id} not found.`,
        code: 404,
      });
    }

    return res.status(200).json(formatEventResponse(event));
  } catch (error) {
    return handlePgError(res, error, 'get');
  }
};

export const updateEvent = async (req, res) => {
  try {
    const result = await updateEventByIdAndOrganization({
      id: req.params.id,
      organizationId: req.organizationId,
      fields: req.body,
    });

    if (result.status === 'not_found') {
      return res.status(404).json({
        message: `Event with ID ${req.params.id} not found.`,
        code: 404,
      });
    }

    if (result.status === 'capacity_conflict') {
      return res.status(409).json({
        message: `Conflict: capacity cannot be less than current_count (${result.currentCount}).`,
        code: 409,
      });
    }

    return res.status(200).json(formatEventResponse(result.event));
  } catch (error) {
    return handlePgError(res, error, 'update');
  }
};

export const deleteEvent = async (req, res) => {
  try {
    const deleted = await deleteEventByIdAndOrganization({
      id: req.params.id,
      organizationId: req.organizationId,
    });

    if (!deleted) {
      return res.status(404).json({
        message: `Event with ID ${req.params.id} not found.`,
        code: 404,
      });
    }

    return res.status(200).json({
      message: 'Event deleted successfully.',
      event: deleted,
    });
  } catch (error) {
    return handlePgError(res, error, 'delete');
  }
};
