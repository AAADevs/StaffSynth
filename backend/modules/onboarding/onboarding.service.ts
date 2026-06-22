import { prisma } from "../../src/services/prisma.service";
import { LeaveService } from "../leave/leave.service";
import { TenantSettingService } from "../tenant/tenant-setting.service";
import { HolidayService } from "../holiday/holiday.service";

const leaveService = new LeaveService();
const settingService = new TenantSettingService();
const holidayService = new HolidayService();

const HOLIDAY_PRESETS: Record<
  string,
  Array<{ name: string; month: number; day: number }>
> = {
  PK: [
    { name: "Kashmir Day", month: 2, day: 5 },
    { name: "Pakistan Day", month: 3, day: 23 },
    { name: "Labour Day", month: 5, day: 1 },
    { name: "Independence Day", month: 8, day: 14 },
    { name: "Iqbal Day", month: 11, day: 9 },
    { name: "Quaid-e-Azam Day", month: 12, day: 25 },
  ],
  US: [
    { name: "New Year's Day", month: 1, day: 1 },
    { name: "Independence Day", month: 7, day: 4 },
    { name: "Veterans Day", month: 11, day: 11 },
    { name: "Christmas Day", month: 12, day: 25 },
  ],
  AE: [
    { name: "New Year's Day", month: 1, day: 1 },
    { name: "Commemoration Day", month: 11, day: 30 },
    { name: "National Day", month: 12, day: 2 },
    { name: "National Day Holiday", month: 12, day: 3 },
  ],
  GB: [
    { name: "New Year's Day", month: 1, day: 1 },
    { name: "Christmas Day", month: 12, day: 25 },
    { name: "Boxing Day", month: 12, day: 26 },
  ],
  IN: [
    { name: "Republic Day", month: 1, day: 26 },
    { name: "Independence Day", month: 8, day: 15 },
    { name: "Gandhi Jayanti", month: 10, day: 2 },
  ],
  SA: [
    { name: "Founding Day", month: 2, day: 22 },
    { name: "National Day", month: 9, day: 23 },
  ],
};

export class OnboardingService {
  async getStatus(tenantId: string) {
    const [tenant, settings, leaveTypes] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId } }),
      settingService.getByTenantId(tenantId),
      leaveService.getLeavePolicies(tenantId),
    ]);

    if (!tenant) throw new Error("Tenant not found");

    return {
      setupCompleted: tenant.setupCompleted ?? false,
      setupStep: tenant.setupStep ?? 0,
      hasSettings: !!settings,
      hasLeaveTypes: leaveTypes.length > 0,
      company: {
        name: tenant.name,
        setupCompleted: tenant.setupCompleted,
        setupStep: tenant.setupStep,
      },
    };
  }

  async saveStep(tenantId: string, stepNum: number, body: Record<string, unknown>) {
    if (stepNum < 0 || stepNum > 6) {
      throw new Error("Invalid step number (0-6)");
    }

    switch (stepNum) {
      case 0:
      case 2:
      case 4:
      case 6:
        if (Object.keys(body).length > 0) {
          await settingService.updateSettings(tenantId, body);
        }
        break;
      case 3:
        if (Array.isArray(body.leaveTypes)) {
          for (const lt of body.leaveTypes as Array<Record<string, unknown>>) {
            if (lt.id) {
              await leaveService.updateLeavePolicy(
                String(lt.id),
                tenantId,
                lt,
              );
            } else {
              await leaveService.createLeavePolicy(tenantId, lt);
            }
          }
        }
        break;
      case 5:
        if (Array.isArray(body.holidays)) {
          for (const h of body.holidays as Array<Record<string, unknown>>) {
            if (h.date && h.name) {
              const holidayDate = new Date(String(h.date));
              await holidayService.create(tenantId, {
                name: String(h.name),
                startDate: holidayDate,
                endDate: holidayDate,
                isRecurring: Boolean(h.isRecurring ?? false),
              });
            }
          }
        }
        break;
      default:
        break;
    }

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    const currentStep = tenant?.setupStep ?? 0;
    if (stepNum >= currentStep) {
      await prisma.tenant.update({
        where: { id: tenantId },
        data: { setupStep: stepNum + 1 },
      });
    }

    return { success: true, step: stepNum, nextStep: stepNum + 1 };
  }

  async complete(tenantId: string) {
    await leaveService.initializeDefaultLeaveTypes(tenantId);

    const tenant = await prisma.tenant.update({
      where: { id: tenantId },
      data: { setupCompleted: true, setupStep: 7 },
    });

    return { success: true, redirect: "/dashboard", tenant };
  }

  getHolidayPresets(country: string, year: number) {
    const presets = HOLIDAY_PRESETS[country.toUpperCase()] ?? HOLIDAY_PRESETS.PK;
    return presets.map((p) => ({
      name: p.name,
      date: `${year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`,
      month: p.month,
      day: p.day,
    }));
  }
}

export const onboardingService = new OnboardingService();
