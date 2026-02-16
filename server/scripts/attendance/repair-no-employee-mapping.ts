import "dotenv/config";
import { connectDB } from "../../db";
import { storage, RawAttendanceLogModel } from "../../storage";
import {
  getUnmappedDeviceUsersFromRawLogs,
  reprocessNoEmployeeMappingRange,
} from "../../services/unified-punch-ingestion";

function parseArgs(argv: string[]) {
  const args = new Map<string, string>();
  for (const raw of argv.slice(2)) {
    const [k, v] = raw.includes("=") ? raw.split("=", 2) : [raw, "true"];
    const key = k.replace(/^--?/, "").replace(/-/g, "");
    args.set(key, v);
  }

  const startDateRaw = args.get("startdate") || "2026-02-14";
  const endDateRaw = args.get("enddate") || "2026-02-16";
  const startDate = new Date(`${startDateRaw}T00:00:00.000Z`);
  const endDate = new Date(`${endDateRaw}T23:59:59.999Z`);

  return {
    companyId: args.get("companyid") || args.get("c") || undefined,
    startDate,
    endDate,
    dryRun: (args.get("dryrun") || "false") === "true",
    deviceId: args.get("deviceid") || undefined,
  };
}

async function getCompanies(companyId?: string): Promise<string[]> {
  if (companyId) return [companyId];
  const employees = await storage.getEmployees();
  return Array.from(new Set(employees.map((e: any) => String(e.companyId || "")).filter(Boolean)));
}

async function autoLinkByEmployeeId(companyId: string, deviceUserIds: string[]): Promise<{ linked: number; linkedIds: string[] }> {
  const employees = await storage.getEmployees(companyId);
  const activeEmployees = employees.filter((e: any) => e.status === "active");
  const byEmployeeId = new Map(activeEmployees.map((e: any) => [String(e.employeeId).trim(), e]));

  let linked = 0;
  const linkedIds: string[] = [];

  for (const deviceUserId of deviceUserIds) {
    const trimmed = String(deviceUserId || "").trim();
    if (!trimmed) continue;

    const existingMapped = activeEmployees.find((e: any) => String(e.biometricId || "").trim() === trimmed);
    if (existingMapped) continue;

    const candidate = byEmployeeId.get(trimmed);
    if (!candidate) continue;

    await storage.updateEmployee(candidate.id, { biometricId: trimmed });
    linked++;
    linkedIds.push(trimmed);
  }

  return { linked, linkedIds };
}

async function runForCompany(companyId: string, startDate: Date, endDate: Date, dryRun: boolean, deviceId?: string) {
  const beforeUnmapped = await getUnmappedDeviceUsersFromRawLogs(companyId, { startDate, endDate, limit: 1000 });
  const beforeIds = beforeUnmapped.map((u) => u.deviceUserId);

  console.log(`[MAPPING] company=${companyId} range=${startDate.toISOString()}..${endDate.toISOString()}`);
  console.log(`[MAPPING] Unmapped deviceUserIds before=${beforeUnmapped.length}`);
  if (beforeIds.length) {
    console.log(`[MAPPING] IDs: ${beforeIds.join(", ")}`);
  }

  let linked = 0;
  let linkedIds: string[] = [];
  if (!dryRun && beforeIds.length > 0) {
    const autoLink = await autoLinkByEmployeeId(companyId, beforeIds);
    linked = autoLink.linked;
    linkedIds = autoLink.linkedIds;
    console.log(`[MAPPING] Auto-linked by employeeId=${linked}`);
    if (linkedIds.length) {
      console.log(`[MAPPING] Auto-linked IDs: ${linkedIds.join(", ")}`);
    }
  }

  let reprocessResult = { total: 0, successful: 0, failed: 0, duplicates: 0 };
  if (!dryRun) {
    const result = await reprocessNoEmployeeMappingRange(companyId, startDate, endDate, {
      deviceId,
      batchSize: 500,
    });
    reprocessResult = {
      total: result.total,
      successful: result.successful,
      failed: result.failed,
      duplicates: result.duplicates,
    };
    console.log(`[REPROCESS] total=${result.total} successful=${result.successful} failed=${result.failed} duplicates=${result.duplicates}`);
  }

  const afterCount = await RawAttendanceLogModel.countDocuments({
    companyId,
    rejectedReason: "NO_EMPLOYEE_MAPPING",
    punchTimeUTC: { $gte: startDate, $lte: endDate },
    ...(deviceId ? { deviceId } : {}),
  });

  const afterUnmapped = await getUnmappedDeviceUsersFromRawLogs(companyId, { startDate, endDate, limit: 1000 });
  console.log(`[VERIFY] NO_EMPLOYEE_MAPPING (range) = ${afterCount}`);
  console.log(`[VERIFY] Unmapped deviceUserIds after=${afterUnmapped.length}`);

  return {
    companyId,
    beforeUnmapped: beforeUnmapped.length,
    afterUnmapped: afterUnmapped.length,
    linked,
    linkedIds,
    reprocess: reprocessResult,
    noEmployeeMappingCount: afterCount,
  };
}

async function main() {
  const { companyId, startDate, endDate, dryRun, deviceId } = parseArgs(process.argv);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || startDate > endDate) {
    throw new Error("Invalid startDate/endDate. Use --startDate=YYYY-MM-DD --endDate=YYYY-MM-DD");
  }

  await connectDB();

  const companies = await getCompanies(companyId);
  if (companies.length === 0) {
    throw new Error("No companies found. Pass --companyId=<id>");
  }

  const summary: any[] = [];
  for (const cid of companies) {
    const result = await runForCompany(cid, startDate, endDate, dryRun, deviceId);
    summary.push(result);
  }

  console.log("[SUMMARY]", JSON.stringify(summary, null, 2));

  const hasMappingRejections = summary.some((s) => s.noEmployeeMappingCount > 0);
  if (hasMappingRejections && !dryRun) {
    process.exitCode = 2;
  }
}

if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes("repair-no-employee-mapping")) {
  main().catch((error) => {
    console.error("[MAPPING-REPAIR] Fatal:", error?.message || error);
    process.exit(1);
  });
}
