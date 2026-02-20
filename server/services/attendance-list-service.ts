import { toZonedTime } from 'date-fns-tz';

import { getAttendanceView } from '../repositories/attendance-view';
import { getDateKey } from '../utils/date-key';
import { storage } from '../storage';

/* ======================================================
   TYPES
====================================================== */

export type AttendanceListStatus =
  | 'Present'
  | 'Absent'
  | 'Half Day'
  | 'Active';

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

/* ======================================================
   HELPERS
====================================================== */

function asDate(v: unknown): Date | null {
  if (!v) return null;

  if (v instanceof Date && !isNaN(v.getTime())) {
    return v;
  }

  const d = new Date(String(v));

  return isNaN(d.getTime()) ? null : d;
}

function isoOrNull(v: unknown): string | null {
  const d = asDate(v);
  return d ? d.toISOString() : null;
}

function formatDateKey(
  date: Date,
  tz: string
): string {
  return getDateKey(toZonedTime(date, tz));
}

function normalizeStatus(
  raw: string,
  state: string,
  workMinutes: number,
  workDate: string,
  tz: string
): AttendanceListStatus {
  const normalized = String(raw || '')
    .toLowerCase()
    .replace(/_/g, '');

  /* Active = today + IN */
  if (state === 'IN') {
    const today = formatDateKey(new Date(), tz);

    if (workDate === today) {
      return 'Active';
    }
  }

  if (normalized === 'present') return 'Present';
  if (normalized === 'halfday') return 'Half Day';
  if (normalized === 'paidleave') return 'Present';
  if (normalized === 'absent') return 'Absent';

  if (workMinutes >= 300) return 'Half Day';
  if (workMinutes >= 420) return 'Present';

  return 'Absent';
}

function normalizeName(
  employeeId: number,
  employeeMap: Map<number, any>
): string {
  const emp = employeeMap.get(employeeId);

  if (!emp) return 'Unknown Employee';

  const first = String(emp.firstName || '').trim();
  const last = String(emp.lastName || '').trim();

  const full = `${first} ${last}`.trim();

  if (full) return full;

  return String(emp.displayName || emp.email || 'Employee');
}

/* ======================================================
   NORMALIZER
====================================================== */

async function normalizeRecord(
  raw: any,
  tz: string,
  employeeMap: Map<number, any>
): Promise<AttendanceListItem> {
  const employeeIdNum = Number(raw.employeeId);

  const employeeId = String(employeeIdNum);

  const workDate = formatDateKey(
    asDate(raw.workDate)!,
    tz
  );

  const clockIn = asDate(raw.clockIn);
  const clockOut = asDate(raw.clockOut);

  /* Work hours (engine is authoritative) */

  let workHours = 0;

  if (
    typeof raw.workMinutes === 'number' &&
    raw.workMinutes >= 0 &&
    raw.workMinutes <= 1440
  ) {
    workHours = Number(
      (raw.workMinutes / 60).toFixed(2)
    );
  }

  const status = normalizeStatus(
    raw.status,
    raw.state,
    raw.workMinutes || 0,
    workDate,
    tz
  );

  const normalized: AttendanceListItem = {
    id: String(raw._id),

    employeeId,

    employeeName: normalizeName(
      employeeIdNum,
      employeeMap
    ),

    workDate,

    clockIn: isoOrNull(clockIn),

    clockOut: isoOrNull(clockOut),

    workHours,

    status,

    device: raw.deviceId
      ? String(raw.deviceId)
      : null,
  };

  if (!normalized.employeeId || !normalized.workDate) {
    throw new Error(
      `Invalid record: ${raw._id}`
    );
  }

  return normalized;
}

/* ======================================================
   MAIN SERVICE
====================================================== */

export async function getAttendanceListResponse(
  req: AttendanceListRequest
): Promise<AttendanceListResponse> {
  const {
    companyId,
    employeeId,
    startDate,
    endDate,
    page,
    limit,
  } = req;

  /* ----------------------------------
     QUERY
  ---------------------------------- */

  const query: any = { companyId };

  if (
    typeof employeeId === 'number' &&
    Number.isFinite(employeeId)
  ) {
    query.employeeId = employeeId;
  }

  if (startDate && endDate) {
    const s = startDate.split('-').map(Number);
    const e = endDate.split('-').map(Number);

    const startUtc = new Date(
      Date.UTC(s[0], s[1] - 1, s[2], 0, 0, 0)
    );

    const endUtc = new Date(
      Date.UTC(
        e[0],
        e[1] - 1,
        e[2],
        23,
        59,
        59,
        999
      )
    );

    query.workDate = {
      $gte: startUtc,
      $lte: endUtc,
    };
  }

  /* ----------------------------------
     PAGINATION
  ---------------------------------- */

  const safePage = Math.max(1, page);

  const safeLimit = Math.max(
    1,
    Math.min(limit, 500)
  );

  const skip = (safePage - 1) * safeLimit;

  const sort = {
    workDate: -1,
    _id: -1,
  };

  const select = {
    employeeId: 1,
    workDate: 1,
    clockIn: 1,
    clockOut: 1,
    workMinutes: 1,
    status: 1,
    state: 1,
    deviceId: 1,
  };

  /* ----------------------------------
     LOAD
  ---------------------------------- */

  const [
    settings,
    employees,
    records,
    total,
  ] = await Promise.all([
    storage.getCompanySettings(companyId),

    storage.getEmployees(companyId),

    getAttendanceView({
      op: 'find',
      filters: query,
      select,
      sort,
      skip,
      limit: safeLimit,
    }),

    getAttendanceView({
      op: 'count',
      filters: query,
    }),
  ]);

  const tz = settings?.timezone || 'UTC';

  const employeeMap = new Map(
    (employees || []).map((e: any) => [
      Number(e.id),
      e,
    ])
  );

  /* ----------------------------------
     NORMALIZE
  ---------------------------------- */

  const list = await Promise.all(
    (records as any[]).map((r) =>
      normalizeRecord(r, tz, employeeMap)
    )
  );

  const totalPages = Math.ceil(
    Number(total || 0) / safeLimit
  );

  return {
    records: list,

    total: Number(total || 0),

    page: safePage,

    limit: safeLimit,

    totalPages,

    hasMore: safePage < totalPages,
  };
}
