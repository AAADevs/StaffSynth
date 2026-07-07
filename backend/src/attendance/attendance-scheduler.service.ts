import { prisma } from "../services/prisma.service";
import { zkService } from "../services/zk.service";
import { runNightlyReconciliation } from "./attendance-reconciliation.service";
import { punchRejectionService } from "./punch-rejection.service";
import { ingestPunch } from "./punch-ingestion.service";
import { attendanceAdminService } from "./attendance-admin.service";
import { subHours } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import logger from "../common/logger";
import type { AttendanceService } from "../../modules/attendance/attendance.service";

let attendanceService: AttendanceService | undefined;

function getAttendanceService(): AttendanceService {
  if (attendanceService) {
    return attendanceService;
  }

  // Lazy require breaks circular import: attendance.service → src/attendance/*
  const { AttendanceService: Svc } = require("../../modules/attendance/attendance.service");
  const service = new Svc() as AttendanceService;
  attendanceService = service;
  return service;
}

const deviceLastSync = new Map<string, number>();

export function startAttendanceSchedulers() {
  // Realtime device sync — every 30s
  setInterval(() => {
    syncDevicesByMode("realtime", 30_000).catch((e) =>
      logger.error("Realtime sync failed", e),
    );
  }, 30_000);

  // Scheduled device sync — check every 60s, respect per-device syncInterval
  setInterval(() => {
    syncDevicesByMode("scheduled").catch((e) =>
      logger.error("Scheduled sync failed", e),
    );
  }, 60_000);

  // Auto-absent generation — every 30 min per tenant
  setInterval(() => {
    runAutoAbsentForAllTenants().catch((e) =>
      logger.error("Auto-absent job failed", e),
    );
  }, 30 * 60_000);

  // Nightly reconciliation — 2 AM company-local per tenant
  setInterval(() => {
    runReconciliationAtCompanyHour(2, 0).catch((e) =>
      logger.error("Nightly reconciliation failed", e),
    );
  }, 60_000);

  // Daily finalization — every minute, trigger at 23:59 local per tenant
  setInterval(() => {
    runDailyFinalization().catch((e) =>
      logger.error("Daily finalization failed", e),
    );
  }, 60_000);

  // Wrong-absent re-evaluation — hourly
  setInterval(() => {
    runWrongAbsentReevaluation().catch((e) =>
      logger.error("Wrong-absent re-evaluation failed", e),
    );
  }, 60 * 60_000);

  // Punch rejection alerts — every 5 min
  setInterval(() => {
    runAlertChecksForAllTenants().catch((e) =>
      logger.error("Alert checks failed", e),
    );
  }, 5 * 60_000);

  // Missing clock-out check — every 30 min
  setInterval(() => {
    runMissingClockOutCheck().catch((e) =>
      logger.error("Missing clock-out check failed", e),
    );
  }, 30 * 60_000);

  // Self-heal reprocess — 3 AM company-local per tenant
  setInterval(() => {
    runSelfHealAtCompanyHour(3, 0).catch((e) =>
      logger.error("Self-heal reprocess failed", e),
    );
  }, 60_000);

  logger.info("Attendance schedulers started");
}

async function syncDevicesByMode(mode: string, minIntervalMs?: number) {
  const devices = await prisma.device.findMany({
    where: { isActive: true, syncMode: mode },
  });

  const now = Date.now();
  for (const device of devices) {
    const intervalMs = minIntervalMs ?? (device.syncInterval ?? 300) * 1000;
    const last = deviceLastSync.get(device.id) ?? 0;
    if (now - last < intervalMs) continue;

    deviceLastSync.set(device.id, now);
    try {
      await zkService.fetchAttendance(device.id);
    } catch (err) {
      await prisma.device.update({
        where: { id: device.id },
        data: { lastSyncError: String((err as Error)?.message ?? err) },
      });
    }
  }
}

async function runAutoAbsentForAllTenants() {
  const {
    is24hAbsentRuleEnabled,
    evaluateAbsenceForTenant,
  } = await import("./attendance-absence-engine.service");

  if (is24hAbsentRuleEnabled()) {
    const tenants = await prisma.tenant.findMany({ select: { id: true } });
    const now = new Date();
    for (const t of tenants) {
      await evaluateAbsenceForTenant(t.id, now);
    }
    return;
  }

  const tenants = await prisma.tenant.findMany({ select: { id: true } });
  for (const t of tenants) {
    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId: t.id },
    });
    await getAttendanceService().generateAbsents(t.id, settings ?? undefined);
  }
}

async function getCompanyLocalHourMinute(timezone: string): Promise<{
  hour: number;
  minute: number;
}> {
  const now = new Date();
  const hour = parseInt(
    formatInTimeZone(now, timezone, "H"),
    10,
  );
  const minute = parseInt(
    formatInTimeZone(now, timezone, "m"),
    10,
  );
  return { hour, minute };
}

async function runReconciliationAtCompanyHour(hour: number, minute: number) {
  const tenants = await prisma.tenantSetting.findMany();
  for (const s of tenants) {
    const tz = s.timezone || "Asia/Karachi";
    const local = await getCompanyLocalHourMinute(tz);
    if (local.hour === hour && local.minute === minute) {
      await runNightlyReconciliation(s.tenantId, 7);
    }
  }
}

async function runSelfHealAtCompanyHour(hour: number, minute: number) {
  for (const s of await prisma.tenantSetting.findMany()) {
    const tz = s.timezone || "Asia/Karachi";
    const local = await getCompanyLocalHourMinute(tz);
    if (local.hour === hour && local.minute === minute) {
      await attendanceAdminService.reprocessLastNDays(s.tenantId, 3);
    }
  }
}

async function runReconciliationForAllTenants() {
  const tenants = await prisma.tenant.findMany({ select: { id: true } });
  for (const t of tenants) {
    await runNightlyReconciliation(t.id, 7);
  }
}

async function runWrongAbsentReevaluation() {
  const since = subHours(new Date(), 48);
  const absentRows = await prisma.attendance.findMany({
    where: {
      status: "ABSENT",
      employee: { deletedAt: null },
      updatedAt: { gte: since },
      isManualEdit: false,
    },
    take: 200,
  });

  for (const row of absentRows) {
    const punch = await prisma.rawPunch.findFirst({
      where: {
        tenantId: row.tenantId,
        employeeId: row.employeeId,
        isValid: true,
        timestamp: { gte: since },
      },
      orderBy: { timestamp: "desc" },
    });
    if (!punch) continue;

    await prisma.attendance.delete({ where: { id: row.id } });
    await prisma.rawPunch.update({
      where: { id: punch.id },
      data: { isProcessed: false },
    });

    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId: row.tenantId },
    });
    await ingestPunch(
      {
        tenantId: row.tenantId,
        deviceUserId: punch.deviceUserId,
        punchTimeUTC: punch.timestamp,
        deviceId: punch.deviceId ?? undefined,
        deviceName: punch.deviceName ?? undefined,
      },
      settings ?? undefined,
    );
  }
}

async function runAlertChecksForAllTenants() {
  const tenants = await prisma.tenant.findMany({ select: { id: true } });
  for (const t of tenants) {
    await punchRejectionService.runAlertChecks(t.id);
  }
}

async function runMissingClockOutCheck() {
  const tenants = await prisma.tenantSetting.findMany();
  for (const s of tenants) {
    await attendanceAdminService.autoCloseSessions(s.tenantId);
  }
}

async function runSelfHealReprocess() {
  const tenants = await prisma.tenant.findMany({ select: { id: true } });
  for (const t of tenants) {
    await attendanceAdminService.reprocessLastNDays(t.id, 3);
  }
}

async function runDailyFinalization() {
  const tenants = await prisma.tenantSetting.findMany();
  for (const s of tenants) {
    const tz = s.timezone || "Asia/Karachi";
    const localHour = parseInt(
      new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hour: "numeric",
        hour12: false,
      }).format(new Date()),
      10,
    );
    const localMinute = parseInt(
      new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        minute: "numeric",
      }).format(new Date()),
      10,
    );
    if (localHour === 23 && localMinute === 59) {
      await getAttendanceService().generateAbsents(s.tenantId, s);
    }
  }
}
