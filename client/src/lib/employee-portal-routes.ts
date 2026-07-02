export const EMPLOYEE_PORTAL_ROUTES = new Set([
  "/my-profile",
  "/my-attendance",
  "/my-leaves",
  "/my-payroll",
  "/notifications",
  "/holidays",
  "/announcements",
  "/directory",
  "/my-tasks",
  "/my-team",
]);

export function isEmployeePortalRoute(
  pathname: string,
  options: {
    canViewHrDashboard: boolean;
    canViewAllAttendance: boolean;
    canViewAllPayroll: boolean;
    canManageLeaves: boolean;
  },
): boolean {
  if (pathname === "/" && !options.canViewHrDashboard) return true;
  if (EMPLOYEE_PORTAL_ROUTES.has(pathname)) return true;
  if (pathname === "/attendance" && !options.canViewAllAttendance) return true;
  if (pathname === "/payroll" && !options.canViewAllPayroll) return true;
  if (pathname === "/leave-management" && !options.canManageLeaves) return true;
  return false;
}
