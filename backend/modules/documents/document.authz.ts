import { prisma } from "../../src/services/prisma.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { requesterHasPermission } from "../../src/middlewares/rbac.middleware";
import type { Document as PrismaDocument } from "@prisma/client";
import {
  documentForbiddenError,
  documentNotFoundError,
  documentUnauthorizedError,
} from "./document.errors";
import type {
  DocumentAccessContext,
  DocumentEntityType,
} from "./document.types";

async function resolveLinkedEmployeeId(
  userId: string,
  tenantId: string,
): Promise<string | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, tenantId, isActive: true },
    select: { employeeId: true },
  });
  return user?.employeeId ?? null;
}

/**
 * Build a DocumentAccessContext from an authenticated request.
 * Controllers / route middleware attach this once per request.
 */
export async function resolveDocumentAccessContext(
  req: AuthRequest,
): Promise<DocumentAccessContext> {
  const tenantId = req.tenantId || req.user?.tenantId;
  const userId = req.user?.id;
  if (!tenantId || !userId) {
    throw documentUnauthorizedError();
  }

  const [
    canViewEmployees,
    canCreateEmployees,
    canEditEmployees,
    canViewPayroll,
    canCreatePayroll,
    canEditPayroll,
    linkedEmployeeId,
  ] = await Promise.all([
    requesterHasPermission(req, "employees", "view"),
    requesterHasPermission(req, "employees", "create"),
    requesterHasPermission(req, "employees", "edit"),
    requesterHasPermission(req, "payroll", "view"),
    requesterHasPermission(req, "payroll", "create"),
    requesterHasPermission(req, "payroll", "edit"),
    resolveLinkedEmployeeId(userId, tenantId),
  ]);

  return {
    userId,
    tenantId,
    linkedEmployeeId,
    canViewEmployees,
    canCreateEmployees,
    canEditEmployees,
    canViewPayroll,
    canCreatePayroll,
    canEditPayroll,
  };
}

/** Coarse gate: user may call document read/download APIs at all. */
export function hasDocumentApiAccess(actor: DocumentAccessContext): boolean {
  return (
    actor.canViewEmployees ||
    actor.canCreateEmployees ||
    actor.canEditEmployees ||
    actor.canViewPayroll ||
    actor.canCreatePayroll ||
    actor.canEditPayroll ||
    Boolean(actor.linkedEmployeeId)
  );
}

/** Coarse gate: user may call document upload APIs at all. */
export function hasDocumentUploadApiAccess(actor: DocumentAccessContext): boolean {
  return (
    actor.canCreateEmployees ||
    actor.canEditEmployees ||
    actor.canCreatePayroll ||
    actor.canEditPayroll ||
    Boolean(actor.linkedEmployeeId)
  );
}

/** Coarse gate: user may call document delete APIs at all. */
export function hasDocumentDeleteApiAccess(actor: DocumentAccessContext): boolean {
  return (
    actor.canEditEmployees ||
    actor.canEditPayroll ||
    Boolean(actor.linkedEmployeeId)
  );
}

/** Coarse gate: payroll document uploads (HR/payroll only — no self-service). */
export function hasPayrollDocumentUploadApiAccess(
  actor: DocumentAccessContext,
): boolean {
  return actor.canCreatePayroll || actor.canEditPayroll;
}

function isOwnEmployeeDocument(
  actor: DocumentAccessContext,
  entityId: string,
): boolean {
  return Boolean(actor.linkedEmployeeId && actor.linkedEmployeeId === entityId);
}

export function canViewDocument(
  actor: DocumentAccessContext,
  entityType: DocumentEntityType,
  entityId: string,
): boolean {
  if (entityType === "PAYROLL") {
    return actor.canViewPayroll || isOwnEmployeeDocument(actor, entityId);
  }

  // EMPLOYEE + ONBOARDING
  return actor.canViewEmployees || isOwnEmployeeDocument(actor, entityId);
}

export function canUploadDocument(
  actor: DocumentAccessContext,
  entityType: DocumentEntityType,
  entityId: string,
): boolean {
  if (entityType === "PAYROLL") {
    // Payroll uploads are HR/payroll staff only (not self-service for MVP).
    return actor.canCreatePayroll || actor.canEditPayroll;
  }

  return (
    actor.canCreateEmployees ||
    actor.canEditEmployees ||
    isOwnEmployeeDocument(actor, entityId)
  );
}

export function canDeleteDocument(
  actor: DocumentAccessContext,
  entityType: DocumentEntityType,
  entityId: string,
): boolean {
  if (entityType === "PAYROLL") {
    return actor.canEditPayroll;
  }

  return actor.canEditEmployees || isOwnEmployeeDocument(actor, entityId);
}

export function assertCanViewDocument(
  actor: DocumentAccessContext,
  entityType: DocumentEntityType,
  entityId: string,
): void {
  if (!canViewDocument(actor, entityType, entityId)) {
    throw documentForbiddenError();
  }
}

export function assertCanUploadDocument(
  actor: DocumentAccessContext,
  entityType: DocumentEntityType,
  entityId: string,
): void {
  if (!canUploadDocument(actor, entityType, entityId)) {
    throw documentForbiddenError(
      "Forbidden: You are not allowed to upload this document",
    );
  }
}

export function assertCanDeleteDocument(
  actor: DocumentAccessContext,
  entityType: DocumentEntityType,
  entityId: string,
): void {
  if (!canDeleteDocument(actor, entityType, entityId)) {
    throw documentForbiddenError(
      "Forbidden: You are not allowed to delete this document",
    );
  }
}

export function assertDocumentReadable(
  actor: DocumentAccessContext,
  document: PrismaDocument | null,
): asserts document is PrismaDocument {
  if (!document || document.tenantId !== actor.tenantId) {
    throw documentNotFoundError();
  }
  assertCanViewDocument(
    actor,
    document.entityType as DocumentEntityType,
    document.entityId,
  );
}
