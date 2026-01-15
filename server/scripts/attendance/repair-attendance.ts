import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../../db";
import { storage } from "../../storage";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { leaveService } from "../../services/leave-service";
import { policyResolverService } from "../../services/policy-resolver-service";

type RepairSummary = {
  companyId: string;
  timezone: string;
  todayWorkDate: string;
  dryRun: boolean;
  idsBackfilled: {
    attendanceDays: number;
    attendanceSessions: number;
  };
  normalized: {
    biometricLogsWorkDate: number;
    attendanceSessionsWorkDate: number;
  };
  orphanSessionsClosed: number;
  manualOverridesPreserved: number;
  autoAbsentsCreated: number;
};

function parseArgs(argv: string[]) {
  const args = new Map<string, string>();
  for (const raw of argv.slice(2)) {
    const [k, v] = raw.includes("=") ? raw.split("=", 2) : [raw, "true"];
    args.set(k.replace(/^--?/, ""), v);
  }
  return {
    companyId: args.get("companyId") || args.get("c") || undefined,
    daysBack: Math.max(0, parseInt(args.get("daysBack") || "7", 10) || 7),
    dryRun: (args.get("dryRun") || "false") === "true",
  };
}

function deriveWorkDateStr(dateUTC: Date, timezone: string): string {
  const zoned = toZonedTime(dateUTC, timezone);
  return `${zoned.getFullYear()}-${String(zoned.getMonth() + 1).padStart(2, "0")}-${String(zoned.getDate()).padStart(2, "0")}`;
}

function workDateStartUTC(workDateStr: string, timezone: string): Date {
  // Interpret YYYY-MM-DD as local midnight in company timezone, then convert to UTC
  return fromZonedTime(new Date(`${workDateStr}T00:00:00.000`), timezone);
}

function absenceCutoffUTC(workDateStr: string, timezone: string): Date {
  // 18-hour rule: start-of-day + 18h (6pm local)
  const start = workDateStartUTC(workDateStr, timezone);
  return new Date(start.getTime() + 18 * 60 * 60 * 1000);
}

function determineDayStatusUpper(workMinutes: number): "PRESENT" | "HALF_DAY" | "URGENCY" {
  if (workMinutes >= 8 * 60) return "PRESENT";
  if (workMinutes >= 4.5 * 60 && workMinutes < 6 * 60) return "HALF_DAY";
  if (workMinutes >= 6 * 60) return "PRESENT";
  return "URGENCY";
}

async function getNextNumericId(model: any): Promise<number> {
  const max = await model.findOne({ id: { $exists: true, $ne: null } }).sort({ id: -1 }).lean();
  return (max && typeof max.id === "number") ? (max.id + 1) : 1;
}

async function backfillNumericIds(model: any, label: string, dryRun: boolean): Promise<number> {
  const missing = await model.find({ $or: [{ id: { $exists: false } }, { id: null }] }).sort({ createdAt: 1 }).lean();
  if (missing.length === 0) return 0;

  let nextId = await getNextNumericId(model);
  let updated = 0;

  for (const doc of missing) {
    if (dryRun) {
      updated++;
      nextId++;
      continue;
    }
    try {
      await model.updateOne({ _id: doc._id }, { $set: { id: nextId } });
      updated++;
      nextId++;
    } catch (e: any) {
      if (e?.code === 11000) {
        nextId = await getNextNumericId(model);
        continue;
      }
      console.warn(`[REPAIR] Failed to backfill id for ${label} _id=${String(doc._id)}:`, e?.message || e);
    }
  }

  return updated;
}

async function normalizeWorkDatesForCompany(
  companyId: string,
  timezone: string,
  dryRun: boolean
): Promise<{ biometricLogsWorkDate: number; attendanceSessionsWorkDate: number }> {
  const BiometricLogModel = mongoose.model("BiometricLog");
  const AttendanceSessionModel = mongoose.model("AttendanceSession");

  let logsUpdated = 0;
  let sessionsUpdated = 0;

  // Biometric logs: ensure workDate matches punchTimeUTC in company tz
  const logs = await BiometricLogModel.find({ companyId }).select({ _id: 1, punchTimeUTC: 1, workDate: 1 }).lean();
  for (const log of logs) {
    const expected = deriveWorkDateStr(new Date(log.punchTimeUTC), timezone);
    if (log.workDate !== expected) {
      logsUpdated++;
      if (!dryRun) {
        await BiometricLogModel.updateOne({ _id: log._id }, { $set: { workDate: expected } }).catch(() => {});
      }
    }
  }

  // Attendance sessions: ensure workDate matches clockInUTC in company tz
  const sessions = await AttendanceSessionModel.find({ companyId, status: "OPEN" }).select({ _id: 1, clockInUTC: 1, workDate: 1 }).lean();
  for (const s of sessions) {
    const expected = deriveWorkDateStr(new Date(s.clockInUTC), timezone);
    if (s.workDate !== expected) {
      sessionsUpdated++;
      if (!dryRun) {
        await AttendanceSessionModel.updateOne({ _id: s._id }, { $set: { workDate: expected } }).catch(() => {});
      }
    }
  }

  return { biometricLogsWorkDate: logsUpdated, attendanceSessionsWorkDate: sessionsUpdated };
}

async function closeOrphanSessionsForCompany(
  companyId: string,
  timezone: string,
  todayWorkDate: string,
  dryRun: boolean
): Promise<{ closed: number; preserved: number }> {
  const BiometricLogModel = mongoose.model("BiometricLog");
  const AttendanceSessionModel = mongoose.model("AttendanceSession");
  const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");

  const staleSessions = await AttendanceSessionModel.find({
    companyId,
    status: "OPEN",
    workDate: { $lt: todayWorkDate },
  }).lean();

  let closed = 0;
  let preserved = 0;

  for (const session of staleSessions) {
    const existingDay = await AttendanceDayNewModel.findOne({
      companyId,
      employeeId: session.employeeId,
      workDate: session.workDate,
    }).lean() as any;

    // Respect admin edits (never overwrite)
    if (existingDay && (existingDay.isOverridden === true || existingDay.source === "MANUAL")) {
      preserved++;
      if (!dryRun) {
        await AttendanceSessionModel.deleteOne({ _id: session._id }).catch(() => {});
      }
      continue;
    }

    const lastLog = session.biometricId
      ? (await BiometricLogModel.findOne({
          companyId,
          biometricId: session.biometricId,
          workDate: session.workDate,
        })
          .sort({ punchTimeUTC: -1 })
          .lean()) as any
      : null;

    const fallbackEndUTC = fromZonedTime(new Date(`${session.workDate}T23:59:59.999`), timezone);
    const clockOutUTC = lastLog?.punchTimeUTC ? new Date(lastLog.punchTimeUTC) : fallbackEndUTC;
    const clockInUTC = new Date(session.clockInUTC);
    const workMinutes = Math.max(0, Math.floor((clockOutUTC.getTime() - clockInUTC.getTime()) / (1000 * 60)));
    const status = determineDayStatusUpper(workMinutes);

    if (!dryRun) {
      // Ensure numeric id for day record
      const nextId = await getNextNumericId(AttendanceDayNewModel);
      await AttendanceDayNewModel.findOneAndUpdate(
        { companyId, employeeId: session.employeeId, workDate: session.workDate },
        {
          $set: {
            ...(existingDay?.id ? {} : { id: nextId }),
            companyId,
            employeeId: session.employeeId,
            workDate: session.workDate,
            clockInUTC,
            clockOutUTC,
            workMinutes,
            source: session.source || "BIOMETRIC",
            deviceId: session.deviceId || null,
            status,
            isOverridden: false,
          },
        },
        { upsert: true, new: true }
      ).catch(() => {});

      await AttendanceSessionModel.deleteOne({ _id: session._id }).catch(() => {});
    }

    closed++;
    console.log(`[ATTENDANCE STATUS] Employee ${session.employeeId} status=${status} workDate=${session.workDate} (auto_close_orphan_session)`);
  }

  return { closed, preserved };
}

async function autoMarkAbsentsForCompany(
  companyId: string,
  timezone: string,
  todayWorkDate: string,
  daysBack: number,
  dryRun: boolean
): Promise<number> {
  const AttendanceSessionModel = mongoose.model("AttendanceSession");
  const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");

  const employees = await storage.getEmployees(companyId);
  const activeEmployees = employees.filter((e: any) => e.status === "active");

  let created = 0;
  const nowUTC = new Date();

  // Iterate from (today - daysBack) .. today (inclusive)
  const start = new Date(`${todayWorkDate}T00:00:00.000Z`);
  start.setUTCDate(start.getUTCDate() - daysBack);

  for (let i = 0; i <= daysBack; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    const workDateStr = deriveWorkDateStr(d, timezone);

    // Only apply rule after cutoff time for that workDate
    if (nowUTC < absenceCutoffUTC(workDateStr, timezone)) {
      continue;
    }

    for (const emp of activeEmployees) {
      const employeeId = emp.id;

      const hasSession = await AttendanceSessionModel.exists({
        companyId,
        employeeId,
        status: "OPEN",
        workDate: workDateStr,
      });
      if (hasSession) continue;

      const existingDay = await AttendanceDayNewModel.findOne({
        companyId,
        employeeId,
        workDate: workDateStr,
      }).lean() as any;
      if (existingDay) continue;

      // Respect policy / holidays / leave
      const dateLocalMidnightUTC = workDateStartUTC(workDateStr, timezone);

      let isWorkingDay = false;
      try {
        isWorkingDay = await policyResolverService.isWorkingDay(companyId, dateLocalMidnightUTC);
      } catch {
        isWorkingDay = false;
      }
      if (!isWorkingDay) continue;

      let isHoliday = false;
      try {
        isHoliday = await storage.isCompanyHoliday(companyId, dateLocalMidnightUTC);
      } catch {
        isHoliday = false;
      }
      if (isHoliday) continue;

      let isOnLeave = false;
      try {
        isOnLeave = await leaveService.isEmployeeOnLeave(employeeId, dateLocalMidnightUTC, companyId);
      } catch {
        isOnLeave = false;
      }
      if (isOnLeave) continue;

      created++;
      if (!dryRun) {
        const nextId = await getNextNumericId(AttendanceDayNewModel);
        await AttendanceDayNewModel.create({
          id: nextId,
          companyId,
          employeeId,
          workDate: workDateStr,
          clockInUTC: null,
          clockOutUTC: null,
          workMinutes: 0,
          source: "SYSTEM",
          deviceId: null,
          status: "ABSENT",
          isOverridden: false,
          overrideMetadata: {
            autoAbsentRule: "18h",
            computedAt: new Date().toISOString(),
          },
        }).catch(() => {});
      }

      console.log(`[ATTENDANCE STATUS] Employee ${employeeId} status=ABSENT workDate=${workDateStr} (auto_absent_18h)`);
    }
  }

  return created;
}

export async function repairCompany(companyId: string, daysBack: number, dryRun: boolean): Promise<RepairSummary> {
  const settings = await storage.getCompanySettings(companyId);
  const timezone = settings?.timezone || "UTC";
  const todayWorkDate = deriveWorkDateStr(new Date(), timezone);

  const AttendanceSessionModel = mongoose.model("AttendanceSession");
  const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");

  const idsBackfilledDays = await backfillNumericIds(AttendanceDayNewModel, "attendance_days", dryRun);
  const idsBackfilledSessions = await backfillNumericIds(AttendanceSessionModel, "attendance_sessions", dryRun);

  const normalized = await normalizeWorkDatesForCompany(companyId, timezone, dryRun);
  const orphan = await closeOrphanSessionsForCompany(companyId, timezone, todayWorkDate, dryRun);
  const autoAbsentsCreated = await autoMarkAbsentsForCompany(companyId, timezone, todayWorkDate, daysBack, dryRun);

  return {
    companyId,
    timezone,
    todayWorkDate,
    dryRun,
    idsBackfilled: {
      attendanceDays: idsBackfilledDays,
      attendanceSessions: idsBackfilledSessions,
    },
    normalized,
    orphanSessionsClosed: orphan.closed,
    manualOverridesPreserved: orphan.preserved,
    autoAbsentsCreated,
  };
}

async function main() {
  const { companyId, daysBack, dryRun } = parseArgs(process.argv);

  await connectDB();

  const companies = companyId
    ? [companyId]
    : (await storage.getEmployees()
        .then((emps: any[]) => Array.from(new Set(emps.map((e: any) => e.companyId).filter(Boolean))).map(String))
        .catch(() => []));

  if (companies.length === 0) {
    console.error("[REPAIR] No companies found. Provide --companyId=...");
    process.exit(1);
  }

  const summaries: RepairSummary[] = [];
  for (const cid of companies) {
    try {
      const summary = await repairCompany(cid, daysBack, dryRun);
      summaries.push(summary);
      console.log(`[REPAIR] Done company=${cid} tz=${summary.timezone} today=${summary.todayWorkDate} dryRun=${dryRun}`);
      console.log(`[REPAIR] - idsBackfilled days=${summary.idsBackfilled.attendanceDays} sessions=${summary.idsBackfilled.attendanceSessions}`);
      console.log(`[REPAIR] - normalized logs=${summary.normalized.biometricLogsWorkDate} sessions=${summary.normalized.attendanceSessionsWorkDate}`);
      console.log(`[REPAIR] - orphanSessionsClosed=${summary.orphanSessionsClosed} manualOverridesPreserved=${summary.manualOverridesPreserved}`);
      console.log(`[REPAIR] - autoAbsentsCreated=${summary.autoAbsentsCreated}`);
    } catch (e: any) {
      console.error(`[REPAIR] Failed company=${cid}:`, e?.message || e);
    }
  }

  // Keep process exit explicit for scripts
  process.exit(0);
}

if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes("repair-attendance")) {
  main().catch((e) => {
    console.error("[REPAIR] Fatal:", (e as any)?.message || e);
    process.exit(1);
  });
}

