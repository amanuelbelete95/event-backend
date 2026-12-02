import { z } from 'zod';

/**
 * Strict UUID v4 pattern (version 4, RFC 4122 variant).
 */
export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isValidUuidV4 = (value) =>
  typeof value === 'string' && UUID_V4_REGEX.test(value.trim());

export const uuidV4Schema = (label = 'id') =>
  z
    .string({
      required_error: `${label} is required`,
      invalid_type_error: `${label} must be a string`,
    })
    .trim()
    .regex(UUID_V4_REGEX, `${label} must be a valid UUID v4`);

const futureDeadlineSchema = z
  .string({
    required_error: 'deadline is required',
    invalid_type_error: 'deadline must be an ISO-8601 timestamp string',
  })
  .datetime({
    offset: true,
    message:
      'deadline must be a valid ISO-8601 timestamp with timezone (e.g. 2026-12-31T23:59:59Z)',
  })
  .refine((value) => new Date(value).getTime() > Date.now(), {
    message: 'deadline must be a future timestamp',
  });

export const eventIdParamSchema = z.object({
  id: uuidV4Schema('Event id'),
});

export const organizationHeaderSchema = z.object({
  'x-organization-id': uuidV4Schema('organizationId').optional(),
});

export const createEventSchema = z.object({
  title: z
    .string({
      required_error: 'title is required',
      invalid_type_error: 'title must be a string',
    })
    .trim()
    .min(1, 'title cannot be empty')
    .max(200, 'title must be at most 200 characters'),
  location: z
    .string({
      required_error: 'location is required',
      invalid_type_error: 'location must be a string',
    })
    .trim()
    .min(1, 'location cannot be empty')
    .max(255, 'location must be at most 255 characters'),
  description: z
    .string({ invalid_type_error: 'description must be a string' })
    .trim()
    .max(5000, 'description must be at most 5000 characters')
    .nullable()
    .optional(),
  deadline: futureDeadlineSchema,
  capacity: z
    .number({
      required_error: 'capacity is required',
      invalid_type_error: 'capacity must be a positive integer',
    })
    .int('capacity must be an integer')
    .positive('capacity must be a positive integer'),
});

// Unknown fields such as current_count, id, organization_id, and created_by are stripped.
export const updateEventSchema = createEventSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message:
      'At least one updatable field (title, location, description, deadline, capacity) must be provided',
  });

const formatZodIssues = (issues) =>
  issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : 'request',
    message: issue.message,
  }));

/**
 * Express middleware factory validating params, query, headers, and body with Zod schemas.
 */
export const validate =
  ({ body, params, query, headers } = {}) =>
  (req, res, next) => {
    const errors = [];

    if (params) {
      const result = params.safeParse(req.params);
      if (!result.success) {
        errors.push(...formatZodIssues(result.error.issues));
      } else {
        req.params = result.data;
      }
    }

    if (query) {
      const result = query.safeParse(req.query);
      if (!result.success) {
        errors.push(...formatZodIssues(result.error.issues));
      } else {
        req.query = result.data;
      }
    }

    if (headers) {
      const result = headers.safeParse(req.headers);
      if (!result.success) {
        errors.push(...formatZodIssues(result.error.issues));
      }
    }

    if (body) {
      const result = body.safeParse(req.body);
      if (!result.success) {
        errors.push(...formatZodIssues(result.error.issues));
      } else {
        req.body = result.data;
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({
        message: 'Validation failed',
        code: 400,
        errors,
      });
    }

    return next();
  };
