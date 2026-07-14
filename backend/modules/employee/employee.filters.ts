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
