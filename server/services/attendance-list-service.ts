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
  clockIn: string;
  clockOut: string;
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

function toStatus(value: unknown, hasClockOut: boolean): AttendanceListStatus {
  const normalized = String(value || "").trim().toUpperCase();
  if (normalized === "ACTIVE") return "Active";
  if (!hasClockOut) return "Active";
  if (normalized === "ABSENT") return "Absent";
  if (normalized === "HALF_DAY") return "Half Day";
  return "Present";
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
  let clockInDate = asDate(raw?.clockInUTC ?? raw?.clockIn ?? null);
  let clockOutDate = asDate(raw?.clockOutUTC ?? raw?.clockOut ?? null);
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

  const workHours = clockInDate && clockOutDate
    ? Number(((clockOutDate.getTime() - clockInDate.getTime()) / (1000 * 60 * 60)).toFixed(2))
    : 0;

  const status = toStatus(raw?.status ?? raw?.attendanceStatus, !!clockOutDate);

  const clockIn = toTimeHHmm(clockInDate, timezone);
  const clockOut = toTimeHHmm(clockOutDate, timezone);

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
    query.workDate = { $gte: startDate, $lte: endDate };
  }

  const selectFields = {
    id: 1,
    employeeId: 1,
    companyId: 1,
    workDate: 1,
    clockInUTC: 1,
    clockOutUTC: 1,
    status: 1,
    source: 1,
    deviceId: 1,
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
