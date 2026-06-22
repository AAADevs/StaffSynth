import { createHash } from "crypto";
import { prisma } from "../services/prisma.service";
import { isInitialImportMode } from "./sync-notify-policy.service";

export type ActivityLogSource =
  | "device_sync"
  | "csv_upload"
  | "manual"
  | "push";

export interface RecordActivityInput {
  tenantId: string;
  employeeId: string;
  deviceId?: string | null;
  deviceUserId?: string;
  timestamp: Date;
  action: "CLOCK_IN" | "CLOCK_OUT";
  deviceName?: string | null;
  source?: ActivityLogSource;
}

function buildDedupeHash(input: RecordActivityInput): string {
  return createHash("sha256")
    .update(
      `${input.tenantId}:${input.employeeId}:${input.timestamp.toISOString()}:${input.action}`,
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

export async function recordAttendanceActivity(
  input: RecordActivityInput,
): Promise<void> {
  if (await isInitialImportMode(input.tenantId)) {
    return;
  }

  const dedupeHash = buildDedupeHash(input);
  const existing = await prisma.attendanceActivityLog.findUnique({
    where: {
      tenantId_dedupeHash: {
        tenantId: input.tenantId,
        dedupeHash,
      },
    },
    select: { id: true },
  });
  if (existing) return;

  const employeeName = await resolveEmployeeLabel(input.employeeId);
  const actionLabel =
    input.action === "CLOCK_IN" ? "punched in" : "punched out";

  await prisma.attendanceActivityLog.create({
    data: {
      tenantId: input.tenantId,
      employeeId: input.employeeId,
      deviceId: input.deviceId ?? null,
      action: input.action,
      punchTime: input.timestamp,
      source: input.source ?? "device_sync",
      employeeName,
      deviceName: input.deviceName ?? null,
      dedupeHash,
    },
  });
}

export async function listAttendanceActivityLogs(
  tenantId: string,
  options?: { limit?: number; cursor?: string },
) {
  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);

  const rows = await prisma.attendanceActivityLog.findMany({
    where: { tenantId },
    orderBy: [{ punchTime: "desc" }, { createdAt: "desc" }],
    take: limit + 1,
    ...(options?.cursor
      ? {
          cursor: { id: options.cursor },
          skip: 1,
        }
      : {}),
  });

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;

  return {
    logs: items.map((row) => ({
      id: row.id,
      employeeId: row.employeeId,
      employeeName: row.employeeName,
      action: row.action,
      punchTime: row.punchTime.toISOString(),
      source: row.source,
      deviceId: row.deviceId,
      deviceName: row.deviceName,
      createdAt: row.createdAt.toISOString(),
      message: formatActivityMessage(row),
    })),
    nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null,
    hasMore,
  };
}

function formatActivityMessage(row: {
  employeeName: string | null;
  action: string;
  punchTime: Date;
  deviceName: string | null;
  source: string;
}): string {
  const name = row.employeeName ?? "Employee";
  const verb = row.action === "CLOCK_OUT" ? "punched out" : "punched in";
  const timeStr = row.punchTime.toLocaleString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const devicePart = row.deviceName ? ` (${row.deviceName})` : "";
  return `${name} ${verb} at ${timeStr}${devicePart}`;
}
