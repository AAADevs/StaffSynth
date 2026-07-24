import { Response, NextFunction } from "express";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { assetService } from "./asset.service";

export class AssetController {
  async list(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const status = typeof req.query.status === "string" ? req.query.status : undefined;
      const category =
        typeof req.query.category === "string" ? req.query.category : undefined;
      res.json(await assetService.list(req.tenantId!, { status, category }));
    } catch (error) {
      next(error);
    }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const asset = await assetService.create(req.tenantId!, req.body);
      res.status(201).json(asset);
    } catch (error) {
      next(error);
    }
  }

  async listEmployeeAssignments(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employeeId = req.params.employeeId as string;
      res.json(await assetService.listEmployeeAssignments(req.tenantId!, employeeId));
    } catch (error) {
      next(error);
    }
  }
}
