import { storage } from "../storage";
import { getDailyAttendance } from "./attendance-daily-canonical";

export type DailyAttendanceStatus = "PRESENT" | "HALF_DAY" | "ABSENT";

export async function evaluateTodayAttendance(companyId: string, date: Date) {
  const employees = await storage.listActiveEmployees(companyId);
  if (employees.length === 0) {
    return [];
  }

  const daily = await getDailyAttendance(companyId, date);
  const employeeMap = new Map(employees.map((emp) => [emp.id, emp]));

  return daily.map((row) => ({
    emp: employeeMap.get(row.employeeId),
    status: row.status,
  }));
}
