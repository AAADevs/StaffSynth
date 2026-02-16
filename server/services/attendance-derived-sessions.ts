import { getAttendanceView } from '../repositories/attendance-view';
import { getDateKey } from '../utils/date-key';

export interface DerivedOpenSession {
  companyId: string;
  employeeId: number;
  workDate: string;
  clockInUTC: Date;
  source: string;
  deviceId: string | null;
  attendanceDayId?: number;
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

export async function getDerivedOpenSessions(
  companyId: string,
  options?: { employeeId?: number; limit?: number }
): Promise<DerivedOpenSession[]> {
  const filters: Record<string, unknown> = {
    companyId,
    clockInUTC: { $ne: null },
    $or: [
      { clockOutUTC: null },
      { clockOutUTC: { $exists: false } },
    ],
  };

  if (typeof options?.employeeId === 'number') {
    filters.employeeId = options.employeeId;
  }

  const days = await getAttendanceView({
    op: 'find',
    filters,
    sort: { workDate: -1, _id: -1 },
    limit: options?.limit ?? 500,
  }) as any[];

  const sessions: DerivedOpenSession[] = [];
  for (const day of days) {
    const clockInUTC = toDate(day.clockInUTC ?? day.clockIn);
    if (!clockInUTC) continue;

    const normalizedWorkDate = typeof day.workDate === 'string'
      ? day.workDate
      : getDateKey(day.workDate ?? clockInUTC);

    sessions.push({
      companyId: String(day.companyId),
      employeeId: Number(day.employeeId),
      workDate: normalizedWorkDate,
      clockInUTC,
      source: String(day.source || 'SYSTEM'),
      deviceId: day.deviceId ? String(day.deviceId) : null,
      attendanceDayId: typeof day.id === 'number' ? day.id : undefined,
    });
  }

  return sessions;
}
