import { Role } from "@prisma/client";

export const RBAC_RESOURCES = [
  "dashboard",
  "employees",
  "departments",
  "shifts",
  "attendance",
  "payroll",
  "reports",
  "users",
  "roles",
  "permissions",
  "settings",
  "integrations",
  "biometric_devices",
] as const;

export const RBAC_ACTIONS = ["view", "create", "edit", "delete", "manage"] as const;

export type RbacResource = (typeof RBAC_RESOURCES)[number];
export type RbacAction = (typeof RBAC_ACTIONS)[number];
export type PermissionKey = `${RbacResource}:${RbacAction}`;

export function permissionKey(resource: RbacResource, action: RbacAction): PermissionKey {
  return `${resource}:${action}`;
}

export function allPermissionKeys(): PermissionKey[] {
  return RBAC_RESOURCES.flatMap((resource) =>
    RBAC_ACTIONS.map((action) => permissionKey(resource, action)),
  );
}

const ADMIN_PERMISSIONS = allPermissionKeys();

export const SYSTEM_ROLE_PERMISSIONS: Record<Role, PermissionKey[]> = {
  [Role.SUPER_ADMIN]: ADMIN_PERMISSIONS,
  [Role.ADMIN]: ADMIN_PERMISSIONS,
  [Role.MANAGER]: [
    "dashboard:view",
    "employees:view",
    "departments:view",
    "shifts:view",
    "attendance:view",
    "attendance:create",
    "attendance:edit",
    "reports:view",
    "payroll:view",
    "biometric_devices:view",
  ],
  [Role.USER]: [
    "dashboard:view",
    "attendance:view",
    "payroll:view",
  ],
};

export function isElevatedRole(role?: string): boolean {
  return role === Role.SUPER_ADMIN || role === Role.ADMIN;
}

