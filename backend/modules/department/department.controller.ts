import { Response, NextFunction } from 'express';
import { DepartmentService } from './department.service';
import { AuthRequest } from '../../src/middlewares/auth.middleware'; // Use your custom interface

const departmentService = new DepartmentService();

export class DepartmentController {
  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // 1. Get tenantId from the request (injected by middleware)
      const tenantId = req.tenantId; 
      
      // 2. Pass both body and tenantId to the service
      const department = await departmentService.create(req.body, tenantId!);
      
      res.status(201).json(department);
    } catch (error) {
      next(error);
    }
  }

  async getAll(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // 3. Automatically filter by the logged-in user's tenantId
      const tenantId = req.tenantId;
      
      const departments = await departmentService.getAll(tenantId!);
      res.json(departments);
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId;
      const departmentId = req.params.id as string;

      const department = await departmentService.update(
        departmentId,
        req.body,
        tenantId!,
      );

      res.json(department);
    } catch (error) {
      next(error);
    }
  }

  async delete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId;
      const departmentId = req.params.id as string;

      const department = await departmentService.disable(departmentId, tenantId!);

      res.json({ success: true, department });
    } catch (error) {
      next(error);
    }
  }
}
