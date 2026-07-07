import { z } from "zod";
import { dayOfWeekSchema, timeHHmmssSchema } from "./common";

/**
 * Shift create validation.
 * Mirrors `createShiftSchema` in backend/src/common/validation.ts.
 */
export const createShiftSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  startTime: timeHHmmssSchema,
  endTime: timeHHmmssSchema,
  description: z.string().optional().default(""),
  daysOfWeek: z
    .array(dayOfWeekSchema)
    .min(1, "Select at least one day"),
  clockInLateMargin: z.coerce.number().int().nonnegative().default(0),
  clockOutEarlyMargin: z.coerce.number().int().nonnegative().default(0),
  crossesMidnight: z.boolean().default(false),
});

export const updateShiftSchema = createShiftSchema.partial();

export type CreateShiftInput = z.infer<typeof createShiftSchema>;
export type UpdateShiftInput = z.infer<typeof updateShiftSchema>;

/** @deprecated Use `createShiftSchema`. */
export const insertShiftSchema = createShiftSchema;

/** @deprecated Use `CreateShiftInput`. */
export type InsertShift = CreateShiftInput;
