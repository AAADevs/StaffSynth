import { NextFunction, Response } from "express";
import { Role } from "@prisma/client";
import { AuthRequest } from "./auth.middleware";
import { prisma } from "../services/prisma.service";
import {
  getCachedRbac,
  setCachedRbac,
} from "../rbac/rbac-cache";
import {
  isElevatedRole,
  isDeleteAction,
  permissionKey,
  RbacAction,
  RbacResource,
  SYSTEM_ROLE_PERMISSIONS,
} from "../rbac/permissions";

export { invalidateRbacCache } from "../rbac/rbac-cache";

type ResolvedPermissions = {
  isElevated: boolean;
  permissions: Set<string>;
  systemRole: Role | null;
};

function buildResolvedPermissions(
  systemRole: Role | null,
  customRolePermissions: Array<{ resource: string; action: string }>,
  hasTenantCustomRole: boolean,
): ResolvedPermissions {
  const isElevated = isElevatedRole(systemRole ?? undefined);
  const permissions = new Set<string>(
    systemRole && (isElevated || !hasTenantCustomRole)
      ? SYSTEM_ROLE_PERMISSIONS[systemRole] ?? []
      : [],
  );

  if (hasTenantCustomRole) {
    for (const permission of customRolePermissions) {
      if (systemRole !== Role.SUPER_ADMIN && permission.action === "delete") {
        continue;
      }
      permissions.add(`${permission.resource}:${permission.action}`);
    }
  }

  if (systemRole !== Role.SUPER_ADMIN) {
    for (const key of [...permissions]) {
      if (key.endsWith(":delete")) {
        permissions.delete(key);
      }
    }
  }

  return {
    isElevated,
    permissions,
    systemRole,
  };
}

async function loadPermissionsFromDb(
  userId: string,
  tenantId: string,
): Promise<ResolvedPermissions> {
  const user = await prisma.user.findFirst({
    where: { id: userId, tenantId, isActive: true },
    select: {
      role: true,
      customRole: {
        select: {
          tenantId: true,
          permissions: {
            select: { resource: true, action: true },
          },
        },
      },
    },
  });

  if (!user) {
    return { isElevated: false, permissions: new Set(), systemRole: null };
  }

  const systemRole = user.role ?? null;
  if (systemRole === Role.SUPER_ADMIN) {
    return {
      isElevated: true,
      permissions: new Set(SYSTEM_ROLE_PERMISSIONS[Role.SUPER_ADMIN]),
      systemRole: Role.SUPER_ADMIN,
    };
  }

  const hasTenantCustomRole = user.customRole?.tenantId === tenantId;
  return buildResolvedPermissions(
    systemRole,
    hasTenantCustomRole ? user.customRole!.permissions : [],
    hasTenantCustomRole,
  );
}

async function resolvePermissions(req: AuthRequest): Promise<ResolvedPermissions> {
  const cached = req.rbac;
  if (cached) {
    return {
      isElevated: cached.isElevated,
      permissions: new Set(cached.permissions),
      systemRole: (cached.systemRole as Role | null | undefined) ?? null,
    };
  }

  const userId = req.user?.id;
  const tenantId = req.tenantId ?? req.user?.tenantId;
  if (!userId || !tenantId) {
    return { isElevated: false, permissions: new Set(), systemRole: null };
  }

  const sessionCached = getCachedRbac(tenantId, userId);
  if (sessionCached) {
    const resolved = {
      isElevated: sessionCached.isElevated,
      permissions: new Set(sessionCached.permissions),
      systemRole: sessionCached.systemRole,
    };

    req.rbac = {
      isElevated: resolved.isElevated,
      permissions: [...resolved.permissions],
      systemRole: resolved.systemRole,
    };

    return resolved;
  }

  const resolved = await loadPermissionsFromDb(userId, tenantId);

  req.rbac = {
    isElevated: resolved.isElevated,
    permissions: [...resolved.permissions],
    systemRole: resolved.systemRole,
  };

  setCachedRbac(tenantId, userId, {
    isElevated: resolved.isElevated,
    permissions: [...resolved.permissions],
    systemRole: resolved.systemRole,
  });

  return resolved;
}

export function isRequesterSuperAdmin(req: AuthRequest): boolean {
  return req.rbac?.systemRole === Role.SUPER_ADMIN;
}

function hasPermission(
  resolved: ResolvedPermissions,
  resource: RbacResource,
  action: RbacAction,
): boolean {
  if (isDeleteAction(action) && resolved.systemRole !== Role.SUPER_ADMIN) {
    return false;
  }

  if (resolved.isElevated) return true;

  const required = permissionKey(resource, action);
  const manage = permissionKey(resource, "manage");
  return resolved.permissions.has(required) || resolved.permissions.has(manage);
}

export function requirePermission(resource: RbacResource, action: RbacAction) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const resolved = await resolvePermissions(req);
      if (!hasPermission(resolved, resource, action)) {
        return res.status(403).json({
          success: false,
          message: `Forbidden: Missing permission ${permissionKey(resource, action)}`,
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireAnyPermission(
  requiredPermissions: Array<{ resource: RbacResource; action: RbacAction }>,
) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const resolved = await resolvePermissions(req);
      const allowed = requiredPermissions.some(({ resource, action }) =>
        hasPermission(resolved, resource, action),
      );

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "Forbidden: Insufficient permissions",
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireSystemRole(...roles: Role[]) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const resolved = await resolvePermissions(req);
      if (!resolved.systemRole || !roles.includes(resolved.systemRole)) {
        return res.status(403).json({
          success: false,
          message: "Forbidden: Insufficient role",
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

export async function requesterHasPermission(
  req: AuthRequest,
  resource: RbacResource,
  action: RbacAction,
): Promise<boolean> {
  const resolved = await resolvePermissions(req);
  return hasPermission(resolved, resource, action);
}

export async function getResolvedPermissionKeys(req: AuthRequest): Promise<string[]> {
  const resolved = await resolvePermissions(req);
  return [...resolved.permissions].sort();
}
