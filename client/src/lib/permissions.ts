// Re-export permissions from server for client use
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

