import { z } from 'zod';
import { uuidV4Schema } from './eventValidator.js';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const slugSchema = z
  .string({ invalid_type_error: 'slug must be a string' })
  .trim()
  .toLowerCase()
  .min(2, 'slug must be at least 2 characters')
  .max(100, 'slug must be at most 100 characters')
  .regex(
    SLUG_REGEX,
    'slug may only contain lowercase letters, numbers, and single hyphens'
  );

export const organizationIdParamSchema = z.object({
  organizationId: uuidV4Schema('organizationId'),
});

export const memberParamsSchema = z.object({
  organizationId: uuidV4Schema('organizationId'),
  memberId: uuidV4Schema('memberId'),
});

export const createOrganizationSchema = z.object({
  name: z
    .string({
      required_error: 'name is required',
      invalid_type_error: 'name must be a string',
    })
    .trim()
    .min(2, 'name must be at least 2 characters')
    .max(200, 'name must be at most 200 characters'),
  slug: z.preprocess(
    (val) => {
      if (val === undefined || val === null) return undefined;
      if (typeof val === 'string' && val.trim() === '') return undefined;
      return val;
    },
    slugSchema.optional()
  ),
});

export const updateOrganizationSchema = z
  .object({
    name: z
      .string({ invalid_type_error: 'name must be a string' })
      .trim()
      .min(2, 'name must be at least 2 characters')
      .max(200, 'name must be at most 200 characters')
      .optional(),
    slug: slugSchema.optional(),
  })
  .refine((data) => data.name !== undefined || data.slug !== undefined, {
    message: 'At least one of name or slug must be provided',
  });

export const addMemberSchema = z.object({
  email: z
    .string({
      required_error: 'email is required',
      invalid_type_error: 'email must be a string',
    })
    .trim()
    .toLowerCase()
    .email('email must be a valid email address')
    .max(255, 'email must be at most 255 characters'),
  role: z
    .enum(['admin', 'scanner'], {
      errorMap: () => ({
        message: "role must be 'admin' or 'scanner'",
      }),
    })
    .default('scanner'),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(['owner', 'admin', 'scanner'], {
    errorMap: () => ({
      message: "role must be 'owner', 'admin', or 'scanner'",
    }),
  }),
});
