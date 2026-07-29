import { NextFunction, Response } from "express";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import {
  hasDocumentApiAccess,
  hasDocumentDeleteApiAccess,
  hasDocumentUploadApiAccess,
  hasPayrollDocumentUploadApiAccess,
  resolveDocumentAccessContext,
} from "./document.authz";
import { documentForbiddenError } from "./document.errors";
import type { DocumentAccessContext } from "./document.types";

export type DocumentAuthRequest = AuthRequest & {
  documentActor?: DocumentAccessContext;
};

/**
 * Resolve RBAC + linked employee once and attach to the request.
 * Fine-grained checks still run inside DocumentService.
 */
export async function attachDocumentActor(
  req: DocumentAuthRequest,
  _res: Response,
  next: NextFunction,
) {
  try {
    req.documentActor = await resolveDocumentAccessContext(req);
    next();
  } catch (error) {
    next(error);
  }
}

function requireActor(
  req: DocumentAuthRequest,
): DocumentAccessContext {
  if (!req.documentActor) {
    throw documentForbiddenError("Document access context is missing");
  }
  return req.documentActor;
}

/** Authenticated users with HR/payroll perms or a linked employee profile. */
export async function requireDocumentApiAccess(
  req: DocumentAuthRequest,
  _res: Response,
  next: NextFunction,
) {
  try {
    const actor = requireActor(req);
    if (!hasDocumentApiAccess(actor)) {
      throw documentForbiddenError(
        "Forbidden: Missing permission to access documents",
      );
    }
    next();
  } catch (error) {
    next(error);
  }
}

export async function requireDocumentUploadApiAccess(
  req: DocumentAuthRequest,
  _res: Response,
  next: NextFunction,
) {
  try {
    const actor = requireActor(req);
    if (!hasDocumentUploadApiAccess(actor)) {
      throw documentForbiddenError(
        "Forbidden: Missing permission to upload documents",
      );
    }
    next();
  } catch (error) {
    next(error);
  }
}

export async function requireDocumentDeleteApiAccess(
  req: DocumentAuthRequest,
  _res: Response,
  next: NextFunction,
) {
  try {
    const actor = requireActor(req);
    if (!hasDocumentDeleteApiAccess(actor)) {
      throw documentForbiddenError(
        "Forbidden: Missing permission to delete documents",
      );
    }
    next();
  } catch (error) {
    next(error);
  }
}

/** Payroll uploads are HR/payroll staff only. */
export async function requirePayrollDocumentUploadApiAccess(
  req: DocumentAuthRequest,
  _res: Response,
  next: NextFunction,
) {
  try {
    const actor = requireActor(req);
    if (!hasPayrollDocumentUploadApiAccess(actor)) {
      throw documentForbiddenError(
        "Forbidden: Missing permission to upload payroll documents",
      );
    }
    next();
  } catch (error) {
    next(error);
  }
}
