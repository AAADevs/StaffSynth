import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../../db";
import { storage } from "../../storage";
import { getDateKey } from "../../utils/date-key";
import { toZonedTime } from "date-fns-tz";
import { AttendanceDayModel } from "../../models/attendance-engine";

async function main() {
  await connectDB();

  const EmployeeModel = mongoose.model("Employee");
  const company = await EmployeeModel.findOne({ companyId: { $ne: null } })
    .select({ companyId: 1 })
    .lean<any>();

  if (!company?.companyId) {
    console.log("NO_COMPANY");
    return;
  }

  const companyId = String(company.companyId);
  const settings = await storage.getCompanySettings(companyId);
  const timezone = settings?.timezone || "UTC";
  const zoned = toZonedTime(new Date(), timezone);
  const todayDateKey = getDateKey(zoned);

  const activeEmployees = await storage.listActiveEmployees(companyId);
  const dayRecords = await storage.getDailyAttendance(companyId, new Date());
  const AttendanceRecordModel = mongoose.model("AttendanceRecord");
  const dayStart = new Date(Date.UTC(
    zoned.getFullYear(),
    zoned.getMonth(),
    zoned.getDate(),
    0, 0, 0, 0
  ));
  const dayEnd = new Date(Date.UTC(
    zoned.getFullYear(),
    zoned.getMonth(),
    zoned.getDate(),
    23, 59, 59, 999
  ));
  const attendanceRecordsToday = await AttendanceRecordModel.find({
    companyId,
    workDate: { $gte: dayStart, $lte: dayEnd },
  }).select({ employeeId: 1, clockIn: 1, clockOut: 1, attendanceStatus: 1, workDate: 1 }).lean<any[]>();
  const recordsWithClockIn = attendanceRecordsToday.filter((r) => !!r.clockIn).length;
  const uniqueRecordEmployees = new Set(attendanceRecordsToday.map((r) => Number(r.employeeId)).filter((id) => Number.isFinite(id))).size;
  const sampleRecords = (dayRecords as any[]).slice(0, 5).map((r: any) => ({
    employeeId: r.employeeId,
    status: r.status,
    state: r.state,
    clockIn: r.clockIn,
    clockOut: r.clockOut,
    workMinutes: r.workMinutes,
  }));
  const statusDistribution = (dayRecords as any[]).reduce<Record<string, number>>((acc, rec: any) => {
    const key = String(rec?.status || "<empty>").toLowerCase();
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const recentDateDistribution = await AttendanceDayModel.aggregate([
    { $match: { companyId } },
    {
      $group: {
        _id: "$workDate",
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: -1 } },
    { $limit: 5 },
  ]);

  const statusByEmployee = new Map<number, string>();
  for (const rec of dayRecords as any[]) {
    if (typeof rec?.employeeId !== "number") continue;
    if (statusByEmployee.has(rec.employeeId)) continue;
    statusByEmployee.set(rec.employeeId, String(rec?.status || "").toLowerCase());
  }

  const presentStatuses = new Set(["present", "halfday", "half_day", "urgency"]);
  const leaveStatuses = new Set(["paid_leave", "leave"]);

  let present = 0;
  let onLeave = 0;

  for (const emp of activeEmployees) {
    const status = statusByEmployee.get(emp.id) || "";
    if (presentStatuses.has(status)) {
      present++;
      continue;
    }
    if (leaveStatuses.has(status)) {
      onLeave++;
      continue;
    }

    const leave = await storage.isEmployeeOnLeave(emp.id, companyId, new Date());
    if (leave) onLeave++;
  }

  const absent = Math.max(0, activeEmployees.length - present - onLeave);

  console.log(
    JSON.stringify(
      {
        companyId,
        timezone,
        todayDateKey,
        attendanceDayCountForDate: (dayRecords as any[]).length,
        attendanceRecordCountForDate: attendanceRecordsToday.length,
        attendanceRecordEmployeesForDate: uniqueRecordEmployees,
        attendanceRecordClockInsForDate: recordsWithClockIn,
        activeEmployees: activeEmployees.length,
        present,
        onLeave,
        absent,
        statusDistribution,
        sampleRecords,
        recentDateDistribution: recentDateDistribution.map((row: any) => ({
          workDate: row._id instanceof Date ? row._id.toISOString() : String(row._id),
          count: row.count,
        })),
      },
      null,
      2
    )
  );
}

main()
  .catch((error) => {
    console.error("[VERIFY_SUMMARY]", error?.message || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await mongoose.disconnect();
    } catch {}
  });
