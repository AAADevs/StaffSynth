// src/middlewares/auth.middleware.ts
import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import "multer";
import { prisma } from "../services/prisma.service";
import {
  hasActiveSuperAdminSession,
  isSuperAdminRole,
} from "../common/super-admin-session";
import { touchUserActivity } from "../common/user-activity";

export interface AuthRequest extends Request {
  user?: {
    id: string;
    tenantId: string;
    email: string;
    role: string;
  };
  tenantId?: string; // For the isolation middleware
  rbac?: {
    isElevated: boolean;
    permissions: string[];
    systemRole?: string | null;
  };
  file?: Express.Multer.File; 
}

export const authMiddleware = async (req: AuthRequest, res: Response, next: NextFunction) => {
  // 1. Check cookies first, then fallback to the Authorization header
  const token = req.cookies?.auth_token || req.headers.authorization?.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET as string) as {
      id: string;
      tenantId: string;
      email: string;
      role: string;
      v?: number;
      sid?: string;
    };

    const user = await prisma.user.findFirst({
      where: { id: decoded.id, isActive: true, deletedAt: null },
      select: {
        id: true,
        authTokenVersion: true,
        tenantId: true,
        role: true,
        activeSessionId: true,
        sessionExpiresAt: true,
      },
    });

    if (!user) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    // Never trust JWT tenant alone — must match the user's actual tenant in DB
    if (decoded.tenantId !== user.tenantId) {
      return res.status(401).json({ message: "Invalid tenant context" });
    }

    const tokenVersion = decoded.v ?? 0;
    if (tokenVersion !== user.authTokenVersion) {
      return res.status(401).json({ message: "Session expired. Please sign in again." });
    }

    if (isSuperAdminRole(user.role)) {
      if (
        !user.activeSessionId ||
        !decoded.sid ||
        decoded.sid !== user.activeSessionId
      ) {
        return res.status(401).json({
          message:
            "Your session is no longer active. Sign out on your other device or sign in again.",
          sessionInvalidated: true,
        });
      }

      if (
        user.sessionExpiresAt &&
        user.sessionExpiresAt <= new Date() &&
        !hasActiveSuperAdminSession(user)
      ) {
        await prisma.user.update({
          where: { id: user.id },
          data: { activeSessionId: null, sessionExpiresAt: null },
        });
        return res.status(401).json({ message: "Session expired. Please sign in again." });
      }
    }
    
    // Use DB tenant as source of truth for all downstream tenant-scoped queries
    req.user = {
      id: decoded.id,
      tenantId: user.tenantId,
      email: decoded.email,
      role: decoded.role,
    };

    req.tenantId = user.tenantId;

    touchUserActivity(user.id);

    next();
  } catch (error) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};
