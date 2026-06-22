import { Prisma } from "@prisma/client";

export type DeviceWritableFields = Omit<
  Prisma.DeviceUncheckedCreateInput,
  "id" | "tenantId" | "createdAt" | "updatedAt"
>;

const STRING_FIELDS = [
  "deviceModel",
  "deviceType",
  "protocol",
  "syncMode",
  "adminPassword",
  "passcode",
  "pushDeviceId",
  "pushSecret",
  "lastSyncError",
  "connectionStatus",
  "firmwareVersion",
  "serialNumber",
] as const;

const INT_FIELDS = ["port", "timeout", "retryCount", "retryDelay", "syncInterval"] as const;
const BOOL_FIELDS = ["passcodeEnabled", "isActive"] as const;

/** Strip legacy API fields and map to Prisma Device shape. */
export function sanitizeDeviceInput(
  data: Record<string, unknown>,
): Partial<DeviceWritableFields> {
  const result: Partial<DeviceWritableFields> = {};

  const name = (data.name ?? data.deviceName) as string | undefined;
  if (name !== undefined) {
    result.name = name;
  }

  const ip = (data.ip ?? data.ipAddress) as string | undefined;
  if (ip !== undefined) {
    result.ip = ip;
  }

  for (const field of STRING_FIELDS) {
    if (data[field] !== undefined && data[field] !== null && data[field] !== "") {
      (result as Record<string, unknown>)[field] = data[field];
    }
  }

  for (const field of INT_FIELDS) {
    if (data[field] !== undefined && data[field] !== null && data[field] !== "") {
      (result as Record<string, unknown>)[field] = Number(data[field]);
    }
  }

  for (const field of BOOL_FIELDS) {
    if (data[field] !== undefined) {
      (result as Record<string, unknown>)[field] = Boolean(data[field]);
    }
  }

  return result;
}
