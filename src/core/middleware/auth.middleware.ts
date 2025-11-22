// Authentication middleware
import type { Request, Response, NextFunction } from "express";
import { UnauthorizedError } from "../errors";

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    workspaceId?: string;
    claims?: {
      sub: string;
      email: string;
      first_name?: string;
      last_name?: string;
    };
  };
}

export function isAuthenticated(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.user) {
    throw new UnauthorizedError("Authentication required");
  }
  next();
}

export function requireWorkspace(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.user?.workspaceId) {
    throw new UnauthorizedError("Workspace access required");
  }
  next();
}

