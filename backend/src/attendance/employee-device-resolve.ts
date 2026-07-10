import { prisma } from "../services/prisma.service";
import {
  DEFAULT_COMPANY_TIMEZONE,
  coerceDevicePunchInstant,
} from "../common/company-time";

/** Extract the device-side user id from a ZKTeco / node-zklib log row. */
export function extractDeviceUserId(log: Record<string, unknown>): string {
  const raw =
    log.deviceUserId ?? log.userId ?? log.uid ?? log.enrollNumber ?? "";
  return normalizeDeviceUserId(String(raw));
}

/** Trim and drop leading zeros so device ids like "005" match employee "5". */
export function normalizeDeviceUserId(deviceUserId: string): string {
  const trimmed = deviceUserId.trim();
  if (!trimmed) return "";
  if (/^\d+$/.test(trimmed)) {
    return String(parseInt(trimmed, 10));
  }
  return trimmed;
}

/** Parse punch timestamp from device log in company timezone (handles GMT suffix quirks). */
export function parseDeviceRecordTime(
  log: Record<string, unknown>,
  timezone: string = DEFAULT_COMPANY_TIMEZONE,
): Date {
  const raw = log.recordTime ?? log.timestamp ?? log.time;
  return coerceDevicePunchInstant(raw, timezone) ?? new Date(NaN);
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
    for (const rawId of [employee.deviceUserId, employee.biometricId]) {
      if (!rawId) continue;
      const normalized = normalizeDeviceUserId(rawId);
      if (!normalized) continue;
      map.set(normalized, employee.id);
      map.set(rawId.trim(), employee.id);
    }
  }
  return map;
}

export async function loadTenantEmployeeDeviceMap(tenantId: string) {
  const employees = await prisma.employee.findMany({
    where: {
      tenantId,
      deletedAt: null,
      OR: [{ deviceUserId: { not: "" } }, { biometricId: { not: "" } }],
    },
    select: { id: true, deviceUserId: true, biometricId: true },
  });
  return buildEmployeeDeviceMap(employees);
}
