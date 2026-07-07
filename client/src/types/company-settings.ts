import type { Uuid } from "./common";
import type { DayOfWeek } from "./common";

export type DashboardComparisonPeriod = "yesterday" | "lastWeek" | "lastMonth";

export type WorkingDaysMap = Partial<Record<DayOfWeek, boolean>>;

/**
 * Company settings from `GET /api/settings/company`.
 * Shape follows `mapCompanySettings` in backend compat mapper.
 */
export interface CompanySettings {
  id?: Uuid;
  companyId?: Uuid;
  companyName: string;
  logoUrl?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  zipCode?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  taxId?: string | null;
  timezone?: string;
  defaultCurrency?: string;
  dashboardComparisonPeriod?: DashboardComparisonPeriod | string;
  allowedStaticIps?: string[];
  zktecoDevicePort?: number;
  duplicatePunchWindowMinutes?: number;
  maxShiftDurationHours?: number;
  minHoursForHalfDay?: number;
  minHoursForPresent?: number;
  defaultShiftStartTime?: string;
  defaultShiftEndTime?: string;
  workingDays?: WorkingDaysMap | Record<string, boolean> | null;
}
