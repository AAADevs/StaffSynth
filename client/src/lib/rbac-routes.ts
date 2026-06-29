import type { PermissionInput } from "@/lib/rbac";

export type AppRouteKey =
  | "/"
  | "/employees"
  | "/departments"
  | "/departments/:id"
  | "/attendance"
  | "/attendance-logs"
  | "/bulk-calendar"
  | "/shifts"
  | "/reports"
  | "/payroll"
  | "/payroll/loans"
  | "/integrations"
  | "/users"
  | "/settings"
  | "/leave-management";

export const ROUTE_PERMISSIONS: Partial<Record<AppRouteKey, PermissionInput[]>> = {
  "/": ["dashboard:view"],
  "/employees": ["employees:view"],
  "/departments": ["departments:view"],
  "/departments/:id": ["departments:view", "employees:view"],
  "/attendance": ["attendance:view"],
  "/attendance-logs": ["attendance:view"],
  "/bulk-calendar": ["attendance:edit"],
  "/shifts": ["shifts:view"],
  "/reports": ["reports:view"],
  "/payroll": ["payroll:view"],
  "/payroll/loans": ["payroll:view"],
  "/integrations": ["integrations:view"],
  "/users": ["users:view", "roles:view"],
  "/settings": ["settings:view", "settings:edit", "biometric_devices:view"],
  "/leave-management": ["attendance:view"],
};

export const HR_APP_PERMISSIONS = Object.values(ROUTE_PERMISSIONS).flat();

