import "dotenv/config";
import mongoose from 'mongoose';
import { connectDB } from '../../db';
import { storage } from '../../storage';

const BiometricLogModel = mongoose.model('BiometricLog');
const AttendanceSessionModel = mongoose.model('AttendanceSession');
const AttendanceDayNewModel = mongoose.model('AttendanceDayNew');

async function inspectCollections() {
  await connectDB();
  const companies = await storage
    .getEmployees()
    .then((emps: any[]) => Array.from(new Set(emps.map((e: any) => e.companyId).filter(Boolean))).map(String))
    .catch(() => []);

  const logCount = await BiometricLogModel.countDocuments();
  const sessions = await AttendanceSessionModel.find({ status: 'OPEN' });
  const days = await AttendanceDayNewModel.find();

  console.log("\n[INSPECT] biometric_logs count:", logCount);
  console.log("[INSPECT] attendance_sessions (OPEN):", sessions.length);
  console.log("[INSPECT] attendance_days:", days.length);

  if (sessions.length > 0) {
    const sessionSummaries = sessions.map(session => ({
      employeeId: session.employeeId,
      workDate: session.workDate,
      clockInUTC: session.clockInUTC,
      deviceId: session.deviceId
    }));
    console.log("\n[INSPECT] Sample open sessions:", sessionSummaries.slice(0, 3));
  }

  if (days.length > 0) {
    const daySummaries = days.map(day => ({
      employeeId: day.employeeId,
      workDate: day.workDate,
      clockInUTC: day.clockInUTC,
      clockOutUTC: day.clockOutUTC,
      status: day.status
    }));
    console.log("\n[INSPECT] Sample attendance days:", daySummaries.slice(0, 3));
  }

  console.log("\n[INSPECT] Distinct companyIds (from employees):", companies.length);
}

inspectCollections()
  .catch((e) => {
    console.error("[INSPECT] Fatal:", (e as any)?.message || e);
  })
  .finally(() => process.exit(0));
