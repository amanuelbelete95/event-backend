import { z } from 'zod';

const emailSchema = z
  .string({
    required_error: 'email is required',
    invalid_type_error: 'email must be a string',
  })
  .trim()
  .toLowerCase()
  .email('email must be a valid email address')
  .max(255, 'email must be at most 255 characters');

const passwordStrengthSchema = z
  .string({
    required_error: 'password is required',
    invalid_type_error: 'password must be a string',
  })
  .min(8, 'password must be at least 8 characters long')
  .max(128, 'password must be at most 128 characters long')
  .regex(/[A-Za-z]/, 'password must contain at least one letter')
  .regex(/\d/, 'password must contain at least one number');

const optionalNameSchema = (label) =>
  z.preprocess(
    (val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        return trimmed === '' ? null : trimmed;
      }
      return val;
    },
    z
      .string({ invalid_type_error: `${label} must be a string` })
      .max(200, `${label} must be at most 200 characters`)
      .nullable()
      .optional()
  );

export const registerSchema = z.object({
  firstname: optionalNameSchema('firstname'),
  lastname: optionalNameSchema('lastname'),
  email: emailSchema,
  password: passwordStrengthSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string({
      required_error: 'password is required',
      invalid_type_error: 'password must be a string',
    })
    .min(1, 'password is required'),
});

export const updateMeSchema = z
  .object({
    firstname: optionalNameSchema('firstname'),
    lastname: optionalNameSchema('lastname'),
    currentPassword: z
      .string({ invalid_type_error: 'currentPassword must be a string' })
      .min(1, 'currentPassword cannot be empty')
      .optional(),
    newPassword: passwordStrengthSchema.optional(),
  })
  .refine(
    (data) => !data.newPassword || Boolean(data.currentPassword),
    {
      message: 'currentPassword is required when changing password',
      path: ['currentPassword'],
    }
  )
  .refine(
    (data) =>
      data.firstname !== undefined ||
      data.lastname !== undefined ||
      data.newPassword !== undefined,
    {
      message:
        'At least one updatable field (firstname, lastname, newPassword) must be provided',
    }
  );
