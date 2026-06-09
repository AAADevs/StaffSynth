import { AttendanceDayModel } from '../models/attendance-engine';
import { IAttendanceDay } from '../models/attendance-engine';
import type { ClientSession } from 'mongoose';

/* ============================================================
   INTERNAL SAFE UPSERT
============================================================ */

const DEDUP_WINDOW_MS = 14 * 60 * 60 * 1000; // ±14 hours covers all timezone offsets

async function safeUpsert(
  filter: {
    companyId: string;
    employeeId: number;
    workDate: Date;
  },
  updateData: Partial<IAttendanceDay>,
  session: ClientSession,
  options?: { bypassLock?: boolean },
) {
  if (!session) {
    throw new Error(
      '[ATTENDANCE WRITER] Active transaction session required'
    );
  }

  // Prevent overwriting locked records
  const existing = await AttendanceDayModel.findOne(filter)
    .session(session)
    .lean();

  if (existing?.isLocked && !options?.bypassLock) {
    return {
      acknowledged: true,
      locked: true,
      message: 'Attendance day is locked. Skipped update.',
    };
  }

  // Auto-dedup: remove placeholder/absent records for the same calendar day that have a
  // different UTC workDate. Only safe to delete records with NO clockIn — records with actual
  // punch data must never be auto-removed (they're authoritative). Two-workDate duplicates
  // that both have clockIn should be resolved via the manual /api/admin/attendance/dedup endpoint.
  const windowStart = new Date(filter.workDate.getTime() - DEDUP_WINDOW_MS);
  const windowEnd   = new Date(filter.workDate.getTime() + DEDUP_WINDOW_MS);

  await AttendanceDayModel.deleteMany(
    {
      companyId:  filter.companyId,
      employeeId: filter.employeeId,
      workDate: {
        $gte: windowStart,
        $lte: windowEnd,
        $ne:  filter.workDate,
      },
      clockIn:  null,        // ← only remove punch-less placeholder records
      isLocked: { $ne: true },
    },
    { session }
  );

  return AttendanceDayModel.updateOne(
    filter,
    {
      $set: {
        ...updateData,
        updatedAt: new Date(),
      },
      $setOnInsert: {
        createdAt: new Date(),
      },
    },
    { upsert: true, session }
  );
}

/* ============================================================
   PUBLIC FUNCTIONS
============================================================ */

export async function upsertAttendanceDay(
  data: IAttendanceDay,
  session: ClientSession,
  options?: { bypassLock?: boolean },
) {
  return safeUpsert(
    {
      companyId: data.companyId,
      employeeId: data.employeeId,
      workDate: data.workDate,
    },
    data,
    session,
    options,
  );
}

export async function persistComputedAttendance(
  attendance: IAttendanceDay,
  session: ClientSession
) {
  return safeUpsert(
    {
      companyId: attendance.companyId,
      employeeId: attendance.employeeId,
      workDate: attendance.workDate,
    },
    attendance,
    session
  );
}

export async function deleteAttendanceDay(
  filters: Record<string, unknown>,
  session: ClientSession
) {
  if (!session) {
    throw new Error(
      '[ATTENDANCE WRITER] Active transaction session required'
    );
  }

  return AttendanceDayModel.findOneAndDelete(
    filters as any,
    { session }
  ).lean();
}

export async function deleteAttendanceDays(
  filters: Record<string, unknown>,
  session: ClientSession
) {
  if (!session) {
    throw new Error(
      '[ATTENDANCE WRITER] Active transaction session required'
    );
  }

  return AttendanceDayModel.deleteMany(
    filters as any,
    { session }
  );
}
