// modules/tenant/tenant-setting.controller.ts

import { getTimezoneOffset } from "date-fns-tz";
import { Response, NextFunction } from "express";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { TenantSettingService } from "./tenant-setting.service";
import { AttendanceService } from "../attendance/attendance.service";

const settingService = new TenantSettingService();
const attendanceService = new AttendanceService();

export class TenantSettingController {
  async getSettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const settings = await settingService.getByTenantId(tenantId);
      res.status(200).json(settings);
    } catch (error) {
      next(error);
    }
  }

  // async updateSettings(req: AuthRequest, res: Response, next: NextFunction) {
  //   try {
  //     const tenantId = req.tenantId!;
  //     // Note: In production, validate req.body with a Zod schema first
  //     const settings = await settingService.updateSettings(tenantId, req.body);
  //     res.status(200).json(settings);
  //   } catch (error) {
  //     next(error);
  //   }
  // }

  async updateSettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const newSettings = req.body;
      const currentSettings = await settingService.getByTenantId(tenantId);

      const oldTz = currentSettings?.timezone || "UTC";
      const newTz = newSettings.timezone;

      const updated = await settingService.updateSettings(
        tenantId,
        newSettings,
      );

      if (newTz && newTz !== oldTz) {
        // 1. Calculate the hour difference between timezones
        const date = new Date();
        const oldOffset = getTimezoneOffset(oldTz, date);
        const newOffset = getTimezoneOffset(newTz, date);
        const hourDifference = (newOffset - oldOffset) / (1000 * 60 * 60);

        // 2. Perform Bulk Repair on Attendance table
        if (hourDifference !== 0) {
          await attendanceService.repairAttendanceTimezone(
            tenantId,
            hourDifference,
          );
        }

        // 3. Sync Hardware Clocks (from previous step)
        // zkService.syncAllDevicesTime(tenantId);
      }

      res.json(updated);
    } catch (error) {
      next(error);
    }
  }

  async uploadLogo(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      if (!req.file) return res.status(400).json({ message: "No file" });

      // Store a path that works for the web
      const logoUrl = `/uploads/tenants/${tenantId}/logo/${req.file.filename}`;

      const updated = await settingService.updateSettings(tenantId, {
        logoUrl,
      });

      res.json(updated);
    } catch (error) {
      next(error);
    }
  }
}
