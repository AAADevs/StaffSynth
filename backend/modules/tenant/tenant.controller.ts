// modules/tenant/tenant-setting.controller.ts

import { Response, NextFunction } from "express";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { TenantSettingService } from "./tenant-setting.service";

const settingService = new TenantSettingService();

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
      const updated = await settingService.updateSettings(tenantId, req.body);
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
