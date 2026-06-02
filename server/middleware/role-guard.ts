/**
 * Role Guard Middleware
 *
 * Centralizes role-based access control across all attendance, leave, and
 * payroll routes. Replaces the inconsistent role checks that were scattered
 * across server/routes.ts.
 *
 * USAGE:
 *   import { requireAdmin, requireSuperAdmin } from "./middleware/role-guard";
 *
 *   app.post("/api/attendance", isAuthenticated, requireAdmin, handler);
 *   app.delete("/api/attendance/:id", isAuthenticated, requireSuperAdmin, handler);
 *
 * ROLE NORMALISATION:
 *   The codebase has multiple representations of the same role:
 *     "Super Admin", "super-admin", "super_admin", "SUPER_ADMIN"
 *   normalizeRole() collapses all of these to a single canonical form.
 */

import type { Request, Response, NextFunction } from "express";

// ============================================================================
// CANONICAL ROLE NAMES
// ============================================================================

export const ROLES = {
  SUPER_ADMIN: "super_admin",
  ADMIN: "admin",
  HR_MANAGER: "hr_manager",
  TEAM_LEAD: "team_lead",
  EMPLOYEE: "employee",
} as const;

export type CanonicalRole = (typeof ROLES)[keyof typeof ROLES];

// ============================================================================
// ROLE NORMALISATION
// ============================================================================

/**
 * Normalises any role string representation to its canonical form.
 * Handles: "Super Admin", "super-admin", "super_admin", "SUPER ADMIN", etc.
 */
export function normalizeRole(role: string | undefined | null): string {
  if (!role) return "";
  return String(role)
    .toLowerCase()
    .replace(/[\s-]/g, "_")
    .trim();
}

/**
 * Checks if a role is super admin (handles all naming variants).
 */
export function isSuperAdmin(role: string | undefined | null): boolean {
  return normalizeRole(role) === ROLES.SUPER_ADMIN;
}

/**
 * Checks if a role is admin OR super admin (handles "company_admin" too).
 */
export function isAdminOrSuperAdmin(role: string | undefined | null): boolean {
  const n = normalizeRole(role);
  return (
    n === ROLES.SUPER_ADMIN ||
    n === ROLES.ADMIN ||
    n === "company_admin"
  );
}

// ============================================================================
// EXPRESS MIDDLEWARE
// ============================================================================

/**
 * Allows only super_admin role.
 * Returns 403 with a clear error if the user does not qualify.
 */
export function requireSuperAdmin(
  req: Request & { user?: any },
  res: Response,
  next: NextFunction,
) {
  const role = req.user?.role;

  if (!isSuperAdmin(role)) {
    return res.status(403).json({
      error: "Forbidden: Super Admin access required",
      code: "INSUFFICIENT_PRIVILEGE",
      requiredRole: "super_admin",
      yourRole: normalizeRole(role) || "none",
    });
  }

  next();
}

/**
 * Allows admin or super_admin roles.
 * Returns 403 with a clear error if the user does not qualify.
 *
 * Use this for: manual attendance entry, leave approval, employee edits,
 * shift management, etc.
 */
export function requireAdmin(
  req: Request & { user?: any },
  res: Response,
  next: NextFunction,
) {
  const role = req.user?.role;

  if (!isAdminOrSuperAdmin(role)) {
    return res.status(403).json({
      error: "Forbidden: Admin or Super Admin access required",
      code: "INSUFFICIENT_PRIVILEGE",
      requiredRole: "admin",
      yourRole: normalizeRole(role) || "none",
    });
  }

  next();
}

/**
 * Allows the user to act on their OWN data, OR if they are admin/super_admin,
 * on anyone's data.
 *
 * Expects the target employeeId or userId in either:
 *   - req.params.id
 *   - req.params.employeeId
 *   - req.body.employeeId
 *
 * Use this for: viewing own attendance, requesting own leave, etc.
 */
export function requireSelfOrAdmin(
  req: Request & { user?: any },
  res: Response,
  next: NextFunction,
) {
  const role = req.user?.role;
  const userId = req.user?.id || req.user?.claims?.sub;
  const userEmployeeId = req.user?.employeeId;

  // Admin/Super Admin can act on anyone
  if (isAdminOrSuperAdmin(role)) {
    return next();
  }

  // Otherwise the target must match the requester
  const targetEmployeeId =
    req.params?.employeeId ||
    req.body?.employeeId ||
    req.params?.id;

  const targetUserId = req.params?.userId || req.body?.userId;

  const matchesEmployee =
    targetEmployeeId &&
    userEmployeeId &&
    String(targetEmployeeId) === String(userEmployeeId);

  const matchesUser =
    targetUserId && userId && String(targetUserId) === String(userId);

  if (matchesEmployee || matchesUser) {
    return next();
  }

  return res.status(403).json({
    error: "Forbidden: You can only access your own records",
    code: "INSUFFICIENT_PRIVILEGE",
  });
}

/**
 * Generic permission-based guard (for use with the permissions system).
 *
 * Expects req.user.permissions to be an array like ["attendance:edit", ...].
 *
 * USAGE:
 *   app.post("/api/attendance",
 *     isAuthenticated,
 *     requirePermission("attendance", "create"),
 *     handler
 *   );
 */
export function requirePermission(resource: string, action: string) {
  return (
    req: Request & { user?: any },
    res: Response,
    next: NextFunction,
  ) => {
    const role = req.user?.role;

    // Super admin always passes
    if (isSuperAdmin(role)) return next();

    const permissions: string[] = req.user?.permissions || [];
    const required = `${resource}:${action}`;

    if (permissions.includes(required)) {
      return next();
    }

    return res.status(403).json({
      error: `Forbidden: Missing permission "${required}"`,
      code: "INSUFFICIENT_PRIVILEGE",
      required,
    });
  };
}
