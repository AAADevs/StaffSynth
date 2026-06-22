import { Response, NextFunction } from "express";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { onboardingService } from "./onboarding.service";

export class OnboardingController {
  async getStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await onboardingService.getStatus(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  async saveStep(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const stepNum = parseInt(String(req.params.stepNum), 10);
      res.json(
        await onboardingService.saveStep(req.tenantId!, stepNum, req.body ?? {}),
      );
    } catch (error) {
      next(error);
    }
  }

  async complete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await onboardingService.complete(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  async getHolidayPresets(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const country = String(req.query.country || "PK");
      const year =
        parseInt(String(req.query.year), 10) || new Date().getFullYear();
      res.json(onboardingService.getHolidayPresets(country, year));
    } catch (error) {
      next(error);
    }
  }
}
