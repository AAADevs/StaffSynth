export type ShiftLike = {
  startTime?: string | null;
  endTime?: string | null;
  halfDayLimit?: number | null;
};

export function shiftTimeToHHmm(raw?: string | null, fallback = "09:00"): string {
  if (!raw) return fallback;
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})/);
  if (match) {
    return `${match[1].padStart(2, "0")}:${match[2]}`;
  }
  return fallback;
}

export function addMinutesToHHmm(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const total = h * 60 + m + minutes;
  const normalized = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
  const nh = Math.floor(normalized / 60);
  const nm = normalized % 60;
  return `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
}

export function getShiftTimeDefaults(employee?: { shift?: ShiftLike | null } | null) {
  const shift = employee?.shift;
  const start = shiftTimeToHHmm(shift?.startTime, "09:00");
  const end = shiftTimeToHHmm(shift?.endTime, "17:00");
  const halfDayMinutes = shift?.halfDayLimit ?? 240;
  const halfDayEnd = addMinutesToHHmm(start, halfDayMinutes);
  const [startHour, startMinute] = start.split(":").map(Number);
  return { start, end, halfDayEnd, startHour, startMinute };
}

export function formatNaiveDateTimeTime(value: string): string | null {
  const match = value.trim().match(/^\d{4}-\d{2}-\d{2}\s(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = parseInt(match[1], 10);
  const minutes = match[2];
  const ampm = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 || 12;
  return `${String(h12).padStart(2, "0")}:${minutes} ${ampm}`;
}

/** Format backend clockInDisplay / clockOutDisplay (HH:mm) for UI. */
export function formatServerDisplayTime(hhmm?: string | null): string | null {
  if (!hhmm) return null;
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = parseInt(match[1], 10);
  const minutes = match[2];
  const ampm = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 || 12;
  return `${String(h12).padStart(2, "0")}:${minutes} ${ampm}`;
}
