import { prisma } from "../../src/services/prisma.service";

export class RoleService {
  /**
   * Create a new role and connect it to existing permissions
   */
  async createRole(tenantId: string, data: { name: string, permissions: number[], description?: string }) {
    return prisma.roleDefinition.create({
      data: {
        name: data.name,
        description: data.description,
        tenantId: tenantId,
        // Prisma requires 'connect' to link to existing Permission records
        permissions: {
          connect: []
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
      include: {
        permissions: true,
        _count: {
          select: { users: true }
        }
      }
    });
  }

  /**
   * Assign a custom role to a user
   */
  async assignRoleToUser(tenantId: string, userId: string, roleId: string | null) {
    return prisma.user.update({
      where: { id: userId, tenantId },
      data: { customRoleId: roleId }
    });
  }

  /**
   * Get the master list of all available system permissions
   */
  async getAllPermissions() {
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
  async getRolePermissions(roleId: string) {
    const role = await prisma.roleDefinition.findUnique({
      where: { id: roleId },
      include: { permissions: true }
    });
    return role?.permissions || [];
  }

  /**
   * Update (Sync) permissions for a role
   */
  async updateRolePermissions(roleId: string, permissionIds: number[]) {
    return prisma.roleDefinition.update({
      where: { id: roleId },
      data: {
        permissions: {
          // 'set' is the correct operator to overwrite the many-to-many list
          set: permissionIds.map(id => ({ id }))
        }
      },
      include: {
        permissions: true
      }
    });
  }

  // role.service.ts

async deleteRole(roleId: string) {
  // Option A: If you want to safely check if users are using it first:
  const usersWithRole = await prisma.user.count({
    where: { customRoleId: roleId }
  });

  if (usersWithRole > 0) {
    throw new Error("Cannot delete role: It is currently assigned to users.");
  }

  return await prisma.roleDefinition.delete({
    where: { id: roleId },
  });
}

// role.service.ts

async updateRole(id: string, data: { name?: string; description?: string }) {
  return await prisma.roleDefinition.update({
    where: { id },
    data: {
      name: data.name,
      description: data.description,
    },
  });
}

  /** Seed master permission list (matches staffsynth-front ALL_PERMISSIONS). */
  async initializePermissions() {
    const RESOURCES = [
      "dashboard",
      "employees",
      "departments",
      "shifts",
      "attendance",
      "payroll",
      "reports",
      "users",
      "settings",
      "integrations",
      "biometric_devices",
    ] as const;
    const ACTIONS = ["view", "create", "edit", "delete"] as const;

    const all = RESOURCES.flatMap((resource) =>
      ACTIONS.map((action) => ({
        resource,
        action,
        description: `${action} ${resource.replace("_", " ")}`,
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

}
