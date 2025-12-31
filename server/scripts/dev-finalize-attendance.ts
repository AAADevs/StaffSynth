/**
 * DEV-ONLY SCRIPT
 * One-time attendance finalization to rebuild attendanceDays
 * SAFE: does not mutate biometric records
 */

import "dotenv/config";
import mongoose from "mongoose";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";

dayjs.extend(utc);
dayjs.extend(timezone);

if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI missing. .env not loaded.");
  }
  
  const MONGO_URI = process.env.MONGO_URI;

async function run() {
  console.log("🛠 DEV FINALIZATION STARTED");

  await mongoose.connect(MONGO_URI);
  console.log("✅ MongoDB connected");

  // ✅ Correct model access
  const AttendanceRecord = mongoose.model("AttendanceRecord");
  const AttendanceDay = mongoose.model("AttendanceDay");
  const Company = mongoose.model("Company");

  const companies = await Company.find({}).lean();
  console.log(`🏢 Found ${companies.length} companies`);

  for (const company of companies) {
    const companyId = company._id;
    const tz = company.timezone || "UTC";

    console.log(`🔄 Processing company ${companyId} (${tz})`);

    const records = await AttendanceRecord.find({ companyId })
      .sort({ clockIn: 1 })
      .lean();

    const grouped = new Map<string, any[]>();

    for (const r of records) {
      if (!r.clockIn) continue;

      const workDate = dayjs(r.clockIn).tz(tz).startOf("day").toISOString();
      const key = `${r.employeeId}_${workDate}`;

      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(r);
    }

    for (const [key, rows] of grouped.entries()) {
      const [employeeId, workDate] = key.split("_");

      const clockIn = rows[0].clockIn;
      const clockOut = rows
        .map(r => r.clockOut)
        .filter(Boolean)
        .sort()
        .slice(-1)[0];

      const totalMinutes = rows.reduce((sum, r) => {
        if (!r.clockIn || !r.clockOut) return sum;
        return (
          sum +
          dayjs(r.clockOut).diff(dayjs(r.clockIn), "minute")
        );
      }, 0);

      await AttendanceDay.updateOne(
        {
          companyId,
          employeeId: Number(employeeId),
          workDate: new Date(workDate),
        },
        {
          $set: {
            companyId,
            employeeId: Number(employeeId),
            workDate: new Date(workDate),
            clockIn,
            clockOut,
            totalWorkMinutes: totalMinutes,
            source: "rebuild",
            rebuiltAt: new Date(),
          },
        },
        { upsert: true }
      );
    }
  }

  console.log("✅ DEV FINALIZATION COMPLETE");
  process.exit(0);
}

run().catch(err => {
  console.error("❌ FINALIZATION FAILED", err);
  process.exit(1);
});
