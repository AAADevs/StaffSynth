import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { getAttendanceView } from "../repositories/attendance-view";
import { getDateKey } from "../utils/date-key";
import { RawAttendanceLogModel, storage } from "../storage";

export type AttendanceListStatus = "Present" | "Absent" | "Half Day" | "Active";

export interface AttendanceListItem {
  id: string;
  employeeId: string;
  employeeName: string;
  workDate: string;
  clockIn: string | null;
  clockOut: string | null;
  workHours: number;
  status: AttendanceListStatus;
  device: string | null;
}

type AttendanceListRequest = {
  companyId: string;
  employeeId?: number;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
};

type AttendanceListResponse = {
  records: AttendanceListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
};

function asDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toIsoOrNull(value: unknown): string | null {
  const date = asDate(value);
  return date ? date.toISOString() : null;
}

const logger = {
  error: (message: string, payload?: Record<string, unknown>) => {
    console.error(message, payload || {});
  },
};

function toTimeHHmm(value: unknown, timezone: string): string {
  const date = asDate(value);
  if (!date) return "00:00";
  const formatter = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: timezone,
  });
  return formatter.format(date);
}

function getDayBoundsForWorkDate(workDate: string, timezone: string): { startUtc: Date; endUtc: Date } {
  const [year, month, day] = workDate.split("-").map((v) => parseInt(v, 10));
  const localStart = new Date(year, month - 1, day, 0, 0, 0, 0);
  const localEnd = new Date(year, month - 1, day, 23, 59, 59, 999);
  return {
    startUtc: fromZonedTime(localStart, timezone),
    endUtc: fromZonedTime(localEnd, timezone),
  };
}

async function findFirstRawLog(params: {
  companyId: string;
  employeeId: number;
  workDate?: string;
  timezone: string;
}) {
  const { companyId, employeeId, workDate, timezone } = params;
  const query: any = {
    companyId,
    employeeId,
    isValid: true,
    punchTimeUTC: { $exists: true },
  };

  if (workDate) {
    const { startUtc, endUtc } = getDayBoundsForWorkDate(workDate, timezone);
    query.punchTimeUTC = { $gte: startUtc, $lte: endUtc };
  }

  return RawAttendanceLogModel.findOne(query)
    .sort({ punchTimeUTC: 1 })
    .select({ punchTimeUTC: 1, employeeId: 1 })
    .lean<any>();
}

async function findLastRawLog(params: {
  companyId: string;
  employeeId: number;
  workDate: string;
  timezone: string;
}) {
  const { companyId, employeeId, workDate, timezone } = params;
  const { startUtc, endUtc } = getDayBoundsForWorkDate(workDate, timezone);

  return RawAttendanceLogModel.findOne({
    companyId,
    employeeId,
    isValid: true,
    punchTimeUTC: { $gte: startUtc, $lte: endUtc },
  })
    .sort({ punchTimeUTC: -1 })
    .select({ punchTimeUTC: 1, employeeId: 1 })
    .lean<any>();
}

function toStatus(value: unknown, hasClockOut: boolean, state?: string, workMinutes?: number, workDate?: string): AttendanceListStatus {
  const normalized = String(value || "").trim().toLowerCase().replace(/_/g, "");
  // Only mark as "Active" if the record is for today AND state is IN
  if (state === "IN" && workDate) {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    if (workDate === todayStr) return "Active";
  }
  // IMPORTANT: Check explicit statuses BEFORE workMinutes fallback
  if (normalized === "absent") return "Absent";
  if (normalized === "halfday") return "Half Day";
  if (normalized === "paidleave") return "Present";
  if (normalized === "present" || normalized === "urgency") return "Present";
  // Fallback: if DB has no recognized status, use workMinutes
  if (workMinutes && workMinutes > 0) return "Present";
  return "Absent";
}

function toWorkDateString(params: {
  value: unknown;
  timezone: string;
  fallbackFromSessionStart?: Date | null;
}): string | null {
  const { value, timezone, fallbackFromSessionStart } = params;

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    const parsed = asDate(trimmed);
    if (parsed) {
      return getDateKey(toZonedTime(parsed, timezone));
    }
  }

  const parsed = asDate(value);
  if (parsed) {
    return getDateKey(toZonedTime(parsed, timezone));
  }

  if (fallbackFromSessionStart) {
    return getDateKey(toZonedTime(fallbackFromSessionStart, timezone));
  }

  return null;
}

function normalizeEmployeeName(raw: any, employeeMap: Map<number, any>): string {
  const employeeIdNum = Number(raw?.employeeId);
  const employee = employeeMap.get(employeeIdNum);
  const firstName = String(employee?.firstName || raw?.firstName || "").trim();
  const lastName = String(employee?.lastName || raw?.lastName || "").trim();
  const full = `${firstName} ${lastName}`.trim();
  if (full.length > 0) return full;
  return String(raw?.employeeName || "Unknown Employee");
}

async function normalizeRecordToDto(
  raw: any,
  timezone: string,
  employeeMap: Map<number, any>,
  companyId: string,
): Promise<AttendanceListItem> {
  // Explicitly check both field name variants (new schema: clockIn/clockOut, old schema: clockInUTC/clockOutUTC)
  let clockInDate = asDate(raw?.clockIn) ?? asDate(raw?.clockInUTC) ?? null;
  let clockOutDate = asDate(raw?.clockOut) ?? asDate(raw?.clockOutUTC) ?? null;
  const sessionStart = asDate(raw?.session?.startTime ?? raw?.sessionStart ?? null);
  const attendanceDayWorkDate = toWorkDateString({ value: raw?.workDate, timezone });

  const employeeIdNum = Number(raw?.employeeId);
  const employeeId = Number.isFinite(employeeIdNum) ? String(employeeIdNum) : "";

  const firstRawLog = await findFirstRawLog({
    companyId,
    employeeId: employeeIdNum,
    timezone,
    workDate: attendanceDayWorkDate || undefined,
  });

  const workDate =
    attendanceDayWorkDate ??
    (sessionStart ? getDateKey(toZonedTime(sessionStart, timezone)) : null) ??
    (firstRawLog?.punchTimeUTC ? getDateKey(toZonedTime(new Date(firstRawLog.punchTimeUTC), timezone)) : null);

  if (!workDate) {
    logger.error("DTO_MISSING_DATE", {
      employeeId,
      recordId: String(raw?.id ?? raw?._id ?? "unknown"),
    });
    throw new Error(
      `[ATTENDANCE_DTO_ASSERT] Missing required workDate after fallback resolution for employeeId=${employeeId || "<empty>"}, rawId=${String(raw?.id ?? raw?._id ?? "unknown")}`,
    );
  }

  const [firstRawOfDay, lastRawOfDay] = await Promise.all([
    findFirstRawLog({ companyId, employeeId: employeeIdNum, timezone, workDate }),
    findLastRawLog({ companyId, employeeId: employeeIdNum, timezone, workDate }),
  ]);

  if (!attendanceDayWorkDate) {
    clockInDate = asDate(firstRawOfDay?.punchTimeUTC) ?? clockInDate ?? sessionStart;
    clockOutDate = asDate(lastRawOfDay?.punchTimeUTC) ?? clockOutDate;
  } else {
    clockInDate = clockInDate ?? asDate(firstRawOfDay?.punchTimeUTC);
    clockOutDate = clockOutDate ?? asDate(lastRawOfDay?.punchTimeUTC);
  }

  // Compute workHours from actual clock dates (most reliable), fall back to model workMinutes
  let workHours = 0;
  if (clockInDate && clockOutDate) {
    const diffMs = clockOutDate.getTime() - clockInDate.getTime();
    // Sanity: if diff is negative or > 24h, it's likely corrupted data — fall back to workMinutes
    if (diffMs > 0 && diffMs <= 24 * 60 * 60 * 1000) {
      workHours = Number((diffMs / (1000 * 60 * 60)).toFixed(2));
    } else if (typeof raw?.workMinutes === 'number' && raw.workMinutes > 0 && raw.workMinutes <= 1440) {
      workHours = Number((raw.workMinutes / 60).toFixed(2));
    }
  } else if (typeof raw?.workMinutes === 'number' && raw.workMinutes > 0 && raw.workMinutes <= 1440) {
    workHours = Number((raw.workMinutes / 60).toFixed(2));
  }

  const effectiveWorkMinutes = workHours > 0 ? Math.round(workHours * 60) : 0;
  const status = toStatus(raw?.status ?? raw?.attendanceStatus, !!clockOutDate, raw?.state, effectiveWorkMinutes, workDate);

  const clockIn = toIsoOrNull(clockInDate);
  const clockOut = toIsoOrNull(clockOutDate);

  const normalized: AttendanceListItem = {
    id: String(raw?.id ?? raw?._id ?? `${employeeId}-${workDate}`),
    employeeId,
    employeeName: normalizeEmployeeName(raw, employeeMap),
    workDate,
    clockIn,
    clockOut,
    workHours,
    status,
    device: raw?.deviceId ? String(raw.deviceId) : (raw?.device ? String(raw.device) : null),
  };

  if (!normalized.workDate || !normalized.employeeId) {
    throw new Error(
      `[ATTENDANCE_DTO_ASSERT] Missing required field(s): employeeId=${normalized.employeeId || "<empty>"}, workDate=${normalized.workDate || "<empty>"}, rawId=${String(raw?.id ?? raw?._id ?? "unknown")}`,
    );
  }

  return normalized;
}

function assertNormalizedRecords(records: AttendanceListItem[]): void {
  for (let index = 0; index < records.length; index += 1) {
    const item = records[index];
    if (!item.employeeId || !item.workDate) {
      throw new Error(
        `[ATTENDANCE_DTO_ASSERT] Invalid normalized record at index=${index}: employeeId=${item.employeeId || "<empty>"}, workDate=${item.workDate || "<empty>"}`,
      );
    }
  }
}

export async function getAttendanceListResponse(
  req: AttendanceListRequest,
): Promise<AttendanceListResponse> {
  const { companyId, employeeId, startDate, endDate, page, limit } = req;

  const query: any = { companyId };
  if (typeof employeeId === "number" && Number.isFinite(employeeId)) {
    query.employeeId = employeeId;
  }

  if (startDate && endDate) {
    // Convert YYYY-MM-DD strings to Date objects for proper MongoDB comparison
    const startParts = startDate.split('-').map(Number);
    const endParts = endDate.split('-').map(Number);
    const startUtc = new Date(Date.UTC(startParts[0], startParts[1] - 1, startParts[2], 0, 0, 0, 0));
    const endUtc = new Date(Date.UTC(endParts[0], endParts[1] - 1, endParts[2], 23, 59, 59, 999));
    query.workDate = { $gte: startUtc, $lte: endUtc };
  }

  const selectFields = {
    id: 1,
    employeeId: 1,
    companyId: 1,
    workDate: 1,
    clockIn: 1,
    clockOut: 1,
    clockInUTC: 1,
    clockOutUTC: 1,
    workMinutes: 1,
    status: 1,
    state: 1,
    source: 1,
    deviceId: 1,
    lastPunchAt: 1,
  };

  const sort = { workDate: -1, _id: -1 };
  const effectivePage = Math.max(1, page);
  const safeLimit = Math.max(1, Math.min(limit, 500));
  const skip = (effectivePage - 1) * safeLimit;

  const [companySettings, employees, dayRecords, total] = await Promise.all([
    storage.getCompanySettings(companyId),
    storage.getEmployees(companyId),
    getAttendanceView({
      op: "find",
      filters: query,
      select: selectFields,
      sort: sort as any,
      skip,
      limit: safeLimit,
    }),
    getAttendanceView({ op: "count", filters: query }),
  ]);

  const timezone = companySettings?.timezone || "UTC";
  const employeeMap = new Map((employees || []).map((emp: any) => [Number(emp.id), emp]));

  const mergedRawRecords: any[] = [...(dayRecords as any[])];
  const records = await Promise.all(
    mergedRawRecords.map((raw) => normalizeRecordToDto(raw, timezone, employeeMap, companyId)),
  );
  assertNormalizedRecords(records);

  const totalPages = Math.ceil(Number(total || 0) / safeLimit);

  return {
    records,
    total: Number(total || 0),
    page: effectivePage,
    limit: safeLimit,
    totalPages,
    hasMore: effectivePage < totalPages,
  };
}
