import { AttendanceDayModel } from '../models/attendance-engine';
import { IAttendanceDay } from '../models/attendance-engine';
import type { ClientSession } from 'mongoose';

/* ============================================================
   INTERNAL SAFE UPSERT
============================================================ */

async function safeUpsert(
  filter: {
    companyId: string;
    employeeId: number;
    workDate: Date;
  },
  updateData: Partial<IAttendanceDay>,
  session: ClientSession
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

  if (existing?.isLocked) {
    return {
      acknowledged: true,
      locked: true,
      message: 'Attendance day is locked. Skipped update.',
    };
  }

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
  session: ClientSession
) {
  return safeUpsert(
    {
      companyId: data.companyId,
      employeeId: data.employeeId,
      workDate: data.workDate,
    },
    data,
    session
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
