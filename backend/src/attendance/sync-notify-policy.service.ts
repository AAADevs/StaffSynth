/**
 * First import: notifications panel entries (no frontend push toast).
 * After initial import: per-punch device sync logs only (no notifications / push).
 */

import { createHash } from "crypto";
import { prisma } from "../services/prisma.service";
import { createNotification } from "../notifications/notification.service";
import logger from "../common/logger";
import {
  recordAttendanceActivity,
  type ActivityLogSource,
} from "./activity-log.service";

export interface PunchNotifyContext {
  tenantId: string;
  deviceId?: string | null;
  deviceUserId: string;
  employeeId: string;
  timestamp: Date;
  action?: "CLOCK_IN" | "CLOCK_OUT";
  deviceName?: string | null;
  source?: ActivityLogSource;
}

const initialImportCache = new Map<string, boolean>();

export async function isInitialImportMode(tenantId: string): Promise<boolean> {
  if (initialImportCache.has(tenantId)) {
    return initialImportCache.get(tenantId)!;
  }
  const settings = await prisma.tenantSetting.findUnique({
    where: { tenantId },
    select: { initialAttendanceImportCompleted: true },
  });
  const initial = !settings?.initialAttendanceImportCompleted;
  initialImportCache.set(tenantId, initial);
  return initial;
}

export function clearInitialImportCache(tenantId?: string) {
  if (tenantId) initialImportCache.delete(tenantId);
  else initialImportCache.clear();
}

export async function markInitialImportComplete(tenantId: string) {
  await prisma.tenantSetting.updateMany({
    where: { tenantId },
    data: { initialAttendanceImportCompleted: true },
  });
  initialImportCache.set(tenantId, false);
}

function punchDedupeHash(ctx: PunchNotifyContext): string {
  return createHash("sha256")
    .update(
      `${ctx.tenantId}:${ctx.deviceUserId}:${ctx.timestamp.toISOString()}`,
    )
    .digest("hex");
}

async function resolveEmployeeLabel(employeeId: string): Promise<string> {
  const emp = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { firstName: true, lastName: true, employeeId: true },
  });
  if (!emp) return employeeId;
  const name = `${emp.firstName} ${emp.lastName}`.trim();
  return name || emp.employeeId || employeeId;
}

export async function onPunchProcessed(ctx: PunchNotifyContext): Promise<void> {
  if (!ctx.action) return;

  const initial = await isInitialImportMode(ctx.tenantId);

  if (initial) {
    const label = await resolveEmployeeLabel(ctx.employeeId);
    const actionLabel = ctx.action === "CLOCK_IN" ? "checked in" : "checked out";
    const timeStr = ctx.timestamp.toLocaleString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      day: "numeric",
      month: "short",
    });

    await createNotification({
      tenantId: ctx.tenantId,
      type: "attendance.initial_import",
      title:
        ctx.action === "CLOCK_IN"
          ? "Initial sync — check-in"
          : "Initial sync — check-out",
      message: `${label} ${actionLabel} at ${timeStr}`,
      meta: {
        audience: "super_admin",
        employeeId: ctx.employeeId,
        deviceUserId: ctx.deviceUserId,
        deviceId: ctx.deviceId,
        action: ctx.action,
        timestamp: ctx.timestamp.toISOString(),
      },
      dedupeHash: punchDedupeHash(ctx),
      priority: "normal",
    });
    return;
  }

  await recordAttendanceActivity({
    tenantId: ctx.tenantId,
    employeeId: ctx.employeeId,
    deviceId: ctx.deviceId,
    deviceUserId: ctx.deviceUserId,
    timestamp: ctx.timestamp,
    action: ctx.action,
    deviceName: ctx.deviceName,
    source: ctx.source ?? "device_sync",
  });
}

export async function notifyInitialImportSummary(
  tenantId: string,
  stats: {
    source: "device_sync" | "csv_upload";
    deviceId?: string;
    deviceName?: string;
    processed: number;
    failed: number;
    skipped: number;
  },
) {
  const initial = await isInitialImportMode(tenantId);
  if (!initial) return;

  const sourceLabel =
    stats.source === "csv_upload" ? "CSV import" : "device sync";
  const devicePart = stats.deviceName ? ` (${stats.deviceName})` : "";

  await createNotification({
    tenantId,
    type: "attendance.initial_import_complete",
    title: `Initial ${sourceLabel} complete`,
    message: `Processed ${stats.processed} punch(es)${devicePart}. ${stats.failed} failed, ${stats.skipped} skipped.`,
    meta: { audience: "super_admin", ...stats },
    dedupeHash: createHash("sha256")
      .update(
        `${tenantId}:initial_complete:${stats.source}:${stats.deviceId ?? "all"}:${Date.now()}`,
      )
      .digest("hex"),
    priority: "high",
  });

  await markInitialImportComplete(tenantId);
  logger.info(
    `Initial attendance import marked complete for tenant ${tenantId}`,
  );
}
