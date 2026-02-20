import { storage, RawAttendanceLogModel } from "../storage";
import { processEmployeePunch } from "./attendance-punch-processor";

import {
  IAttendanceDay,
  ProcessPunchOptions,
} from "../models/attendance-engine";

import { shiftWindowService } from "./shift-window-service";

import {
  upsertAttendanceDay,
  deleteAttendanceDays,
} from "./attendance-writer";

import {
  resetRawLogsForReplay,
  updateRawLog,
  upsertRawLogAndReturn,
} from "./raw-log-writer";

import { getAttendanceView } from "../repositories/attendance-view";

import { withTransaction } from "../lib/with-transaction";

import {
  acquireEmployeeLock,
  releaseEmployeeLock,
} from "./employee-lock";

/* ======================================================
   TYPES
====================================================== */

export type PunchSource = "push" | "pull";

export interface IngestPunchInput {
  companyId: string;
  deviceId: string;
  deviceUserId: string;
  punchTimeUTC: Date;
  source: PunchSource;
  rawPayload?: any;
}

export interface IngestPunchResult {
  success: boolean;
  rawLogId?: string;
  employeeId?: number;
  action?: "CLOCK_IN" | "CLOCK_OUT" | "IGNORED";
  rejectionReason?: string;
  error?: string;
}

export interface BatchIngestResult {
  total: number;
  successful: number;
  failed: number;
  duplicates: number;
  results: IngestPunchResult[];
}

/* ======================================================
   MAIN INGEST
====================================================== */

export async function ingestPunch(
  input: IngestPunchInput
): Promise<IngestPunchResult> {

  return withTransaction(async (session) => {

    const rawLog = await upsertRawLogAndReturn(
      {
        companyId: input.companyId,
        deviceId: input.deviceId,
        deviceUserId: input.deviceUserId,
        punchTimeUTC: input.punchTimeUTC,
      },
      {
        ...input,
        isProcessed: false,
        isValid: true,
        receivedAt: new Date(),
      },
      session
    );

    const employee =
      await storage.findEmployeeByDeviceIdentifierForCompany(
        input.companyId,
        input.deviceUserId
      );

    if (!employee) {

      await updateRawLog(
        { _id: rawLog._id },
        { isProcessed: true, isValid: false },
        session
      );

      return {
        success: false,
        rawLogId: rawLog._id.toString(),
        rejectionReason: "NO_EMPLOYEE_MAPPING",
      };
    }

    const lockId = await acquireEmployeeLock(
      input.companyId,
      employee.id,
      60000,
      10000
    );

    try {

      const company =
        await storage.getCompanySettings(input.companyId);

      const tz = company?.timezone || "UTC";

      /* Normalize shift */

      let shift: any = null;

      if (employee.shiftId) {

        const s = await storage.getShift(employee.shiftId);

        if (s) {
          shift = {
            id: s.id,
            createdAt: s.createdAt,
            name: s.name,
            description: s.description ?? null,
            startTime: s.startTime,
            endTime: s.endTime,
            daysOfWeek: s.daysOfWeek,
            clockInLateMargin: s.clockInLateMargin ?? null,
            clockOutEarlyMargin: s.clockOutEarlyMargin ?? null,
          };
        }
      }

      /* Resolve shift window */

      const sw = await shiftWindowService.getShiftWindow(
        input.punchTimeUTC,
        shift,
        input.companyId,
        employee.id
      );

      let shiftWindow: ProcessPunchOptions["shiftWindow"];

      if (sw) {

        shiftWindow = {
          startUTC: sw.shiftStartDatetime,
          endUTC: sw.shiftEndDatetime,
          graceInMinutes: shift?.clockInLateMargin ?? 0,
          graceOutMinutes: shift?.clockOutEarlyMargin ?? 0,
        };

      } else {

        const def =
          shiftWindowService.getDefaultShiftWindow(
            input.punchTimeUTC,
            tz
          );

        shiftWindow = {
          startUTC: def.startUTC,
          endUTC: def.endUTC,
          graceInMinutes: def.graceInMinutes ?? 0,
          graceOutMinutes: def.graceOutMinutes ?? 0,
        };
      }

      const currentDay = await getAttendanceView({
        op: "findOne",
        filters: {
          companyId: input.companyId,
          employeeId: employee.id,
          workDate: shiftWindow.startUTC,
        },
      }) as IAttendanceDay | null;

      const { attendance, result } =
        await processEmployeePunch(
          employee.id,
          input.companyId,
          input.punchTimeUTC,
          input.deviceId,
          {
            shiftWindow,
            source: "biometric",
            employeeTimezone: tz,
          },
          currentDay
        );

      await upsertAttendanceDay(attendance, session);

      await updateRawLog(
        { _id: rawLog._id },
        {
          isProcessed: true,
          isValid: true,
          employeeId: employee.id,
        },
        session
      );

      return {
        success: true,
        rawLogId: rawLog._id.toString(),
        employeeId: employee.id,
        action: result.action,
      };

    } finally {

      await releaseEmployeeLock(
        input.companyId,
        employee.id,
        lockId
      ).catch(() => null);

    }
  });
}

/* ======================================================
   BATCH
====================================================== */

export async function ingestPunchBatch(
  punches: IngestPunchInput[]
): Promise<BatchIngestResult> {

  const results: IngestPunchResult[] = [];

  let successful = 0;
  let failed = 0;
  let duplicates = 0;

  for (const punch of punches) {

    const res = await ingestPunch(punch);

    results.push(res);

    if (res.success) successful++;
    else if (res.rejectionReason === "DUPLICATE") duplicates++;
    else failed++;
  }

  return {
    total: punches.length,
    successful,
    failed,
    duplicates,
    results,
  };
}

/* ======================================================
   STATS
====================================================== */

export async function getRawLogStats(companyId: string) {

  const total =
    await RawAttendanceLogModel.countDocuments({ companyId });

  const processed =
    await RawAttendanceLogModel.countDocuments({
      companyId,
      isProcessed: true,
      isValid: true,
    });

  const pending =
    await RawAttendanceLogModel.countDocuments({
      companyId,
      isProcessed: false,
    });

  const rejected =
    await RawAttendanceLogModel.countDocuments({
      companyId,
      isValid: false,
    });

  return {
    total,
    processed,
    pending,
    rejected,
  };
}

/* ======================================================
   REPROCESS
====================================================== */

async function replay(query: any): Promise<BatchIngestResult> {

  const logs = await RawAttendanceLogModel.find(query)
    .sort({ punchTimeUTC: 1 })
    .lean();

  return ingestPunchBatch(
    logs.map((l: any) => ({
      companyId: l.companyId,
      deviceId: l.deviceId,
      deviceUserId: l.deviceUserId,
      punchTimeUTC: l.punchTimeUTC,
      source: l.source,
      rawPayload: l.rawPayload,
    }))
  );
}


export async function reprocessLastNDays(
  companyId: string,
  daysBack = 7,
  options?: { deviceId?: string }
): Promise<BatchIngestResult> {

  const since =
    new Date(Date.now() - daysBack * 86400000);

  const query: any = {
    companyId,
    punchTimeUTC: { $gte: since },
  };

  if (options?.deviceId) query.deviceId = options.deviceId;

  await withTransaction(async (session) => {
    await resetRawLogsForReplay(query, session);
  });

  return replay(query);
}


export async function reprocessRawLogs(
  companyId: string,
  options?: { deviceId?: string }
): Promise<BatchIngestResult> {

  const query: any = { companyId };

  if (options?.deviceId) query.deviceId = options.deviceId;

  await withTransaction(async (session) => {
    await resetRawLogsForReplay(query, session);
  });

  return replay(query);
}


export async function rebuildAttendanceFromRawLogs(
  companyId: string,
  options?: { deviceId?: string }
): Promise<BatchIngestResult> {

  const query: any = { companyId };

  if (options?.deviceId) query.deviceId = options.deviceId;

  await withTransaction(async (session) => {

    await deleteAttendanceDays(query, session);

    await resetRawLogsForReplay(query, session);
  });

  return replay(query);
}

/* ======================================================
   UNMAPPED
====================================================== */

export async function getUnmappedDeviceUsersFromRawLogs(
  companyId: string,
  options?: {
    startDate?: Date;
    endDate?: Date;
    limit?: number;
  }
) {

  const match: any = {
    companyId,
    rejectedReason: "NO_EMPLOYEE_MAPPING",
  };

  if (options?.startDate || options?.endDate) {

    match.punchTimeUTC = {};

    if (options.startDate)
      match.punchTimeUTC.$gte = options.startDate;

    if (options.endDate)
      match.punchTimeUTC.$lte = options.endDate;
  }

  return RawAttendanceLogModel.aggregate([
    { $match: match },
    {
      $group: {
        _id: "$deviceUserId",
        occurrences: { $sum: 1 },
        firstSeen: { $min: "$punchTimeUTC" },
        lastSeen: { $max: "$punchTimeUTC" },
      },
    },
    { $limit: options?.limit ?? 100 },
  ]);
}


export async function reprocessNoEmployeeMappingRange(
  companyId: string,
  start: Date,
  end: Date,
  options?: { deviceId?: string }
): Promise<BatchIngestResult> {

  const query: any = {
    companyId,
    punchTimeUTC: { $gte: start, $lte: end },
  };

  if (options?.deviceId) query.deviceId = options.deviceId;

  await withTransaction(async (session) => {

    await deleteAttendanceDays(
      {
        companyId,
        workDate: { $gte: start, $lte: end },
      },
      session
    );

    await resetRawLogsForReplay(query, session);
  });

  return replay(query);
}
