// Bitrix24-style default roles
// These roles are automatically created when the system initializes

import { PERMISSION_GROUPS, formatPermission, type Resource, type Action } from "../permissions/permissions.map";

export interface DefaultRole {
  name: string;
  description: string;
  isSystem: boolean;
  permissions: string[];
}

// Bitrix24-inspired role hierarchy
export const DEFAULT_ROLES: DefaultRole[] = [
  {
    name: "Super Admin",
    description: "Full system access, can manage all users and settings",
    isSystem: true,
    permissions: [
      // All permissions
      ...Object.values(PERMISSION_GROUPS).flat(),
      "users:manage",
      "roles:manage",
      "settings:manage",
    ],
  },
  {
    name: "Company Admin",
    description: "Can manage company settings, employees, and most HR functions",
    isSystem: true,
    permissions: [
      ...PERMISSION_GROUPS.DASHBOARD,
      ...PERMISSION_GROUPS.EMPLOYEES,
      ...PERMISSION_GROUPS.ATTENDANCE,
      ...PERMISSION_GROUPS.PAYROLL,
      "users:view",
      "users:create",
      "users:edit",
      "settings:view",
      "settings:edit",
    ],
  },
  {
    name: "HR Manager",
    description: "Can manage employees, attendance, payroll, and HR reports",
    isSystem: true,
    permissions: [
      ...PERMISSION_GROUPS.DASHBOARD,
      ...PERMISSION_GROUPS.EMPLOYEES,
      ...PERMISSION_GROUPS.ATTENDANCE,
      ...PERMISSION_GROUPS.PAYROLL,
      "reports:view",
    ],
  },
  {
    name: "Team Lead",
    description: "Can view and manage team members, approve requests, view reports",
    isSystem: true,
    permissions: [
      ...PERMISSION_GROUPS.DASHBOARD,
      "employees:view",
      "attendance:view",
      "reports:view",
    ],
  },
  {
    name: "Employee",
    description: "Limited access, can view own data and basic information",
    isSystem: true,
    permissions: [
      "dashboard:view",
      "employees:view", // Can view own profile
      "attendance:view", // Can view own attendance
    ],
  },
];

// Legacy role mapping (for backward compatibility)
export const LEGACY_ROLE_MAP: Record<string, string> = {
  super_admin: "Super Admin",
  admin: "Company Admin",
  manager: "Team Lead",
  user: "Employee",
};

