import { RawAttendanceLogModel } from '../storage';
import type { ClientSession } from 'mongoose';

export async function upsertRawLogAndReturn(
  filters: Record<string, unknown>,
  setOnInsert: Record<string, unknown>,
  session: ClientSession
) {
  if (!session) {
    throw new Error('[RAW LOG WRITER] upsertRawLogAndReturn requires an active transaction session');
  }

  return RawAttendanceLogModel.findOneAndUpdate(
    filters as any,
    { $setOnInsert: setOnInsert as any },
    {
      upsert: true,
      new: true,
      session,
      setDefaultsOnInsert: true,
    }
  );
}

export async function updateRawLog(
  filters: Record<string, unknown>,
  update: Record<string, unknown>,
  session: ClientSession
) {
  if (!session) {
    throw new Error('[RAW LOG WRITER] updateRawLog requires an active transaction session');
  }

  return RawAttendanceLogModel.updateOne(filters as any, update as any, { session });
}

export async function markRawLogForReprocessing(rawLogId: unknown, session: ClientSession) {
  if (!session) {
    throw new Error('[RAW LOG WRITER] markRawLogForReprocessing requires an active transaction session');
  }

  return RawAttendanceLogModel.updateOne(
    { _id: rawLogId as any },
    {
      $set: {
        isProcessed: false,
        isValid: true,
        rejectedReason: null,
        lastProcessingError: null,
      },
    },
    { session }
  );
}

export async function resetRawLogsForReplay(filters: Record<string, unknown>, session: ClientSession) {
  if (!session) {
    throw new Error('[RAW LOG WRITER] resetRawLogsForReplay requires an active transaction session');
  }

  return RawAttendanceLogModel.updateMany(
    filters as any,
    {
      $set: {
        isProcessed: false,
        isValid: true,
        rejectedReason: null,
        lastProcessingError: null,
      },
    },
    { session }
  );
}