import { Prisma } from "@prisma/client";

export type TenantSettingWritableFields = Omit<
  Prisma.TenantSettingUncheckedCreateInput,
  "id" | "tenantId" | "createdAt" | "updatedAt"
>;

const STRING_FIELDS = [
  "companyName",
  "logoUrl",
  "address",
  "city",
  "state",
  "country",
  "zipCode",
  "phone",
  "email",
  "website",
  "taxId",
  "timezone",
  "dashboardComparisonPeriod",
  "defaultShiftStartTime",
  "defaultShiftEndTime",
] as const;

const INT_FIELDS = [
  "zktecoDevicePort",
  "duplicatePunchWindowMinutes",
  "maxShiftDurationHours",
  "inactivityThresholdHours",
] as const;

const FLOAT_FIELDS = ["minHoursForHalfDay", "minHoursForPresent"] as const;

/** Strip legacy API fields and map to Prisma TenantSetting shape. */
export function sanitizeTenantSettingInput(
  data: Record<string, unknown>,
): TenantSettingWritableFields {
  const result: TenantSettingWritableFields = {};

  const currency = (data.currency ?? data.defaultCurrency) as string | undefined;
  if (currency !== undefined) {
    result.currency = currency;
  }

  for (const field of STRING_FIELDS) {
    if (data[field] !== undefined) {
      (result as Record<string, unknown>)[field] = data[field];
    }
  }

  if (data.allowedStaticIps !== undefined) {
    result.allowedStaticIps = data.allowedStaticIps as string[];
  }

  if (data.workingDays !== undefined) {
    result.workingDays = data.workingDays as Prisma.InputJsonValue;
  }

  for (const field of INT_FIELDS) {
    if (data[field] !== undefined && data[field] !== null && data[field] !== "") {
      (result as Record<string, unknown>)[field] = Number(data[field]);
    }
  }

  for (const field of FLOAT_FIELDS) {
    if (data[field] !== undefined && data[field] !== null && data[field] !== "") {
      (result as Record<string, unknown>)[field] = Number(data[field]);
    }
  }

  return result;
}
