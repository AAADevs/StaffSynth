/**
 * Unified punch ingestion — raw log write + employee lock + engine processing.
 * Ported from staffsynth-front unified-punch-ingestion.ts (simplified for Prisma).
 */

import { createHash } from "crypto";
import { prisma } from "../services/prisma.service";
import { fromZonedTime } from "date-fns-tz";
import { parse } from "date-fns";
import { withEmployeeLock } from "./employee-lock.service";
import { processRawPunchForPrisma } from "./punch-processor.service";
import { attendanceEvents } from "./attendance-events.service";
import { resolveEmployeeByDeviceUserId } from "./employee-device-resolve";
import { onPunchProcessed } from "./sync-notify-policy.service";
import type { ActivityLogSource } from "./activity-log.service";
import logger from "../common/logger";

function punchHash(
  tenantId: string,
  deviceUserId: string,
  timestamp: Date,
): string {
  return createHash("sha256")
    .update(`${tenantId}:${deviceUserId}:${timestamp.toISOString()}`)
    .digest("hex");
}

export interface IngestPunchInput {
  tenantId: string;
  deviceId?: string;
  deviceUserId: string;
  punchTimeUTC: Date;
  deviceName?: string;
  punchType?: number;
  source?: ActivityLogSource;
}

export interface IngestBatchResult {
  total: number;
  successful: number;
  failed: number;
  duplicates: number;
  results: Array<{
    success: boolean;
    rejectionReason?: string;
    error?: string;
    action?: string;
    employeeId?: string;
  }>;
}

export async function ingestPunch(
  input: IngestPunchInput,
  settings?: {
    timezone?: string;
    duplicatePunchWindowMinutes?: number;
    minHoursForPresent?: number;
    minHoursForHalfDay?: number;
    defaultShiftStartTime?: string;
    defaultShiftEndTime?: string;
  },
): Promise<IngestBatchResult["results"][number]> {
  try {
    const hash = punchHash(
      input.tenantId,
      input.deviceUserId,
      input.punchTimeUTC,
    );

    const existing = await prisma.rawPunch.findFirst({
      where: {
        tenantId: input.tenantId,
        deviceUserId: input.deviceUserId,
        timestamp: input.punchTimeUTC,
      },
    });
    if (existing) {
      return { success: false, rejectionReason: "DUPLICATE" };
    }

    const employee = await resolveEmployeeByDeviceUserId(
      input.tenantId,
      input.deviceUserId,
    );
    if (!employee) {
      await prisma.rawPunch.create({
        data: {
          tenantId: input.tenantId,
          employeeId: "",
          deviceUserId: input.deviceUserId,
          deviceId: input.deviceId ?? null,
          timestamp: input.punchTimeUTC,
          punchType: input.punchType ?? 0,
          deviceName: input.deviceName ?? null,
          deviceLogHash: hash,
          isProcessed: true,
          isValid: false,
          rejectedReason: "NO_EMPLOYEE_MAPPING",
        },
      });
      return {
        success: false,
        rejectionReason: "NO_EMPLOYEE_MAPPING",
        error: `No employee for deviceUserId ${input.deviceUserId}`,
      };
    }

    const raw = await prisma.rawPunch.create({
      data: {
        tenantId: input.tenantId,
        employeeId: employee.id,
        deviceUserId: input.deviceUserId,
        deviceId: input.deviceId ?? null,
        timestamp: input.punchTimeUTC,
        punchType: input.punchType ?? 0,
        deviceName: input.deviceName ?? null,
        deviceLogHash: hash,
        isProcessed: false,
        isValid: true,
      },
    });

    const result = await withEmployeeLock(
      input.tenantId,
      employee.id,
      () =>
        processRawPunchForPrisma(
          {
            id: raw.id,
            employeeId: employee.id,
            timestamp: input.punchTimeUTC,
            tenantId: input.tenantId,
            deviceName: input.deviceName,
            deviceId: input.deviceId,
          },
          settings,
        ),
    );

    if (result.success) {
      await onPunchProcessed({
        tenantId: input.tenantId,
        deviceId: input.deviceId,
        deviceUserId: input.deviceUserId,
        employeeId: employee.id,
        timestamp: input.punchTimeUTC,
        action: result.action as "CLOCK_IN" | "CLOCK_OUT",
        deviceName: input.deviceName,
        source: input.source ?? "device_sync",
      });

      attendanceEvents.emit({
        type: "attendance.updated",
        tenantId: input.tenantId,
        employeeId: employee.id,
        workDate: result.workDate,
        action: result.action as "CLOCK_IN" | "CLOCK_OUT",
      });
      return {
        success: true,
        action: result.action,
        employeeId: employee.id,
      };
    }

    return {
      success: false,
      rejectionReason: result.reason ?? "IGNORED",
      employeeId: employee.id,
    };
  } catch (error: any) {
    if (error?.message === "LOCK_TIMEOUT") {
      return { success: false, rejectionReason: "LOCK_TIMEOUT", error: error.message };
    }
    logger.error("ingestPunch failed", error);
    return { success: false, rejectionReason: "ERROR", error: error?.message };
  }
}

export async function ingestPunchBatch(
  inputs: IngestPunchInput[],
  settings?: Parameters<typeof ingestPunch>[1],
): Promise<IngestBatchResult> {
  const sorted = [...inputs].sort(
    (a, b) => a.punchTimeUTC.getTime() - b.punchTimeUTC.getTime(),
  );

  const results: IngestBatchResult["results"] = [];
  let successful = 0;
  let failed = 0;
  let duplicates = 0;

  for (const input of sorted) {
    const r = await ingestPunch(input, settings);
    results.push(r);
    if (r.success) successful++;
    else if (r.rejectionReason === "DUPLICATE") duplicates++;
    else failed++;
  }

  return {
    total: inputs.length,
    successful,
    failed,
    duplicates,
    results,
  };
}

/** Parse device-local punch time to UTC using tenant timezone. */
export function parseDeviceLocalTime(
  localTime: string,
  timezone: string,
): Date | null {
  const trimmed = localTime.trim();
  const formats = [
    "yyyy-MM-dd HH:mm:ss",
    "yyyy-MM-dd HH:mm",
    "yyyy/MM/dd HH:mm:ss",
  ];
  for (const fmt of formats) {
    try {
      const local = parse(trimmed, fmt, new Date());
      if (!isNaN(local.getTime())) {
        return fromZonedTime(local, timezone);
      }
    } catch {
      // try next format
    }
  }
  const d = new Date(trimmed);
  return isNaN(d.getTime()) ? null : d;
}
