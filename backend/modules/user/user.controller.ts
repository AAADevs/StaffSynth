import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { UserService } from "./user.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { isRequesterSuperAdmin } from "../../src/middlewares/rbac.middleware";
import { Role } from "@prisma/client";
import {
  clearAuthCookie,
  setAuthCookie,
} from "../../src/common/auth-token";
import { isSuperAdminRole } from "../../src/common/super-admin-session";
import { markUserLoggedOut } from "../../src/common/user-activity";

const userService = new UserService();

export class UserController {
  async register(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await userService.register(req.body);

      if ("otpRequired" in result && result.otpRequired) {
        return res.status(201).json({
          message: result.message,
          email: result.email,
          otpRequired: true,
          company: result.company,
        });
      }

      const { user } = result;
      const session = await userService.issueSessionForUser(user);
      setAuthCookie(res, session.token);

      res.status(201).json({
        message: "Account created successfully",
        user: session.user,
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
      const result = await userService.login(req.body);

      if ("emailVerificationRequired" in result && result.emailVerificationRequired) {
        clearAuthCookie(res);
        return res.json(result);
      }

      if (process.env.NODE_ENV === "production") {
        const email = String(req.body.email ?? "").trim().toLowerCase();
        try {
          const { prisma } = await import("../../src/services/prisma.service");
          const user = await prisma.user.findUnique({
            where: { email },
            select: { tenantId: true },
          });
          if (user?.tenantId) {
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
          }
        } catch {
          // Continue login if subscription check fails
        }
      }

      setAuthCookie(res, result.token);
      res.json({ user: result.user, message: "Signed in successfully" });
    } catch (err: any) {
      const status = err.statusCode || 401;
      return res.status(status).json({
        message: err.message,
        ...(status === 409 ? { alreadySignedInElsewhere: true } : {}),
      });
    }
  }

  async verifySignupOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { user, token } = await userService.verifySignupOtp(req.body);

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
          // Continue if subscription check fails
        }
      }

      setAuthCookie(res, token);
      res.json({ user, message: "Email verified. Welcome to StaffSynth!" });
    } catch (err: any) {
      const status = err.statusCode || 400;
      return res.status(status).json({
        message: err.message,
        ...(status === 409 ? { alreadySignedInElsewhere: true } : {}),
      });
    }
  }

  async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await userService.requestPasswordReset(req.body.email);
      res.json(result);
    } catch (err: any) {
      const status = err.statusCode || 400;
      return res.status(status).json({ message: err.message });
    }
  }

  async verifyResetOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await userService.verifyPasswordResetOtp(req.body);
      res.json(result);
    } catch (err: any) {
      const status = err.statusCode || 400;
      return res.status(status).json({ message: err.message });
    }
  }

  async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { user, token, message } = await userService.resetPassword(req.body);
      // Version bump invalidated all prior sessions; issue a fresh cookie for this device
      setAuthCookie(res, token);
      res.json({ user, message });
    } catch (err: any) {
      const status = err.statusCode || 400;
      return res.status(status).json({ message: err.message });
    }
  }

  async resendAuthOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await userService.resendAuthOtp(req.body);
      res.json(result);
    } catch (err: any) {
      const status = err.statusCode || 400;
      return res.status(status).json({ message: err.message });
    }
  }

  async changePassword(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const { user, token, message } = await userService.changePassword(userId, req.body);
      setAuthCookie(res, token);
      res.json({ user, message });
    } catch (err: any) {
      const status = err.statusCode || 400;
      return res.status(status).json({ message: err.message });
    }
  }

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const token = req.cookies?.auth_token;
      if (token) {
        try {
          const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET || "secret",
          ) as { id?: string; role?: string };

          if (decoded.id && isSuperAdminRole(decoded.role)) {
            await userService.clearSuperAdminSession(decoded.id);
          }
          if (decoded.id) {
            await markUserLoggedOut(decoded.id);
          }
        } catch {
          // Cookie may be expired or invalid; still clear it below.
        }
      }

      clearAuthCookie(res);
      return res.status(200).json({ message: "Logged out successfully" });
    } catch (err: any) {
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
