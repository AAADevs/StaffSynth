import mongoose from "mongoose";
import { createHash } from "crypto";
import { storage } from "../storage";

const AttendanceActivityLogSchema = new mongoose.Schema(
  {
    id: { type: Number, required: true, unique: true },
    companyId: { type: String, required: true },
    employeeId: { type: Number, required: true },
    deviceId: { type: String, default: null },
    action: { type: String, required: true },
    punchTime: { type: Date, required: true },
    source: { type: String, default: "device_sync" },
    employeeName: { type: String, default: null },
    deviceName: { type: String, default: null },
    dedupeHash: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { strict: true },
);

AttendanceActivityLogSchema.index(
  { companyId: 1, dedupeHash: 1 },
  { unique: true },
);
AttendanceActivityLogSchema.index({ companyId: 1, punchTime: -1 });

const AttendanceActivityLogModel =
  mongoose.models.AttendanceActivityLog ||
  mongoose.model("AttendanceActivityLog", AttendanceActivityLogSchema);

export type ActivityLogSource =
  | "device_sync"
  | "csv_upload"
  | "manual"
  | "push";

export interface RecordActivityInput {
  companyId: string;
  employeeId: number;
  deviceId?: string | null;
  timestamp: Date;
  action: "CLOCK_IN" | "CLOCK_OUT";
  deviceName?: string | null;
  source?: ActivityLogSource;
}

async function nextLogId(): Promise<number> {
  const last = await AttendanceActivityLogModel.findOne()
    .sort({ id: -1 })
    .select("id")
    .lean();
  return (last?.id ?? 0) + 1;
}

function buildDedupeHash(input: RecordActivityInput): string {
  return createHash("sha256")
    .update(
      `${input.companyId}:${input.employeeId}:${input.timestamp.toISOString()}:${input.action}`,
    )
    .digest("hex");
}

async function resolveEmployeeLabel(employeeId: number): Promise<string> {
  const emp = await storage.getEmployee(employeeId).catch(() => null);
  if (!emp) return String(employeeId);
  const name = `${emp.firstName ?? ""} ${emp.lastName ?? ""}`.trim();
  return name || emp.employeeId || String(employeeId);
}

function formatMessage(row: {
  employeeName?: string | null;
  action: string;
  punchTime: Date;
  deviceName?: string | null;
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

export async function recordAttendanceActivity(
  input: RecordActivityInput,
): Promise<void> {
  const dedupeHash = buildDedupeHash(input);
  const existing = await AttendanceActivityLogModel.findOne({
    companyId: input.companyId,
    dedupeHash,
  })
    .select({ _id: 1 })
    .lean();
  if (existing) return;

  const employeeName = await resolveEmployeeLabel(input.employeeId);
  const id = await nextLogId();

  await AttendanceActivityLogModel.create({
    id,
    companyId: input.companyId,
    employeeId: input.employeeId,
    deviceId: input.deviceId ?? null,
    action: input.action,
    punchTime: input.timestamp,
    source: input.source ?? "device_sync",
    employeeName,
    deviceName: input.deviceName ?? null,
    dedupeHash,
  });
}

export async function listAttendanceActivityLogs(
  companyId: string,
  options?: { limit?: number; cursor?: number },
) {
  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
  const query: Record<string, unknown> = { companyId };

  if (options?.cursor) {
    const cursorDoc = await AttendanceActivityLogModel.findOne({
      id: options.cursor,
      companyId,
    }).lean();
    if (cursorDoc?.punchTime) {
      query.punchTime = { $lt: cursorDoc.punchTime };
    }
  }

  const rows = await AttendanceActivityLogModel.find(query)
    .sort({ punchTime: -1, id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;

  return {
    logs: items.map((row) => ({
      id: row.id,
      employeeId: row.employeeId,
      employeeName: row.employeeName,
      action: row.action,
      punchTime: new Date(row.punchTime).toISOString(),
      source: row.source,
      deviceId: row.deviceId,
      deviceName: row.deviceName,
      createdAt: new Date(row.createdAt).toISOString(),
      message: formatMessage({
        employeeName: row.employeeName,
        action: row.action,
        punchTime: new Date(row.punchTime),
        deviceName: row.deviceName,
      }),
    })),
    nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null,
    hasMore,
  };
}
