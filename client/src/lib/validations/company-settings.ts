import { z } from "zod";
import { optionalTrimmedString } from "./common";

/**
 * Company branding form on the settings page.
 * Subset of `updateTenantSettingSchema` — only fields edited in CompanyInfoForm.
 */
export const companyInfoFormSchema = z.object({
  companyName: z.string().min(1, "Company name is required"),
  address: optionalTrimmedString.default(""),
  city: optionalTrimmedString.default(""),
  state: optionalTrimmedString.default(""),
  zipCode: optionalTrimmedString.default(""),
  country: optionalTrimmedString.default(""),
  phone: optionalTrimmedString.default(""),
  email: optionalTrimmedString.default(""),
  website: optionalTrimmedString.default(""),
  taxId: optionalTrimmedString.default(""),
  logoUrl: optionalTrimmedString.default(""),
});

export type CompanyInfoFormInput = z.infer<typeof companyInfoFormSchema>;

/**
 * Full tenant settings payload for advanced settings screens.
 * Mirrors `updateTenantSettingSchema` in backend/src/common/validation.ts.
 */
export const updateCompanySettingsSchema = z.object({
  companyName: z.string().min(1, "Company name is required").optional(),
  logoUrl: z.string().nullable().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  country: z.string().optional(),
  zipCode: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  website: z.string().url().optional().or(z.literal("")),
  taxId: z.string().optional(),
  timezone: z.string().default("Asia/Karachi"),
  currency: z.string().length(3).default("PKR"),
  dashboardComparisonPeriod: z
    .enum(["yesterday", "lastWeek", "lastMonth"])
    .default("yesterday"),
  allowedStaticIps: z.array(z.string()).optional(),
  zktecoDevicePort: z.coerce.number().int().default(4370),
  duplicatePunchWindowMinutes: z.coerce.number().int().min(0).max(60).default(2),
  maxShiftDurationHours: z.coerce.number().min(1).max(24).default(16),
  minHoursForHalfDay: z.coerce.number().min(0).max(12).default(4),
  minHoursForPresent: z.coerce.number().min(0).max(12).default(6),
  defaultShiftStartTime: z
    .string()
    .regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format (HH:mm)")
    .optional(),
  defaultShiftEndTime: z
    .string()
    .regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format (HH:mm)")
    .optional(),
  workingDays: z.record(z.string(), z.boolean()).optional(),
});

export type UpdateCompanySettingsInput = z.infer<typeof updateCompanySettingsSchema>;

/** @deprecated Use `companyInfoFormSchema` or `updateCompanySettingsSchema`. */
export const insertCompanySettingsSchema = updateCompanySettingsSchema;

/** @deprecated Use `UpdateCompanySettingsInput`. */
export type InsertCompanySettings = UpdateCompanySettingsInput;
