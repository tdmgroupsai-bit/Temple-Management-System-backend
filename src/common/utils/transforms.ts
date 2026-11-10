import { Transform } from 'class-transformer';

/** Trims and lower-cases a string (emails). */
export const LowerCase = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value));

/** Query-string booleans: "true"/"false" → true/false. */
export const QueryBoolean = () =>
  Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value));
