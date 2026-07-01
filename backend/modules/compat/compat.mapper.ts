import type { Device, LeavePolicy, TenantSetting } from "@prisma/client";

export function isSuperAdminRole(role: string | null | undefined): boolean {
  if (!role) return false;
  const normalized = role.toLowerCase().replace(/[\s-]/g, "_");
  return normalized === "super_admin" || /super.*admin/i.test(role);
}

/** Map Prisma leave policy → legacy leave type shape */
export function mapLeavePolicyToLegacy(policy: LeavePolicy, tenantId: string) {
  return {
    id: policy.id,
    companyId: tenantId,
    name: policy.name,
    maxDaysPerYear: policy.maxDaysPerYear,
    isPaid: policy.isPaid,
    isAccrued: policy.isAccrued,
    accrualPerMonth: Number(policy.accrualPerMonth),
    carryForwardPercent: policy.carryForwardPercent,
    requiresApproval: policy.requiresApproval,
    isActive: policy.isActive,
    createdAt: policy.createdAt.toISOString(),
    updatedAt: policy.updatedAt.toISOString(),
  };
}

/** Map Prisma user → legacy front-end user shape (companyId, etc.) */
export function mapUser(user: Record<string, unknown> & { tenant?: { name?: string } | null }) {
  const roleRaw = user.role;
  const role =
    typeof roleRaw === "string"
      ? roleRaw.toLowerCase().replace(/[\s-]/g, "_")
      : roleRaw;

  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName ?? (user.name as string)?.split(" ")[0] ?? "",
    lastName: user.lastName ?? (user.name as string)?.split(" ").slice(1).join(" ") ?? "",
    name: user.name ?? `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim(),
    role,
    companyId: user.tenantId,
    tenantId: user.tenantId,
    employeeId: user.employeeId ?? null,
    isActive: user.isActive,
    customRoleId: user.customRoleId,
    companyName: user.tenant?.name,
  };
}

/** Reject cross-tenant writes when legacy companyId/tenantId is sent in the body. */
export function assertLegacyTenantScope(
  body: { companyId?: string; tenantId?: string },
  authenticatedTenantId: string,
): string | null {
  if (body.companyId && body.companyId !== authenticatedTenantId) {
    return "companyId does not match authenticated tenant";
  }
  if (body.tenantId && body.tenantId !== authenticatedTenantId) {
    return "tenantId does not match authenticated tenant";
  }
  return null;
}

/** Map Prisma tenant settings → legacy company settings shape */
export function mapCompanySettings(settings: TenantSetting | null, tenantName?: string) {
  if (!settings) {
    return {
      companyName: tenantName ?? "",
      defaultCurrency: "PKR",
      timezone: "Asia/Karachi",
      dashboardComparisonPeriod: "yesterday",
    };
  }

  return {
    id: settings.id,
    companyId: settings.tenantId,
    companyName: settings.companyName ?? tenantName ?? "",
    logoUrl: settings.logoUrl,
    address: settings.address,
    city: settings.city,
    state: settings.state,
    country: settings.country,
    zipCode: settings.zipCode,
    phone: settings.phone,
    email: settings.email,
    website: settings.website,
    taxId: settings.taxId,
    timezone: settings.timezone,
    defaultCurrency: settings.currency,
    dashboardComparisonPeriod: settings.dashboardComparisonPeriod,
    allowedStaticIps: settings.allowedStaticIps,
    zktecoDevicePort: settings.zktecoDevicePort,
    duplicatePunchWindowMinutes: settings.duplicatePunchWindowMinutes,
    maxShiftDurationHours: settings.maxShiftDurationHours,
    minHoursForHalfDay: settings.minHoursForHalfDay,
    minHoursForPresent: settings.minHoursForPresent,
    defaultShiftStartTime: settings.defaultShiftStartTime,
    defaultShiftEndTime: settings.defaultShiftEndTime,
    workingDays: settings.workingDays,
  };
}

/** Map Prisma device → legacy biometric-devices shape */
export function mapBiometricDevice(device: Device) {
  return {
    id: device.id,
    deviceId: device.id,
    deviceName: device.name,
    name: device.name,
    ipAddress: device.ip,
    ip: device.ip,
    port: device.port,
    deviceModel: device.deviceModel,
    deviceType: device.deviceType,
    protocol: device.protocol,
    timeout: device.timeout,
    retryCount: device.retryCount,
    retryDelay: device.retryDelay,
    syncMode: device.syncMode,
    syncInterval: device.syncInterval,
    isActive: device.isActive,
    isOnline: device.lastOnline ? Date.now() - device.lastOnline.getTime() < 5 * 60 * 1000 : false,
    lastSeenAt: device.lastOnline,
    companyId: device.tenantId,
    tenantId: device.tenantId,
  };
}

/** Map Prisma employee → legacy UI shape with safe name fields */
export function mapEmployee(employee: Record<string, unknown>) {
  const fullName = String(employee.name ?? "").trim();
  const nameParts = fullName ? fullName.split(/\s+/) : [];
  const firstName =
    (employee.firstName as string | undefined) ||
    nameParts[0] ||
    "Employee";
  const lastName =
    (employee.lastName as string | undefined) ||
    nameParts.slice(1).join(" ") ||
    "";

  return {
    ...employee,
    companyId: employee.tenantId,
    id: employee.id,
    firstName,
    lastName,
    name: fullName || `${firstName} ${lastName}`.trim(),
  };
}

export function mapEmployees(employees: Record<string, unknown>[]) {
  return employees.map(mapEmployee);
}

/** Admin roles get all system permissions */
export function permissionsForRole(role: string): string[] {
  const normalized = role.toUpperCase();
  if (normalized === "ADMIN" || normalized === "SUPER_ADMIN") {
    return [
      "employees:view", "employees:create", "employees:edit", "employees:delete",
      "users:view", "users:manage",
      "attendance:view", "attendance:edit",
      "leaves:approve", "payroll:manage", "settings:manage",
    ];
  }
  if (normalized === "MANAGER") {
    return ["employees:view", "attendance:view", "attendance:edit", "leaves:approve"];
  }
  return ["attendance:view"];
}
