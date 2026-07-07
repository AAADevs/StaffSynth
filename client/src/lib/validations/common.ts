import { z } from "zod";

export const uuidSchema = z.string().uuid("Invalid ID format");

export const dayOfWeekSchema = z.enum([
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
]);

/** Backend shift times use `HH:mm:ss`. */
export const timeHHmmssSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/, "Invalid time format (HH:mm:ss)");

/** Company settings and shift pickers often use `HH:mm`. */
export const timeHHmmSchema = z
  .string()
  .regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format (HH:mm)");

export const dateKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const optionalTrimmedString = z.string().trim().optional().or(z.literal(""));
