import { Request, Response, NextFunction } from 'express';
import { ShiftService } from './shift.service';
import { AuthRequest } from '../../src/middlewares/auth.middleware';

const shiftService = new ShiftService();

export class ShiftController {
  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // Extract tenantId from req (injected by middleware)
      const tenantId = req.tenantId; 
      
      // Pass both the body and the tenantId
      const shift = await shiftService.create(req.body, tenantId!);
      
      res.status(201).json(shift);
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // Extract tenantId from req (injected by middleware)
      const tenantId = req.tenantId;       
      const shiftId = req.params.id as string; 
      // Pass both the body and the tenantId
      const shift = await shiftService.update(shiftId, req.body, tenantId!);
      
      res.status(200).json(shift);
    } catch (error) {
      next(error);
    }
  }

  async getAll(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId;
      
      const shifts = await shiftService.getAll(tenantId as string);
      res.json(shifts);
    } catch (error) {
      next(error);
    }
  }

  async delete(req: AuthRequest, res: Response, next: NextFunction) {
      try {
        const tenantId = req.tenantId;
        const shiftId = req.params.id as string;

        await shiftService.delete(shiftId, tenantId!);

        res.status(204).send(); // 204 No Content is standard for successful deletes
      } catch (error) {
        next(error);
      }
    }

}
