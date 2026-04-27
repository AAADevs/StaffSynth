import { toZonedTime, fromZonedTime } from 'date-fns-tz';

import { getAttendanceView, getRawAttendanceLogsView } from '../repositories/attendance-view';
import { getDateKey } from '../utils/date-key';
import { storage, RawAttendanceLogModel } from '../storage';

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
  tz: string,
  presentMinMinutes: number = 420,
  halfdayMinMinutes: number = 300,
  hasClockIn: any,  
  hasClockOut: any 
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

  if (workMinutes >= presentMinMinutes) return 'Present';
  if (workMinutes >= halfdayMinMinutes) return 'Half Day';
  if (hasClockIn && hasClockOut && workMinutes === 0) {
     return 'Present'; 
  }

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
  employeeMap: Map<number, any>,
  presentMinMinutes: number = 420,
  halfdayMinMinutes: number = 300,
): Promise<AttendanceListItem> {
  const employeeIdNum = Number(raw.employeeId);

  const employeeId = String(employeeIdNum);

  const workDate = formatDateKey(
    asDate(raw.workDate)!,
    tz
  );

  const clockIn = asDate(raw.clockIn);
  const clockOut = asDate(raw.clockOut);

  /* Work hours (engine is authoritative, cap at 24 h for corrupt values) */

  let workHours = 0;

  if (
    typeof raw.workMinutes === 'number' &&
    raw.workMinutes >= 0
  ) {
    const cappedMinutes = Math.min(raw.workMinutes, 1440);
    workHours = Number(
      (cappedMinutes / 60).toFixed(2)
    );
  }

  const status = normalizeStatus(
    raw.status,
    raw.state,
    raw.workMinutes || 0,
    workDate,
    tz,
    presentMinMinutes,
    halfdayMinMinutes,
    raw.clockIn,
    raw.clockOut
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

  // Fetch company timezone FIRST — needed to convert date strings to UTC correctly.
  // Stored workDate values are company-timezone midnight in UTC (e.g. Asia/Karachi
  // midnight 2026-02-23 00:00 PKT = 2026-02-22T19:00:00Z). Using plain Date.UTC
  // would shift the range by the UTC offset and return zero results.
  const earlySettings = await storage.getCompanySettings(companyId);
  const tz = earlySettings?.timezone || 'UTC';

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
    const startUtc = fromZonedTime(`${startDate}T00:00:00`, tz);
    const endUtc = fromZonedTime(`${endDate}T23:59:59.999`, tz);

    query.workDate = {
      $gte: startUtc,
      $lte: endUtc,
    };
  }

  // console.log('[ATTENDANCE_LIST] Query:', {
  //   companyId,
  //   tz,
  //   startDate,
  //   endDate,
  //   workDateFilter: query.workDate ? {
  //     gte: query.workDate.$gte?.toISOString(),
  //     lte: query.workDate.$lte?.toISOString(),
  //   } : 'none (all records)',
  // });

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

    // getAttendanceView({
    //   // op: 'find',
    //   // filters: query,
    //   // select,
    //   // sort,
    //   // skip,
    //   // limit: safeLimit,
    // }),

    getRawAttendanceLogsView({
     op: 'find',
      filters: query,
      select,
      sort,
      skip,
      limit: safeLimit,
    }),
  ]);

  // console.log('[ATTENDANCE_LIST] Results:', {
  //   total,
  //   recordsReturned: (records as any[]).length,
  //   timezone: tz,
  //   settingsFound: !!settings,
  // });

  const presentMinMinutes = settings?.minHoursForPresent != null
    ? Math.round((settings as any).minHoursForPresent * 60) : 420;
  const halfdayMinMinutes = settings?.minHoursForHalfDay != null
    ? Math.round((settings as any).minHoursForHalfDay * 60) : 300;

  const employeeMap = new Map(
    (employees || []).map((e: any) => [
      Number(e.id),
      e,
    ])
  );

  /* ----------------------------------
     NORMALIZE
  ---------------------------------- */
  // const mongoose = await import("mongoose");
  // const RawRecordModel = mongoose.model("RawRecord");

  // const list = await Promise.all(
  //   (records as any[]).map((r) =>
  //     normalizeRecord(r, tz, employeeMap, presentMinMinutes, halfdayMinMinutes)
  //   )
  // );

  /* ----------------------------------
   NORMALIZE (Updated to include Raw Logs)
---------------------------------- */

// We import the RawRecord model to query it
  const list = await Promise.all(
  (records as any[]).map(async (r) => {
    // const normalized = await normalizeRecord(r, tz, employeeMap, presentMinMinutes, halfdayMinMinutes);
    const employee = employeeMap.get(Number(r.employeeId));
    const shift = employee?.shift;

    if (shift && shift.daysOfWeek) {
      const workDate = new Date(r.workDate);
      const dayName = workDate.toLocaleString('en-US', { weekday: 'long' }).toLowerCase();

      // If the current day is NOT in the shift's scheduled days, skip/return null
      if (!shift.daysOfWeek.includes(dayName)) {
        return null; 
      }
    }
    const normalized = await normalizeRecord(r, tz, employeeMap, presentMinMinutes, halfdayMinMinutes);
    let customStatus = normalized.status;
   
    let rawLogs = [];
    let searchStart = new Date(r.workDate);
    let searchEnd = new Date(r.workDate);
    // 1. Generate the date string to match the device format (e.g., "Mar 31 2026")

   if (shift && shift.startTime && shift.endTime) {
  // 1. Determine if shift is overnight
  const [sH, sM] = shift.startTime.split(':').map(Number);
  const [eH, eM] = shift.endTime.split(':').map(Number);
  const isOvernight = (sH > eH) || (sH === eH && sM > eM);

  // 2. Format the Current Day string (e.g., "Apr 14 2026")
  const d = new Date(r.workDate);
    const formatDate = (date:any) => {
    const month = date.toLocaleString('en-US', { month: 'short', timeZone: tz  });
    const day = date.getDate().toString().padStart(2, '0');
    const year = date.getFullYear();
    return `${month} ${day} ${year}`;
  };
  // const month = d.toLocaleString('en-US', { month: 'short' });
  // const day = d.getDate().toString().padStart(2, '0');
  // const year = d.getFullYear();
  // let searchRegex = `${month} ${day} ${year}`; 
   let searchRegex = formatDate(d);

  // 3. If Overnight, add the Next Day to the regex
  if (isOvernight) {
      const nextD = new Date(d);
    nextD.setDate(d.getDate() + 1);
    searchRegex = `${searchRegex}|${formatDate(nextD)}`;
  }

  // 4. Query the raw logs using the dynamic regex
  rawLogs = await RawAttendanceLogModel.find({
    companyId: companyId,
    employeeId: r.employeeId,
    "rawPayload.recordTime": { $regex: searchRegex }
  }).lean();

// 3. FIX: Manual Time Window Filtering
  // We use the string timestamps to build valid comparison dates
  const shiftStartBase = new Date(d);
  shiftStartBase.setHours(sH, sM, 0);

  const MAX_HOURS = 18; // Adjust to 14 or 16 based on your needs
  const maxEndThreshold = new Date(shiftStartBase.getTime() + (MAX_HOURS * 60 * 60 * 1000));
  const earlyThreshold = new Date(shiftStartBase.getTime() - (3 * 60 * 60 * 1000)); // 3 hours early margin

  rawLogs = rawLogs.filter(log => {
    // Ensure we are parsing the string correctly
    const punchTime = new Date(log.rawPayload.recordTime);
    
    // Check if the log is within the 18-hour window from the shift start
    const isWithinWindow = punchTime >= earlyThreshold && punchTime <= maxEndThreshold;
    return isWithinWindow;
  });

  // 4. Sort to ensure chronological order
  rawLogs.sort((a, b) => 
    new Date(a.rawPayload.recordTime).getTime() - new Date(b.rawPayload.recordTime).getTime()
  );
  // Note: searchStart/searchEnd can still be used for JS-side 
  // filtering if you need to trim logs outside the specific shift hours.
}
else {
      // FALLBACK: Original logic if no shift is allocated
      const d = new Date(r.workDate);
      const month = d.toLocaleString('en-US', { month: 'short' });
      const day = d.getDate().toString().padStart(2, '0');
      const searchString = `${month} ${day} ${d.getFullYear()}`;

      rawLogs = await RawAttendanceLogModel.find({
        companyId: companyId,
        employeeId: r.employeeId,
        "rawPayload.recordTime": { $regex: searchString }
      }).lean();
    }
    // | ========================= Old Working code ============== |
    // const d = new Date(r.workDate);
    // const month = d.toLocaleString('en-US', { month: 'short' });
    // const day = d.getDate().toString().padStart(2, '0');
    // const year = d.getFullYear();
    // const searchString = `${month} ${day} ${year}`; // Result: "Mar 31 2026"
    // | ========================= Old Working code ============== |

    // // 2. Query the raw logs using a regex on the recordtime string
    // const rawLogs = await RawAttendanceLogModel.find({
    //   companyId: companyId,
    //   employeeId: r.employeeId,
    //   "rawPayload.recordTime": { $regex: searchString }
    // }).lean();

    let finalLogs = [];
    let customClockIn = normalized.clockIn;
    let customClockOut = normalized.clockOut;

    if (rawLogs.length > 0) {
      const sorted = rawLogs.sort((a, b) => 
        new Date(a.rawPayload.recordTime).getTime() - new Date(b.rawPayload.recordTime).getTime()
      );

      // const first = sorted[0];
      // const last = sorted[sorted.length - 1];

      const formatToTime = (dateStr: string) => {
        if (!dateStr) return null;
        return new Date(dateStr).toLocaleString('en-US', { 
            month: 'long', day: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit', hour12: true,
            timeZone: tz
        }).replace(' at ', ', ');
      };

      // customClockIn = formatToTime(first.rawPayload.recordTime);
       const first = rawLogs[0];
        const last = rawLogs[rawLogs.length - 1];
          customClockIn = new Date(first.rawPayload.recordTime).toISOString();
            customClockOut = rawLogs.length > 1 
        ? new Date(last.rawPayload.recordTime).toISOString() 
        : null;
        customStatus = "clockedIn"; 
      // // Only set clock out if there is more than one unique log
      // customClockOut = sorted.length > 1 ? formatToTime(last.rawPayload.recordTime) : null;
      // finalLogs = sorted.length > 1 ? [first, last] : [first];
    }

    return {
      ...normalized,
      clockIn: customClockIn,
      clockOut: customClockOut,
      // status: finalStatus, 
      rawLogs: finalLogs,
      employee,
      status: customStatus
    };

  //   if (rawLogs.length > 0) {
  //     // 3. Sort by the device's string time to ensure chronologically correct order
  //     const sorted = rawLogs.sort((a, b) => 
  //       new Date(a.rawPayload.recordtime).getTime() - new Date(b.rawPayload.recordtime).getTime()
  //     );

  //     const first = sorted[0];
  //     const last = sorted[sorted.length - 1];

  //  const formatToTime = (dateStr: string) => {
  //       if (!dateStr) return null;
  //       const date = new Date(dateStr);
  //       // Use the company timezone for display formatting
  //       return date.toLocaleString('en-US', { 
  //           month: 'long',   // "April"
  //           day: '2-digit',  // "09"
  //           year: 'numeric', // "2026"
  //           hour: '2-digit', // "10"
  //           minute: '2-digit',
  //           hour12: true,
  //           timeZone: tz
  //       }).replace(' at ', ', ');;
  //     };

  //     // 5. Override with formatted times
  //     customClockIn = formatToTime(first.rawPayload.recordTime);
  //     customClockOut = sorted.length > 1 ? formatToTime(last.rawPayload.recordTime) : null;


  //     // 5. Attach only the First and Last log to the final record
  //     finalLogs = sorted.length > 1 ? [first, last] : [first];
  //   }

  //   return {
  //     ...normalized,
  //     clockIn: customClockIn,
  //     clockOut: customClockOut,
  //     rawLogs: finalLogs
  //   };
  })
);


  const totalPages = Math.ceil(
    Number(total || 0) / safeLimit
  );

   const _list = list.filter(Boolean);

  return {
    records: _list,

    allRecords: records,

    total: Number(total || 0),

    page: safePage,

    limit: safeLimit,

    totalPages,

    hasMore: safePage < totalPages,
  };
}


