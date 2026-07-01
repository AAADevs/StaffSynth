import { Role } from "@prisma/client";

export const RBAC_RESOURCES = [
  "dashboard",
  "employees",
  "departments",
  "shifts",
  "attendance",
  "leaves",
  "payroll",
  "reports",
  "users",
  "roles",
  "permissions",
  "settings",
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

const ALL_PERMISSIONS = allPermissionKeys();
const ALL_EXCEPT_DELETE = ALL_PERMISSIONS.filter((key) => !key.endsWith(":delete"));

export const SYSTEM_ROLE_PERMISSIONS: Record<Role, PermissionKey[]> = {
  [Role.SUPER_ADMIN]: ALL_PERMISSIONS,
  [Role.ADMIN]: ALL_EXCEPT_DELETE,
  [Role.MANAGER]: [
    "dashboard:view",
    "employees:view",
    "departments:view",
    "shifts:view",
    "attendance:view",
    "attendance:create",
    "attendance:edit",
    "leaves:view",
    "leaves:edit",
    "reports:view",
    "biometric_devices:view",
  ],
  [Role.USER]: ["dashboard:view"],
};

export function isElevatedRole(role?: string): boolean {
  return role === Role.SUPER_ADMIN;
}

export function isDeleteAction(action: RbacAction): boolean {
  return action === "delete";
}

