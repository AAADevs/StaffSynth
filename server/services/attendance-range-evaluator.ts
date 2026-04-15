import { storage } from "../storage";
import { toZonedTime, fromZonedTime } from "date-fns-tz";
import { getDateKey } from "../utils/date-key";

type RangeRecord = {
  employeeId: number;
  workDate: string;
  workMinutes?: number | null;
  minutes?: number | null;
  clockInUTC?: Date | null;
  clockOutUTC?: Date | null;
  clockIn?: Date | null;
  clockOut?: Date | null;
  deviceId?: string | null;
  status?: string | null;
  attendanceStatus?: string | null;
};

export async function getDailyAttendanceRange(
  companyId: string,
  start: Date,
  end: Date,
) {
  const employees = await storage.listActiveEmployees(companyId);
  if (employees.length === 0) {
    return [];
  }

  const settings = await storage.getCompanySettings(companyId);
  const timezone = settings?.timezone || "UTC";
  const records = (await storage.getDailyRange(companyId, start, end)) as any[];
  const grouped = new Map<string, RangeRecord>();

  const normalizeWorkDate = (value: unknown): string | null => {
    if (!value) return null;
    if (typeof value === "string") {
      const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
      if (match) return match[1];
      const parsed = new Date(value);
      if (isNaN(parsed.getTime())) return null;
      return getDateKey(toZonedTime(parsed, timezone));
    }
    if (value instanceof Date) {
      if (isNaN(value.getTime())) return null;
      return getDateKey(toZonedTime(value, timezone));
    }
    const parsed = new Date(String(value));
    if (isNaN(parsed.getTime())) return null;
    return getDateKey(toZonedTime(parsed, timezone));
  };

  for (const r of records) {
    const workDateKey = normalizeWorkDate(r.workDate);
    if (!workDateKey) continue;
    const key = `${r.employeeId}-${workDateKey}`;
    grouped.set(key, r);
  }

  const minHoursForHalfDay = settings?.minHoursForHalfDay ?? 4;
  const defaultHalfDayMinutes = Math.round(minHoursForHalfDay * 60);

  const startZoned = toZonedTime(start, timezone);
  const endZoned = toZonedTime(end, timezone);
  const rangeStart = new Date(
    startZoned.getFullYear(),
    startZoned.getMonth(),
    startZoned.getDate(),
    0,
    0,
    0,
    0,
  );
  const rangeEnd = new Date(
    endZoned.getFullYear(),
    endZoned.getMonth(),
    endZoned.getDate(),
    0,
    0,
    0,
    0,
  );

  const result: Array<{
    employee: string;
    employeeId: number;
    date: Date;
    clockIn: Date | null;
    clockOut: Date | null;
    duration: number;
    status: "PRESENT" | "HALF_DAY" | "ABSENT";
    device: string | null;
    absenceReason?: "no_record" | "flagged_absent";
  }> = [];

  for (const emp of employees) {
    for (
      let d = new Date(rangeStart);
      d <= rangeEnd;
      d.setDate(d.getDate() + 1)
    ) {
      const workDateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const key = `${emp.id}-${workDateStr}`;
      const rec = grouped.get(key);

      if (!rec) {
        result.push({
          employee:
            `${emp.firstName || ""} ${emp.lastName || ""}`.trim() ||
            `Employee ${emp.id}`,
          employeeId: emp.id,
          date: fromZonedTime(d, timezone),
          clockIn: null,
          clockOut: null,
          duration: 0,
          status: "ABSENT",
          device: null,
          absenceReason: "no_record",
        });
        continue;
      }

      const minutes = Number(rec.minutes ?? rec.workMinutes ?? 0);
      const halfDayMinutes = Number.isFinite((emp as any).halfDayMinutes)
        ? Number((emp as any).halfDayMinutes)
        : defaultHalfDayMinutes;

      // Honor explicit absent status from the DB
      const dbStatus = String(rec.status ?? rec.attendanceStatus ?? "")
        .toLowerCase()
        .replace(/_/g, "");
      if (dbStatus === "absent") {
        result.push({
          employee:
            `${emp.firstName || ""} ${emp.lastName || ""}`.trim() ||
            `Employee ${emp.id}`,
          employeeId: emp.id,
          date: fromZonedTime(d, timezone),
          clockIn: null,
          clockOut: null,
          duration: 0,
          status: "ABSENT",
          device: rec.deviceId ?? null,
          absenceReason: "flagged_absent",
        });
        continue;
      }

      let status: "PRESENT" | "HALF_DAY" = "PRESENT";
      if (minutes < halfDayMinutes) {
        status = "HALF_DAY";
      }

      result.push({
        employee:
          `${emp.firstName || ""} ${emp.lastName || ""}`.trim() ||
          `Employee ${emp.id}`,
        employeeId: emp.id,
        date: fromZonedTime(d, timezone),
        clockIn: rec.clockIn ?? rec.clockInUTC ?? null,
        clockOut: rec.clockOut ?? rec.clockOutUTC ?? null,
        duration: minutes,
        status,
        device: rec.deviceId ?? null,
      });
    }
  }

  return result;
}
