import { Response, NextFunction } from "express";
import { HolidayService } from "./holiday.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";

const holidayService = new HolidayService();

export class HolidayController {
  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const holiday = await holidayService.create(req.tenantId!, req.body);
      res.status(201).json(holiday);
    } catch (error) {
      next(error);
    }
  }

  async getAll(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const holidays = await holidayService.getAll(req.tenantId!);
      res.json(holidays);
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const holiday = await holidayService.update(req.tenantId!, req.params.id as string, req.body);
      res.json(holiday);
    } catch (error: any) {
      if (error.message === "Holiday not found") {
        return res.status(404).json({ error: error.message });
      }
      next(error);
    }
  }

  async delete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await holidayService.delete(req.tenantId!, req.params.id as string);
      res.json(result);
    } catch (error: any) {
      if (error.message === "Holiday not found") {
        return res.status(404).json({ error: error.message });
      }
      next(error);
    }
  }
}
