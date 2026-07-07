import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "../../src/services/prisma.service";

type InactiveEmployeeLike = {
  status?: string | null;
  inactiveAt?: Date | string | null;
  updatedAt?: Date | string | null;
};

export function resolveInactiveDateKey(
  employee: InactiveEmployeeLike,
  timezone: string,
): string | null {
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

export async function getEmployeeInactiveDateMap(
  tenantId: string,
  timezone: string,
  employeeId?: string,
): Promise<Map<string, string>> {
  const employees = await prisma.employee.findMany({
    where: {
      tenantId,
      deletedAt: null,
      ...(employeeId ? { id: employeeId } : {}),
      status: { not: "active" },
    },
    select: {
      id: true,
      status: true,
      inactiveAt: true,
      updatedAt: true,
    },
  });

  const map = new Map<string, string>();
  for (const employee of employees) {
    const inactiveDateKey = resolveInactiveDateKey(employee, timezone);
    if (inactiveDateKey) {
      map.set(employee.id, inactiveDateKey);
    }
  }

  return map;
}

export function shouldIncludeInactiveEmployeeInPayrollPeriod(
  inactiveDateKey: string | null,
  periodStartKey: string,
): boolean {
  if (!inactiveDateKey) {
    return true;
  }

  return inactiveDateKey >= periodStartKey;
}
