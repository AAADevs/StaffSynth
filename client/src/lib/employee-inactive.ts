import { formatInTimeZone } from "date-fns-tz";

type InactiveEmployeeLike = {
  status?: string | null;
  inactiveAt?: string | Date | null;
  updatedAt?: string | Date | null;
};

export function resolveInactiveDateKey(
  employee: InactiveEmployeeLike | null | undefined,
  timezone: string,
): string | null {
  if (!employee) return null;

  const status = String(employee.status ?? "active").toLowerCase();
  if (status === "active") {
    return null;
  }

  const inactiveAt = employee.inactiveAt ?? employee.updatedAt;
  if (!inactiveAt) {
    return null;
  }

  const date = inactiveAt instanceof Date ? inactiveAt : new Date(inactiveAt);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return formatInTimeZone(date, timezone, "yyyy-MM-dd");
}

export function isWorkDateAfterInactive(
  workDate: string,
  inactiveDateKey: string | null,
): boolean {
  return inactiveDateKey != null && workDate > inactiveDateKey;
}

export function filterRecordsBeforeInactiveDate<
  T extends { workDate?: string | null; clockIn?: string | null },
>(records: T[], inactiveDateKey: string | null): T[] {
  if (!inactiveDateKey) {
    return records;
  }

  return records.filter((record) => {
    const workDate =
      record.workDate?.slice(0, 10) ??
      (record.clockIn ? record.clockIn.slice(0, 10) : null);
    if (!workDate) {
      return true;
    }
    return workDate <= inactiveDateKey;
  });
}
