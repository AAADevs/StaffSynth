/** Days offboarded employee records are retained before hard deletion. */
export const OFFBOARD_RETENTION_DAYS = 30;

export function computeDataRetentionUntil(offboardedAt: Date): Date {
  const until = new Date(offboardedAt);
  until.setUTCDate(until.getUTCDate() + OFFBOARD_RETENTION_DAYS);
  until.setUTCHours(23, 59, 59, 999);
  return until;
}

export function formatRetentionDate(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-GB", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function isRetentionExpired(offboardedAt: Date, now = new Date()): boolean {
  return now.getTime() >= computeDataRetentionUntil(offboardedAt).getTime();
}
