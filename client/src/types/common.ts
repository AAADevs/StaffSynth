/** Shared primitives for API-aligned frontend types. */

export type Uuid = string;

export type IsoDateString = string;

/** Calendar date without time, e.g. `2024-07-08`. */
export type DateKey = string;

/** Company-local naive datetime, e.g. `2024-07-08 11:13:00`. */
export type NaiveDateTime = string;

/** Decimal fields may arrive as JSON numbers or strings from Prisma. */
export type DecimalLike = number | string;

/** API uses UUID strings; some legacy UI state may still use numeric ids. */
export type EntityId = string | number;

export type EmployeeStatus = "active" | "inactive" | "terminated" | "on_leave" | "disabled";

export type SalaryType = "MONTHLY" | "HOURLY";

export type DayOfWeek =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";
