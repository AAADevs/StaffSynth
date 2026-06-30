import { NextFunction, Response } from "express";
import { Role } from "@prisma/client";
import { AuthRequest } from "./auth.middleware";
import { prisma } from "../services/prisma.service";
import {
  isElevatedRole,
  permissionKey,
  RbacAction,
  RbacResource,
  SYSTEM_ROLE_PERMISSIONS,
} from "../rbac/permissions";

type ResolvedPermissions = {
  isElevated: boolean;
  permissions: Set<string>;
};

async function resolvePermissions(req: AuthRequest): Promise<ResolvedPermissions> {
  const cached = req.rbac;
  if (cached) {
    return {
      isElevated: cached.isElevated,
      permissions: new Set(cached.permissions),
    };
  }

  const userId = req.user?.id;
  const tenantId = req.tenantId ?? req.user?.tenantId;
  if (!userId || !tenantId) {
    return { isElevated: false, permissions: new Set() };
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
    return { isElevated: false, permissions: new Set() };
  }

  const isElevated = isElevatedRole(user.role);
  const hasTenantCustomRole = user.customRole?.tenantId === tenantId;
  const permissions = new Set<string>(
    isElevated || !hasTenantCustomRole ? SYSTEM_ROLE_PERMISSIONS[user.role] ?? [] : [],
  );

  if (hasTenantCustomRole && user.customRole) {
    for (const permission of user.customRole.permissions) {
      permissions.add(`${permission.resource}:${permission.action}`);
    }
  }

  const resolved = {
    isElevated,
    permissions,
  };

  req.rbac = {
    isElevated: resolved.isElevated,
    permissions: [...resolved.permissions],
  };

  return resolved;
}

function hasPermission(
  resolved: ResolvedPermissions,
  resource: RbacResource,
  action: RbacAction,
): boolean {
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
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user?.role || !roles.includes(req.user.role as Role)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Insufficient role",
      });
    }

    next();
  };
}

export async function getResolvedPermissionKeys(req: AuthRequest): Promise<string[]> {
  const resolved = await resolvePermissions(req);
  return [...resolved.permissions].sort();
}

