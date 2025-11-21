// Permission definitions for all pages/modules
export const RESOURCES = [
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

export const ACTIONS = ["view", "create", "edit", "delete"] as const;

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

// Get all permissions for a user (from roles)
export async function getUserPermissions(
  userId: string,
  storage: any
): Promise<string[]> {
  // Get user's roles
  const userRoles = await storage.getUserRoles(userId);
  if (!userRoles || userRoles.length === 0) {
    // Fallback to legacy role system
    const user = await storage.getUser(userId);
    if (!user) return [];
    
    // Map legacy roles to permissions
    const legacyPermissions = getLegacyRolePermissions(user.role);
    return legacyPermissions;
  }

  // Get permissions from all roles
  const roleIds = userRoles.map((ur: any) => ur.roleId);
  const permissions = await storage.getPermissionsByRoleIds(roleIds);
  
  return permissions.map((p: any) => formatPermission(p.resource, p.action));
}

// Legacy role permissions mapping (for backward compatibility)
function getLegacyRolePermissions(role: string): string[] {
  const normalizedRole = role?.toLowerCase().replace(/[\s-]/g, "_");
  
  switch (normalizedRole) {
    case "super_admin":
      // Super admin has all permissions
      return ALL_PERMISSIONS.map((p) => formatPermission(p.resource, p.action));
    
    case "admin":
      // Admin has most permissions except user management
      return ALL_PERMISSIONS
        .filter((p) => p.resource !== "users" || p.action === "view")
        .map((p) => formatPermission(p.resource, p.action));
    
    case "user":
    default:
      // Regular user has limited view permissions
      return [
        formatPermission("dashboard", "view"),
        formatPermission("reports", "view"),
      ];
  }
}

