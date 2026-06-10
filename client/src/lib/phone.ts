/** E.164-style: 10–15 digits after stripping formatting (covers PK + international). */
const MIN_DIGITS = 10;
const MAX_DIGITS = 15;
const MAX_FORMATTED_LENGTH = 20;

const FORMATTING_PATTERN = /^[+]?[\d\s().-]+$/;

export function countPhoneDigits(value: string): number {
  return value.replace(/\D/g, "").length;
}

export function isValidPhoneNumber(value: string | undefined | null): boolean {
  if (value == null || !value.trim()) return true;

  const trimmed = value.trim();
  if (trimmed.length > MAX_FORMATTED_LENGTH) return false;
  if (!FORMATTING_PATTERN.test(trimmed)) return false;

  const digits = countPhoneDigits(trimmed);
  return digits >= MIN_DIGITS && digits <= MAX_DIGITS;
}

export const PHONE_VALIDATION_MESSAGE =
  "Enter a valid phone number (10–15 digits, e.g. 03001234567 or +923001234567)";

export const PHONE_INPUT_MAX_LENGTH = MAX_FORMATTED_LENGTH;
