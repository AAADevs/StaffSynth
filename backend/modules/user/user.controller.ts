import { Request, Response, NextFunction } from "express";
import { UserService } from "./user.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { isRequesterSuperAdmin } from "../../src/middlewares/rbac.middleware";
import jwt from "jsonwebtoken";
import { Role } from "@prisma/client";

const userService = new UserService();

export class UserController {
  async register(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await userService.register(req.body);
      const { user } = result;

      // 1. Generate the token (re-use your JWT logic)
      const token = jwt.sign(
        {
          id: user.id,
          tenantId: user.tenantId,
          email: user.email,
          role: user.role,
        },
        process.env.JWT_SECRET || "secret",
        { expiresIn: "30d" },
      );

      // 2. Set the HttpOnly cookie
      res.cookie("auth_token", token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      });

      // 3. Return user data
      res.status(201).json({
        message: "Account created successfully",
        user,
      });
    } catch (error) {
      next(error);
    }
  }

  async createMember(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const requestedRole = String(req.body.role ?? "USER").toUpperCase();

      if (
        (requestedRole === Role.ADMIN || requestedRole === Role.SUPER_ADMIN) &&
        !isRequesterSuperAdmin(req)
      ) {
        return res
          .status(403)
          .json({ message: "Forbidden: Only super admins can assign admin roles" });
      }

      const user = await userService.createInternalUser(tenantId, req.body);
      res.status(user.alreadyExisted ? 200 : 201).json(user);
    } catch (error) {
      next(error);
    }
  }

  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { user, token } = await userService.login(req.body);

      if (process.env.NODE_ENV === "production" && user.tenantId) {
        try {
          const { subscriptionService } = await import(
            "../subscriptions/subscription.service"
          );
          const subscriptionStatus =
            await subscriptionService.checkSubscriptionStatus(user.tenantId);
          if (!subscriptionStatus.isActive) {
            return res.status(402).json({
              message: "Subscription expired",
              subscriptionExpired: true,
              subscription: subscriptionStatus.subscription,
            });
          }
        } catch {
          // Continue login if subscription check fails
        }
      }

      res.cookie("auth_token", token, {
        httpOnly: true, // Prevents JS access (XSS protection)
        secure: process.env.NODE_ENV === "production", // Only over HTTPS in prod
        sameSite: "lax", // CSRF protection
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      });

      // Send user data back, but token is now in the cookie
      res.json({ user });
    } catch (err:any) {
      return res.status(404).json({ message: err.message });
      }
  }

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
    // Clear the cookie by name
    res.clearCookie("auth_token", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/", // Ensure the path matches where the cookie was set
    });

    return res.status(200).json({ message: "Logged out successfully" });
  } catch(err:any) {
    return res.status(404).json({ message: err.message });
  }
  }

  async getUsers(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // Assuming your auth middleware puts the user/tenant info in req.user
      // const tenantId = (req as any).user?.tenantId;
      const tenantId = req.tenantId;

      if (!tenantId) {
        return res
          .status(401)
          .json({ message: "Unauthorized: No tenant context" });
      }

      const users = await userService.getAllByTenant(tenantId);
      res.json(users);
    } catch (error) {
      next(error);
    }
  }

  async getUser(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res
          .status(401)
          .json({ message: "Unauthorized: No user context" });
      }
      const user = await userService.getById(userId);
      res.json(user);
    } catch (error) {
      next(error);
    }
  }

  async sendInvitation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const tenantId = req.tenantId as string;

      const inviteDetails = await userService.sendInvitationEmail(tenantId, id);

      res.status(200).json({
        success: true,
        message: `Invitation sent to ${inviteDetails.email}`,
        setupUrl: inviteDetails.setupUrl,
      });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  async verifyInvitation(req: Request, res: Response, next: NextFunction) {
    try {
      const token = req.params.token as string;
      const user = await userService.verifyInvitation(token);
      res.json(user);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  }

  // modules/user/user.controller.ts
  async getUserRoles(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const roles = await userService.getUserRoles(id);
      res.json(roles);
    } catch (error) {
      next(error);
    }
  }

  async updateUser(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { email, firstName, lastName, role, employeeId } = req.body;

      // 1. Detect if the 'role' string is a UUID (Custom Role) or an Enum (System Role)
      const isCustomRole =
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
          role,
        );

      const updateData: any = {
        email,
        firstName,
        lastName,
      };

      if (employeeId !== undefined) {
        updateData.employeeId = employeeId;
      }

      if (isCustomRole) {
        // It's a Custom Role ID from your RoleDefinition table
        updateData.customRoleId = role;
      } else if (role !== undefined) {
        const requestedRole = String(role ?? "").toUpperCase();
        if (
          (requestedRole === Role.ADMIN || requestedRole === Role.SUPER_ADMIN) &&
          !isRequesterSuperAdmin(req)
        ) {
          return res.status(403).json({ message: "Forbidden: Only super admins can assign admin roles" });
        }

        // It's a System Enum like "SUPER_ADMIN" or "ADMIN"
        updateData.role = requestedRole;
        updateData.customRoleId = null; // Clear custom role if assigning a system level
      }

      const user = await userService.update(req.tenantId!, id as string, updateData);
      res.json(user);
    } catch (error) {
      next(error);
    }
  }

  async removeUserRole(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;

      if (req.user?.id === id) {
        return res.status(400).json({ message: "You cannot remove your own role" });
      }

      const user = await userService.removeUserRole(req.tenantId!, id, req.rbac?.systemRole as Role | undefined);
      res.json(user);
    } catch (error) {
      next(error);
    }
  }

  // modules/user/user.controller.ts
async deleteUser(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    const currentUser = req.user;

    if (!currentUser) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    // Prevent self-deletion if preferred
    if (currentUser.id === id) {
      return res.status(400).json({ message: "You cannot delete your own account" });
    }

    await userService.softDelete(req.tenantId!, id as string );
    res.json({ success: true, message: "User deleted successfully" });
  } catch (error) {
    next(error);
  }
}

}
