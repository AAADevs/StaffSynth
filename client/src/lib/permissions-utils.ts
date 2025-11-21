import type { User } from "@shared/schema";
import { ALL_PERMISSIONS, formatPermission } from "./permissions";

// Legacy role permissions mapping (for backward compatibility)
export function getUserPermissions(user: User | null | undefined): string[] {
  if (!user) return [];
  
  const normalizedRole = user.role?.toLowerCase().replace(/[\s-]/g, "_");
  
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

