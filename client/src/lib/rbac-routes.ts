import type { PermissionInput } from "@/lib/rbac";

export type AppRouteKey =
  | "/"
  | "/employees"
  | "/employees/disabled"
  | "/org-chart"
  | "/departments"
  | "/departments/:id"
  | "/attendance"
  | "/bulk-calendar"
  | "/shifts"
  | "/reports"
  | "/payroll"
  | "/payroll/loans"
  | "/users"
  | "/settings"
  | "/leave-management";

export const ROUTE_PERMISSIONS: Partial<Record<AppRouteKey, PermissionInput[]>> = {
  "/": ["dashboard:view"],
  "/employees": ["employees:view"],
  "/employees/disabled": ["employees:view"],
  "/org-chart": ["employees:manage"],
  "/departments": ["departments:view"],
  "/departments/:id": ["departments:view", "employees:view"],
  "/attendance": ["attendance:view"],
  "/bulk-calendar": ["attendance:edit"],
  "/shifts": ["shifts:view"],
  "/reports": ["reports:view"],
  "/payroll": ["payroll:view"],
  "/payroll/loans": ["payroll:view"],
  "/users": ["users:view", "roles:view"],
  "/settings": ["settings:view", "settings:edit", "biometric_devices:view"],
  "/leave-management": ["leaves:view", "leaves:edit", "leaves:manage"],
};

export const HR_APP_PERMISSIONS = Object.values(ROUTE_PERMISSIONS).flat();

