import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

export const E164_REGEX = /^\+[1-9]\d{7,14}$/;

/**
 * Normalises phone input to E.164 (§12.1). Indian 10-digit numbers become +91XXXXXXXXXX;
 * "91XXXXXXXXXX" and "0XXXXXXXXXX" are treated as Indian too. Anything else must already
 * start with "+". Returns the input unchanged when it cannot be normalised (validation rejects it).
 */
export function normalizePhone(input: string): string {
  const raw = input.trim();
  const digits = raw.replace(/[^\d]/g, '');
  if (raw.startsWith('+')) return `+${digits}`;
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return raw;
}

/** DTO decorator: normalise to E.164, then validate. */
export function IsPhone() {
  return applyDecorators(
    Transform(({ value }) => (typeof value === 'string' ? normalizePhone(value) : value)),
    Matches(E164_REGEX, { message: '$property must be a phone number (E.164, e.g. +919800000000)' }),
  );
}
