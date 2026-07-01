import { NextFunction, Response } from "express";
import { Role } from "@prisma/client";
import { AuthRequest } from "./auth.middleware";
import { prisma } from "../services/prisma.service";
import {
  isElevatedRole,
  isDeleteAction,
  permissionKey,
  RbacAction,
  RbacResource,
  SYSTEM_ROLE_PERMISSIONS,
} from "../rbac/permissions";

type ResolvedPermissions = {
  isElevated: boolean;
  permissions: Set<string>;
  systemRole: Role | null;
};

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
  const isElevated = isElevatedRole(systemRole ?? undefined);
  const hasTenantCustomRole = user.customRole?.tenantId === tenantId;
  const permissions = new Set<string>(
    user.role && (isElevated || !hasTenantCustomRole)
      ? SYSTEM_ROLE_PERMISSIONS[user.role] ?? []
      : [],
  );

  if (hasTenantCustomRole && user.customRole) {
    for (const permission of user.customRole.permissions) {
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

  const resolved = {
    isElevated,
    permissions,
    systemRole,
  };

  req.rbac = {
    isElevated: resolved.isElevated,
    permissions: [...resolved.permissions],
    systemRole: resolved.systemRole,
  };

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

export async function getResolvedPermissionKeys(req: AuthRequest): Promise<string[]> {
  const resolved = await resolvePermissions(req);
  return [...resolved.permissions].sort();
}

