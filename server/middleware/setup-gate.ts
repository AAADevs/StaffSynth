/**
 * Setup Gate Middleware
 * Blocks all non-setup routes until the company onboarding wizard is completed.
 * This ensures every tenant has configured their policies before using the system.
 */

import { Request, Response, NextFunction } from 'express';
import { companyService } from '../modules/companies/service';

// Paths that are always accessible regardless of setup status
const ALLOWED_PATHS = [
  '/api/auth',
  '/api/onboarding',
  '/api/status',
  '/api/subscription',
  '/api/settings/company', // Allow settings updates during onboarding
];

export async function requireSetupComplete(
  req: Request & { user?: any },
  res: Response,
  next: NextFunction
): Promise<void> {
  // Skip if not authenticated (other middleware handles auth)
  if (!req.user?.companyId) {
    return next();
  }

  // Allow onboarding and auth routes unconditionally
  const isAllowed = ALLOWED_PATHS.some(path => req.path.startsWith(path));
  if (isAllowed) {
    return next();
  }

  try {
    const company = await companyService.findById(req.user.companyId);

    // If setup is not completed, block the request
    if (company && !company.setupCompleted) {
      res.status(403).json({
        error: 'SETUP_REQUIRED',
        message: 'Company setup is not complete. Please complete the onboarding wizard before using the system.',
        redirect: '/onboarding',
        setupStep: company.setupStep ?? 0,
      });
      return;
    }

    next();
  } catch (err: any) {
    // On error, allow the request through (fail open to avoid locking out admins on DB errors)
    console.error('[setup-gate] Error checking setup status:', err?.message);
    next();
  }
}
