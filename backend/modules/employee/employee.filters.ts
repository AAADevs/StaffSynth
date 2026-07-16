/** Prisma filter for employees that have not been soft-deleted. */
export const activeEmployeeFilter = { deletedAt: null } as const;

/** Active directory — excludes soft-deleted and offboarded/disabled employees. */
export const directoryEmployeeFilter = {
  deletedAt: null,
  isActive: true,
  NOT: { status: "disabled" },
} as const;

/** Offboarded employees still in the system (not soft-deleted). */
export const disabledEmployeeFilter = {
  deletedAt: null,
  status: "disabled",
} as const;

type OperationalEmployeeLike = {
  status?: string | null;
  isActive?: boolean | null;
  deletedAt?: Date | string | null;
};

/** True when the employee may appear in day-to-day operational workflows. */
export function isEmployeeOperational(employee: OperationalEmployeeLike): boolean {
  if (employee.deletedAt) return false;
  if (employee.isActive === false) return false;
  if (String(employee.status ?? "").toLowerCase() === "disabled") return false;
  return true;
}

/** Reject mutating operational actions against an offboarded/disabled employee. */
export function assertEmployeeOperational(employee: OperationalEmployeeLike): void {
  if (isEmployeeOperational(employee)) return;
  const err = new Error(
    "This employee is disabled/offboarded. Operational changes are blocked until the employee is restored.",
  ) as Error & { statusCode: number };
  err.statusCode = 400;
  throw err;
}
