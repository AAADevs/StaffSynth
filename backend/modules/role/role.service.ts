import { prisma } from "../../src/services/prisma.service";
import { invalidateRbacCache } from "../../src/rbac/rbac-cache";
import { RBAC_ACTIONS, RBAC_RESOURCES } from "../../src/rbac/permissions";
import { UserService } from "../user/user.service";

function httpError(message: string, statusCode: number) {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
}

export class RoleService {
  private userService = new UserService();

  /**
   * Create a new role and connect it to existing permissions
   */
  async createRole(tenantId: string, data: { name: string, permissions: number[], description?: string }) {
    const name = data.name?.trim();
    if (!name) {
      throw httpError("Role name is required", 400);
    }

    const permissionIds = Array.isArray(data.permissions) ? data.permissions : [];

    return prisma.roleDefinition.create({
      data: {
        name,
        description: data.description,
        tenantId: tenantId,
        permissions: {
          connect: permissionIds.map((id) => ({ id })),
        }
      },
      include: {
        permissions: true
      }
    });
  }

  /**
   * Get all roles for a specific tenant
   */
  async getTenantRoles(tenantId: string) {
    return prisma.roleDefinition.findMany({
      where: { tenantId },
      select: {
        id: true,
        name: true,
        description: true,
        tenantId: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: { users: true, permissions: true },
        },
      },
      orderBy: { name: "asc" },
    });
  }

  /**
   * Assign a custom role to a user
   */
  async assignRoleToUser(tenantId: string, userId: string, roleId: string | null) {
    const user = await prisma.user.findFirst({
      where: { id: userId, tenantId, isActive: true },
      select: { id: true },
    });
    if (!user) {
      throw httpError("User not found or access denied", 404);
    }

    if (roleId) {
      const role = await prisma.roleDefinition.findFirst({
        where: { id: roleId, tenantId },
        select: { id: true },
      });
      if (!role) {
        throw httpError("Role not found or access denied", 404);
      }
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { customRoleId: roleId },
      include: {
        customRole: {
          include: { permissions: true },
        },
      },
    });

    this.userService.queueInvitationEmail(tenantId, updatedUser.id);
    invalidateRbacCache(tenantId, userId);

    return {
      ...updatedUser,
      invitationSent: true,
    };
  }

  /**
   * Get the master list of all available system permissions
   */
  async getAllPermissions() {
    // Keep catalog in sync so new actions (e.g. payroll:approve) appear without a manual re-init.
    await this.initializePermissions();
    return prisma.permission.findMany({
      orderBy: [
        { resource: 'asc' },
        { action: 'asc' }
      ]
    });
  }

  /**
   * Get only the permissions assigned to a specific role
   */
  async getRolePermissions(tenantId: string, roleId: string) {
    const role = await prisma.roleDefinition.findFirst({
      where: { id: roleId, tenantId },
      include: { permissions: true }
    });
    if (!role) {
      throw httpError("Role not found or access denied", 404);
    }
    return role?.permissions || [];
  }

  /**
   * Update (Sync) permissions for a role
   */
  async updateRolePermissions(tenantId: string, roleId: string, permissionIds: number[]) {
    await this.ensureTenantRole(tenantId, roleId);
    const ids = Array.isArray(permissionIds) ? permissionIds : [];

    const usersWithRole = await prisma.user.findMany({
      where: { tenantId, customRoleId: roleId, isActive: true },
      select: { id: true },
    });
    for (const user of usersWithRole) {
      invalidateRbacCache(tenantId, user.id);
    }

    return prisma.roleDefinition.update({
      where: { id: roleId },
      data: {
        permissions: {
          // 'set' is the correct operator to overwrite the many-to-many list
          set: ids.map(id => ({ id }))
        }
      },
      include: {
        permissions: true
      }
    });
  }

  // role.service.ts

async deleteRole(tenantId: string, roleId: string) {
  await this.ensureTenantRole(tenantId, roleId);

  // Option A: If you want to safely check if users are using it first:
  const usersWithRole = await prisma.user.count({
    where: { customRoleId: roleId, tenantId }
  });

  if (usersWithRole > 0) {
    throw new Error("Cannot delete role: It is currently assigned to users.");
  }

  return await prisma.roleDefinition.delete({
    where: { id: roleId },
  });
}

// role.service.ts

async updateRole(tenantId: string, id: string, data: { name?: string; description?: string }) {
  await this.ensureTenantRole(tenantId, id);
  const name = data.name?.trim();
  if (data.name !== undefined && !name) {
    throw httpError("Role name is required", 400);
  }

  return await prisma.roleDefinition.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name } : {}),
      description: data.description,
    },
    include: {
      permissions: true,
    },
  });
}

  /** Seed master permission list (matches staffsynth-front ALL_PERMISSIONS). */
  async initializePermissions() {
    const all = RBAC_RESOURCES.flatMap((resource) =>
      RBAC_ACTIONS.map((action) => ({
        resource,
        action,
        description:
          resource === "payroll" && action === "approve"
            ? "Approve departmental payroll and hold/release employee salary"
            : `${action} ${resource.replace("_", " ")}`,
      })),
    );

    for (const perm of all) {
      await prisma.permission.upsert({
        where: { resource_action: { resource: perm.resource, action: perm.action } },
        create: perm,
        update: { description: perm.description },
      });
    }
  }

  private async ensureTenantRole(tenantId: string, roleId: string) {
    const role = await prisma.roleDefinition.findFirst({
      where: { id: roleId, tenantId },
      select: { id: true },
    });

    if (!role) {
      throw httpError("Role not found or access denied", 404);
    }
  }

}
