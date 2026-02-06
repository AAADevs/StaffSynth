/**
 * This script rebuilds attendance from raw logs. No auto-repair logic.
 *
 * PURPOSE:
 * - Delete existing attendance records (with explicit confirmation)
 * - Rebuild attendance deterministically from immutable `biometric_logs`
 * - Uses `rebuildAttendanceFromLogs()` which calls the centralized `processPunch()` engine
 *
 * SAFETY:
 * - Supports `--dry-run` (no destructive ops)
 * - Requires `--confirm-rebuild` to perform destructive deletes
 * - Backs up existing attendance documents to NDJSON before deletion
 *
 * RULES:
 * - No heuristic/toggle/guess-based modifications in this script
 * - All decisions are driven by raw logs + shift windows
 */

import "dotenv/config";
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { connectDB } from "../../db";
import { storage } from "../../storage";
import { rebuildAttendanceFromLogs } from "../../services/attendance-punch-processor";
import { shiftWindowService } from "../../services/shift-window-service";
import type { ProcessPunchOptions } from "../../models/attendance-engine";

function parseArgs(argv: string[]) {
  const args = new Map<string, string>();
  for (const raw of argv.slice(2)) {
    const [k, v] = raw.includes("=") ? raw.split("=", 2) : [raw, "true"];
    const key = k.replace(/^--?/, "").replace(/-/g, "");  // Remove hyphens for camelCase matching
    args.set(key, v);
  }
  return {
    companyId: args.get("companyId") || args.get("c") || undefined,
    startDate: args.get("startDate") ? new Date(args.get("startDate") as string) : undefined,
    endDate: args.get("endDate") ? new Date(args.get("endDate") as string) : undefined,
    dryRun: (args.get("dryrun") || "false") === "true",  // dryrun without hyphen
    confirmRebuild: (args.get("confirmrebuild") || "false") === "true",  // confirmrebuild without hyphen
    backupDir: args.get("backupdir") || process.env.ARCHIVE_ROOT || path.join(process.cwd(), "archives"),  // backupdir
  };
}

async function ensureDir(dir: string) {
  await fs.promises.mkdir(dir, { recursive: true });
}

async function backupAttendanceDays(companyId: string, backupDir: string): Promise<{ file: string; count: number }> {
  const AttendanceDayModel = mongoose.model("AttendanceDayNew");
  const cursor = AttendanceDayModel.find({ companyId }).lean().cursor();
  await ensureDir(backupDir);
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(backupDir, `${companyId}_attendance_days_backup_${ts}.ndjson`);
  const ws = fs.createWriteStream(file, { encoding: "utf8" });
  let count = 0;
  for await (const doc of cursor) {
    ws.write(JSON.stringify(doc) + "\n");
    count++;
  }
  await new Promise((res) => ws.end(res));
  return { file, count };
}

export async function rebuildCompanyAttendance(
  companyId: string,
  startDate: Date,
  endDate: Date,
  dryRun: boolean,
  confirmRebuild: boolean,
  backupDir: string
): Promise<{ deleted: number; rebuilt: number; backupFile?: string; errors: string[] }> {
  const result = { deleted: 0, rebuilt: 0, backupFile: undefined as string | undefined, errors: [] as string[] };

  const AttendanceDayModel = mongoose.model("AttendanceDayNew");

  try {
    const totalExisting = await AttendanceDayModel.countDocuments({ companyId });

    if (dryRun) {
      console.log(`[REBUILD][DRY RUN] Company=${companyId} attendance_days existing=${totalExisting}`);
    }

    if (!dryRun) {
      if (!confirmRebuild) {
        throw new Error("Destructive operation refused: missing --confirm-rebuild flag");
      }

      // Backup existing attendance_days first (NDJSON)
      const backupResult = await backupAttendanceDays(companyId, backupDir);
      result.backupFile = backupResult.file;
      console.log(`[REBUILD] Backup completed company=${companyId} file=${backupResult.file} count=${backupResult.count}`);

      // Now delete existing attendance records for this company
      const del = await AttendanceDayModel.deleteMany({ companyId });
      // @ts-ignore - mongoose DeleteResult typing differences
      result.deleted = (del.deletedCount as number) || 0;
      console.log(`[REBUILD] Deleted ${result.deleted} attendance_days for company=${companyId}`);
    }

    // Build getShiftWindowFn closure using storage + shiftWindowService
    const companySettings = await storage.getCompanySettings(companyId);
    const employeeTimezone = companySettings?.timezone || "UTC";

    const getShiftWindowFn = async (empId: number, date: Date): Promise<ProcessPunchOptions | null> => {
      try {
        const employee = await storage.getEmployee(empId, companyId);
        const shift = employee?.shift ?? null;
        const window = await shiftWindowService.getShiftWindow(date, shift as any, companyId, empId);

        // Map shift-window-service window to ProcessPunchOptions.shiftWindow shape
        const shiftWindow = {
          startUTC: window.shiftStart,
          endUTC: window.shiftEnd,
          graceInMinutes: (shift && (shift.clockInLateMargin ?? shift.clockInLateMargin === 0) ? (shift.clockInLateMargin as number) : 0),
          graceOutMinutes: (shift && (shift.clockOutEarlyMargin ?? shift.clockOutEarlyMargin === 0) ? (shift.clockOutEarlyMargin as number) : 0),
        };

        const opts: ProcessPunchOptions = {
          shiftWindow,
          employeeTimezone,
          source: 'biometric',
        };
        return opts;
      } catch (e) {
        return null;
      }
    };

    // Invoke rebuild from logs (rebuildAttendanceFromLogs will call processEmployeePunch/processPunch)
    const rebuildStart = startDate || new Date(0);
    const rebuildEnd = endDate || new Date();

    const rebuildStats = await rebuildAttendanceFromLogs(companyId, undefined, rebuildStart, rebuildEnd, getShiftWindowFn, dryRun);
    result.rebuilt = rebuildStats.punchesProcessed;
    if (rebuildStats.errors && rebuildStats.errors.length) {
      result.errors.push(...rebuildStats.errors);
    }

    return result;
  } catch (e: any) {
    result.errors.push(e?.message || String(e));
    return result;
  }
}

export type RepairSummary = {
  companyId: string;
  timezone: string;
  todayWorkDate: string;
  dryRun: boolean;
  deleted: number;
  rebuilt: number;
  backupFile?: string | null;
  errors: string[];
};

export async function repairCompany(companyId: string, daysBack: number, dryRun: boolean): Promise<RepairSummary> {
  const settings = await storage.getCompanySettings(companyId);
  const timezone = settings?.timezone || "UTC";
  const today = new Date();
  const todayWorkDate = today.toISOString().slice(0, 10);

  // determine range: from (today - daysBack) midnight UTC .. now
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - daysBack);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date();

  const res = await rebuildCompanyAttendance(companyId, start, end, dryRun, false, process.env.ARCHIVE_ROOT || path.join(process.cwd(), "archives"));

  return {
    companyId,
    timezone,
    todayWorkDate,
    dryRun,
    deleted: res.deleted,
    rebuilt: res.rebuilt,
    backupFile: res.backupFile ?? null,
    errors: res.errors,
  };
}

async function main() {
  const { companyId, startDate, endDate, dryRun, confirmRebuild, backupDir } = parseArgs(process.argv);

  await connectDB();

  const companies = companyId
    ? [companyId]
    : (await storage.getEmployees()
        .then((emps: any[]) => Array.from(new Set(emps.map((e: any) => e.companyId).filter(Boolean))).map(String))
        .catch(() => []));

  if (companies.length === 0) {
    console.error("[REBUILD] No companies found. Provide --companyId=...");
    process.exit(1);
  }

  const overallStart = Date.now();
  const totalReport = [] as any[];

  for (const cid of companies) {
    console.log(`[REBUILD] Starting company=${cid} dryRun=${dryRun}`);
    const startedAt = Date.now();
    const res = await rebuildCompanyAttendance(cid, startDate || new Date(0), endDate || new Date(), dryRun, confirmRebuild, backupDir);
    const durationMs = Date.now() - startedAt;
    totalReport.push({ companyId: cid, ...res, durationMs });
    console.log(`[REBUILD] Finished company=${cid} deleted=${res.deleted} rebuilt=${res.rebuilt} errors=${res.errors.length} duration=${durationMs}ms`);
    if (res.backupFile) console.log(`[REBUILD] Backup file: ${res.backupFile}`);
    if (res.errors.length) console.error(`[REBUILD] Errors for ${cid}:`, res.errors);
  }

  const overallDuration = Date.now() - overallStart;
  console.log(`[REBUILD] All companies processed count=${totalReport.length} totalDurationMs=${overallDuration}`);
  process.exit(0);
}

if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes("repair-attendance")) {
  main().catch((e) => {
    console.error("[REBUILD] Fatal:", (e as any)?.message || e);
    process.exit(1);
  });
}
