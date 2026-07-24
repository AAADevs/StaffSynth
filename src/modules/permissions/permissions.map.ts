// CRM-style permission definitions
// This file maps all available permissions in the system

export const RESOURCES = [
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
  "crm",
  "hr",
] as const;

export const ACTIONS = ["view", "create", "edit", "approve", "delete", "manage"] as const;

export type Resource = typeof RESOURCES[number];
export type Action = typeof ACTIONS[number];

export interface Permission {
  resource: Resource;
  action: Action;
  description: string;
}

// Generate all permissions
export const ALL_PERMISSIONS: Permission[] = RESOURCES.flatMap((resource) =>
  ACTIONS.map((action) => ({
    resource,
    action,
    description: `${action} ${resource.replace("_", " ")}`,
  }))
);

// Permission string format: "resource:action"
export function formatPermission(resource: Resource, action: Action): string {
  return `${resource}:${action}`;
}

export function parsePermission(permission: string): { resource: Resource; action: Action } | null {
  const [resource, action] = permission.split(":");
  if (!resource || !action) return null;
  if (!RESOURCES.includes(resource as Resource)) return null;
  if (!ACTIONS.includes(action as Action)) return null;
  return { resource: resource as Resource, action: action as Action };
}

// Check if user has permission
export function hasPermission(
  userPermissions: string[],
  resource: Resource,
  action: Action
): boolean {
  const requiredPermission = formatPermission(resource, action);
  return userPermissions.includes(requiredPermission);
}

// Permission groups for easier management
export const PERMISSION_GROUPS = {
  DASHBOARD: ["dashboard:view"] as const,
  EMPLOYEES: ["employees:view", "employees:create", "employees:edit", "employees:delete"] as const,
  ATTENDANCE: ["attendance:view", "attendance:create", "attendance:edit", "attendance:delete"] as const,
  LEAVES: ["leaves:view", "leaves:create", "leaves:edit", "leaves:delete"] as const,
  PAYROLL: ["payroll:view", "payroll:create", "payroll:edit", "payroll:delete"] as const,
  USERS: ["users:view", "users:create", "users:edit", "users:delete", "users:manage"] as const,
  ROLES: ["roles:view", "roles:create", "roles:edit", "roles:delete", "roles:manage"] as const,
  SETTINGS: ["settings:view", "settings:edit", "settings:manage"] as const,
} as const;

