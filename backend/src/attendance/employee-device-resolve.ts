import { prisma } from "../services/prisma.service";
import {
  DEFAULT_COMPANY_TIMEZONE,
  parseDeviceLocalTimeString,
} from "../common/company-time";

/** Extract the device-side user id from a ZKTeco / node-zklib log row. */
export function extractDeviceUserId(log: Record<string, unknown>): string {
  const raw =
    log.deviceUserId ?? log.userId ?? log.uid ?? log.enrollNumber ?? "";
  return String(raw).trim();
}

/** Parse punch timestamp from device log in company timezone (handles GMT suffix quirks). */
export function parseDeviceRecordTime(
  log: Record<string, unknown>,
  timezone: string = DEFAULT_COMPANY_TIMEZONE,
): Date {
  const rawTime =
    log.recordTime?.toString() ||
    log.timestamp?.toString() ||
    log.time?.toString() ||
    "";
  const cleanTime = rawTime.split(" GMT")[0].trim();
  const parsed = parseDeviceLocalTimeString(cleanTime, timezone);
  return parsed ?? new Date(NaN);
}

/** Match employee by deviceUserId or biometricId (active employees only). */
export async function resolveEmployeeByDeviceUserId(
  tenantId: string,
  deviceUserId: string,
): Promise<{ id: string } | null> {
  if (!deviceUserId) return null;

  return prisma.employee.findFirst({
    where: {
      tenantId,
      deletedAt: null,
      OR: [{ deviceUserId }, { biometricId: deviceUserId }],
    },
    select: { id: true },
  });
}

/** Build a lookup map: device user id → employee uuid. */
export function buildEmployeeDeviceMap(
  employees: Array<{
    id: string;
    deviceUserId: string | null;
    biometricId: string | null;
  }>,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const employee of employees) {
    if (employee.deviceUserId) map.set(employee.deviceUserId, employee.id);
    if (employee.biometricId) map.set(employee.biometricId, employee.id);
  }
  return map;
}
