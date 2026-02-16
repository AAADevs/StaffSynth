import { AttendanceDayModel } from '../models/attendance-engine';
import { IAttendanceDay } from '../models/attendance-engine';
import type { ClientSession } from 'mongoose';

/**
 * Upserts an attendance day record for a specific employee and date.
 * Ensures exactly one record exists per employee per date.
 *
 * @param data - The data to upsert.
 * @returns The upserted attendance day record.
 */
export async function upsertAttendanceDay(data: any, session: ClientSession) {
  if (!session) {
    throw new Error('[ATTENDANCE WRITER] upsertAttendanceDay requires an active transaction session');
  }

  return AttendanceDayModel.updateOne(
    { companyId: data.companyId, employeeId: data.employeeId, workDate: data.workDate },
    { $set: data },
    { upsert: true, session }
  );
}

/**
 * Persist a computed attendance object produced by the pure processor.
 * @param attendance Computed IAttendanceDay
 */
export async function persistComputedAttendance(attendance: IAttendanceDay, session: ClientSession) {
  if (!session) {
    throw new Error('[ATTENDANCE WRITER] persistComputedAttendance requires an active transaction session');
  }

  return AttendanceDayModel.updateOne(
    { companyId: attendance.companyId, employeeId: attendance.employeeId, workDate: attendance.workDate },
    { $set: attendance },
    { upsert: true, session }
  );
}

export async function deleteAttendanceDay(filters: Record<string, unknown>, session: ClientSession) {
  if (!session) {
    throw new Error('[ATTENDANCE WRITER] deleteAttendanceDay requires an active transaction session');
  }

  return AttendanceDayModel.findOneAndDelete(filters as any, { session }).lean();
}

export async function deleteAttendanceDays(filters: Record<string, unknown>, session: ClientSession) {
  if (!session) {
    throw new Error('[ATTENDANCE WRITER] deleteAttendanceDays requires an active transaction session');
  }

  return AttendanceDayModel.deleteMany(filters as any, { session });
}
