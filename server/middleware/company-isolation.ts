import { Request, Response, NextFunction } from "express";

// Extend Express Request to include companyId
declare global {
  namespace Express {
    interface Request {
      companyId?: string;
    }
  }
}

/**
 * Middleware to extract companyId from authenticated user
 * This ensures all subsequent operations are scoped to the user's company
 */
export function requireCompany(req: any, res: Response, next: NextFunction) {
  const user = req.user;
  
  if (!user) {
    return res.status(401).json({ error: "Authentication required" });
  }

  if (!user.companyId) {
    return res.status(403).json({ error: "User must be associated with a company" });
  }

  req.companyId = user.companyId;
  next();
}

/**
 * Optional middleware - sets companyId if user has one, but doesn't require it
 * Useful for routes that work with or without company context
 */
export function optionalCompany(req: any, res: Response, next: NextFunction) {
  const user = req.user;
  if (user?.companyId) {
    req.companyId = user.companyId;
  }
  next();
}

