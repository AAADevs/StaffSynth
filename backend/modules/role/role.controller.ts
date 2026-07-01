import { Response, NextFunction } from "express";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { isRequesterSuperAdmin } from "../../src/middlewares/rbac.middleware";
import { RoleService } from "./role.service";
import { Role } from "@prisma/client";

const roleService = new RoleService();

export class RoleController {
  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const role = await roleService.createRole(req.tenantId!, req.body);
      res.status(201).json(role);
    } catch (error) { next(error); }
  }

  async getAll(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const roles = await roleService.getTenantRoles(req.tenantId!);
      res.json(roles);
    } catch (error) { next(error); }
  }

  async assign(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { userId, roleId } = req.body;
      const user = await roleService.assignRoleToUser(req.tenantId!, userId, roleId);
      res.json(user);
    } catch (error) { next(error); }
  }

   
   async listAllAvailablePermissions(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const perms = await roleService.getAllPermissions();
      res.json(perms);
    } catch (error) { next(error); }
  }

  // GET /api/roles/:id/permissions
  async getPermissionsByRole(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const perms = await roleService.getRolePermissions(req.tenantId!, req.params.id as string);
      res.json(perms);
    } catch (error) { next(error); }
  }

  // PUT /api/roles/:id/permissions
  async updateRolePermissions(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { permissionIds } = req.body;
      const updated = await roleService.updateRolePermissions(req.tenantId!, req.params.id as string, permissionIds);
      res.json(updated);
    } catch (error) { next(error); }
  }

  // role.controller.ts

async delete(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    await roleService.deleteRole(req.tenantId!, id as string);
    
    res.status(200).json({ 
      success: true, 
      message: "Role deleted successfully" 
    });
  } catch (error) {
    next(error);
  }
}

// role.controller.ts

async update(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    const { name, description } = req.body;

    const updatedRole = await roleService.updateRole(req.tenantId!, id as string, { name, description });
    
    res.json({
      success: true,
      message: "Role updated successfully",
      role: updatedRole
    });
  } catch (error) {
    next(error);
  }
}

  async initializePermissions(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isRequesterSuperAdmin(req)) {
        return res.status(403).json({ error: "Forbidden: Super Admin access required" });
      }
      await roleService.initializePermissions();
      res.json({ success: true, message: "Permissions initialized successfully" });
    } catch (error) {
      next(error);
    }
  }

}
