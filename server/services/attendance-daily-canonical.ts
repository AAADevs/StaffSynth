import { storage } from "../storage";

export type CanonicalDailyAttendance = {
  employeeId: number;
  status: "PRESENT" | "HALF_DAY" | "ABSENT";
  clockIn: Date | null;
  clockOut: Date | null;
  minutes: number;
};

type DailyAttendanceRecord = {
  employeeId: number;
  minutes?: number | null;
  workMinutes?: number | null;
  clockIn?: Date | null;
  clockInUTC?: Date | null;
  clockOut?: Date | null;
  clockOutUTC?: Date | null;
};

export async function getDailyAttendance(
  companyId: string,
  date: Date
): Promise<CanonicalDailyAttendance[]> {
  const employees = await storage.listActiveEmployees(companyId);
  if (employees.length === 0) return [];

  const records = (await storage.getDailyAttendance(companyId, date)) as DailyAttendanceRecord[];
  const map = new Map(records.map((r) => [r.employeeId, r]));

  const settings = await storage.getCompanySettings(companyId);
  const minHoursForHalfDay = settings?.minHoursForHalfDay ?? 4;
  const defaultHalfDayMinutes = Math.round(minHoursForHalfDay * 60);

  return employees.map((emp) => {
    const rec = map.get(emp.id);

    if (!rec) {
      return {
        employeeId: emp.id,
        status: "ABSENT",
        clockIn: null,
        clockOut: null,
        minutes: 0,
      };
    }

    const minutes = Number(rec.minutes ?? rec.workMinutes ?? 0);
    const halfDayMinutes = Number.isFinite((emp as any).halfDayMinutes)
      ? Number((emp as any).halfDayMinutes)
      : defaultHalfDayMinutes;

    let status: "PRESENT" | "HALF_DAY" = "PRESENT";
    if (minutes < halfDayMinutes) {
      status = "HALF_DAY";
    }

    return {
      employeeId: emp.id,
      status,
      clockIn: rec.clockIn ?? rec.clockInUTC ?? null,
      clockOut: rec.clockOut ?? rec.clockOutUTC ?? null,
      minutes,
    };
  });
}
