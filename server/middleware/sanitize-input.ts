// Input sanitization middleware
import { Request, Response, NextFunction } from "express";
import { sanitizeString, sanitizeObject, sanitizeEmail, sanitizeNumber, sanitizeInteger, sanitizeBoolean, sanitizeUrl } from "../utils/sanitize";

/**
 * Middleware to sanitize all request body inputs
 */
export function sanitizeRequestBody(req: Request, res: Response, next: NextFunction) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeObject(req.body);
  }
  next();
}

/**
 * Middleware to sanitize query parameters
 */
export function sanitizeQueryParams(req: Request, res: Response, next: NextFunction) {
  if (req.query && typeof req.query === 'object') {
    const sanitized: any = {};
    for (const [key, value] of Object.entries(req.query)) {
      if (typeof value === 'string') {
        sanitized[key] = sanitizeString(value);
      } else {
        sanitized[key] = value;
      }
    }
    req.query = sanitized;
  }
  next();
}

/**
 * Middleware to sanitize URL parameters
 */
export function sanitizeParams(req: Request, res: Response, next: NextFunction) {
  if (req.params && typeof req.params === 'object') {
    const sanitized: any = {};
    for (const [key, value] of Object.entries(req.params)) {
      if (typeof value === 'string') {
        sanitized[key] = sanitizeString(value);
      } else {
        sanitized[key] = value;
      }
    }
    req.params = sanitized;
  }
  next();
}

/**
 * Comprehensive sanitization middleware - applies all sanitizations
 */
export function sanitizeAll(req: Request, res: Response, next: NextFunction) {
  sanitizeRequestBody(req, res, () => {
    sanitizeQueryParams(req, res, () => {
      sanitizeParams(req, res, next);
    });
  });
}

