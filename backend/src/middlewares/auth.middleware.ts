// src/middlewares/auth.middleware.ts
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import "multer";
import { prisma } from '../services/prisma.service';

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
    };

    const user = await prisma.user.findFirst({
      where: { id: decoded.id, isActive: true, deletedAt: null },
      select: { id: true, authTokenVersion: true, tenantId: true },
    });

    if (!user) {
      return res.status(401).json({ message: 'Invalid or expired token' });
    }

    const tokenVersion = decoded.v ?? 0;
    if (tokenVersion !== user.authTokenVersion) {
      return res.status(401).json({ message: 'Session expired. Please sign in again.' });
    }
    
    // 2. Attach the decoded token (which has your tenantId) to req.user
    req.user = {
      id: decoded.id,
      tenantId: decoded.tenantId,
      email: decoded.email,
      role: decoded.role,
    };

    req.tenantId = decoded.tenantId;

    
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};
