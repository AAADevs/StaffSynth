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
      return ALL_PERMISSIONS.map((p) => formatPermission(p.resource, p.action));
    
    case "manager":
      return [
        formatPermission("dashboard", "view"),
        formatPermission("employees", "view"),
        formatPermission("departments", "view"),
        formatPermission("shifts", "view"),
        formatPermission("attendance", "view"),
        formatPermission("attendance", "create"),
        formatPermission("attendance", "edit"),
        formatPermission("reports", "view"),
        formatPermission("payroll", "view"),
        formatPermission("biometric_devices", "view"),
      ];
    
    case "user":
    default:
      // Regular user has limited view permissions
      return [
        formatPermission("dashboard", "view"),
        formatPermission("attendance", "view"),
        formatPermission("payroll", "view"),
      ];
  }
}

