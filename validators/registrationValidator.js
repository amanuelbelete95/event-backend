import { z } from 'zod';
import { isValidUuidV4, uuidV4Schema } from './eventValidator.js';

const E164_REGEX = /^\+[1-9]\d{6,14}$/;
const TICKET_CODE_REGEX = /^[A-Z0-9-]{4,12}$/;

/**
 * Normalizes phone numbers (including Ethiopian local formats 09.../07.../9.../7.../251...)
 * into strict E.164 format (+[country][subscriber]). Returns null if invalid.
 */
export const normalizePhoneNumber = (raw) => {
  if (typeof raw !== 'string') return null;

  let cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  if (/^0([79]\d{8})$/.test(cleaned)) {
    cleaned = `+251${cleaned.slice(1)}`;
  } else if (/^([79]\d{8})$/.test(cleaned)) {
    cleaned = `+251${cleaned}`;
  } else if (/^251([79]\d{8})$/.test(cleaned)) {
    cleaned = `+${cleaned}`;
  }

  if (!E164_REGEX.test(cleaned)) {
    return null;
  }

  // Enforce standard 9-digit mobile subscriber length for Ethiopian +251 numbers.
  if (cleaned.startsWith('+251') && !/^\+251[79]\d{8}$/.test(cleaned)) {
    return null;
  }

  return cleaned;
};

export const eventIdParamSchema = z.object({
  eventId: uuidV4Schema('eventId'),
});

export const registrationIdParamSchema = z.object({
  id: uuidV4Schema('Registration id'),
});

export const ticketLookupParamSchema = z.object({
  qrToken: z
    .string({ required_error: 'Ticket token or code is required' })
    .trim()
    .transform((value) =>
      isValidUuidV4(value) ? value.toLowerCase() : value.toUpperCase()
    )
    .refine(
      (value) => isValidUuidV4(value) || TICKET_CODE_REGEX.test(value),
      'Identifier must be a valid UUID v4 qr_token or ticket_code'
    ),
});

export const registerGuestSchema = z.object({
  attendee_name: z
    .string({
      required_error: 'attendee_name is required',
      invalid_type_error: 'attendee_name must be a string',
    })
    .trim()
    .min(1, 'attendee_name cannot be empty')
    .max(200, 'attendee_name must be at most 200 characters'),
  phone_number: z
    .string({
      required_error: 'phone_number is required',
      invalid_type_error: 'phone_number must be a string',
    })
    .transform((val) => normalizePhoneNumber(val))
    .refine((val) => val !== null, {
      message:
        'phone_number must be a valid E.164 number (e.g. +251911223344 or 0911223344)',
    }),
  email: z.preprocess(
    (val) => {
      if (val === undefined || val === null) return null;
      if (typeof val === 'string' && val.trim() === '') return null;
      return typeof val === 'string' ? val.trim() : val;
    },
    z
      .string({ invalid_type_error: 'email must be a string' })
      .email('email must be a valid email address')
      .max(255, 'email must be at most 255 characters')
      .nullable()
      .optional()
  ),
});

export const checkInSchema = z
  .object({
    qr_token: uuidV4Schema('qr_token')
      .transform((v) => v.toLowerCase())
      .optional(),
    ticket_code: z
      .string({ invalid_type_error: 'ticket_code must be a string' })
      .trim()
      .transform((v) => v.toUpperCase())
      .refine(
        (v) => TICKET_CODE_REGEX.test(v),
        'ticket_code must be 4-12 alphanumeric characters'
      )
      .optional(),
  })
  .refine((data) => Boolean(data.qr_token || data.ticket_code), {
    message: 'Either qr_token or ticket_code must be provided',
  });
