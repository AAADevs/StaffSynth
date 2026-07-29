export type {
  DocumentAccessContext,
  DocumentDownloadResult,
  DocumentDto,
  DocumentEntityType,
  DocumentFileInput,
  DocumentType,
  DocumentUploadInput,
  EmployeeDocumentType,
  OnboardingDocumentType,
  PayrollDocumentType,
} from "./document.types";

export {
  DOCUMENT_ENTITY_TYPES,
  DOCUMENT_TYPES_BY_ENTITY,
  EMPLOYEE_DOCUMENT_TYPES,
  ONBOARDING_DOCUMENT_TYPES,
  PAYROLL_DOCUMENT_TYPES,
  STORAGE_NAMESPACE_BY_ENTITY,
} from "./document.types";

export {
  DocumentError,
  documentEntityNotFoundError,
  documentForbiddenError,
  documentNotFoundError,
  documentUnauthorizedError,
  documentValidationError,
} from "./document.errors";

export {
  DEFAULT_DOCUMENT_MAX_FILE_SIZE_BYTES,
  allowedMimeTypesForDocumentType,
  assertDocumentEntityType,
  assertDocumentFile,
  assertDocumentTypeForEntity,
  assertEntityId,
  getDocumentMaxFileSizeBytes,
  isDocumentEntityType,
  documentIdParamSchema,
  documentUploadBodySchema,
  employeeDocumentUploadBodySchema,
  employeeIdDocumentsParamSchema,
} from "./document.validation";

export {
  assertCanDeleteDocument,
  assertCanUploadDocument,
  assertCanViewDocument,
  assertDocumentReadable,
  canDeleteDocument,
  canUploadDocument,
  canViewDocument,
  hasDocumentApiAccess,
  hasDocumentDeleteApiAccess,
  hasDocumentUploadApiAccess,
  hasPayrollDocumentUploadApiAccess,
  resolveDocumentAccessContext,
} from "./document.authz";

export {
  attachDocumentActor,
  requireDocumentApiAccess,
  requireDocumentDeleteApiAccess,
  requireDocumentUploadApiAccess,
  requirePayrollDocumentUploadApiAccess,
} from "./document.middleware";

export { DocumentService, documentService } from "./document.service";
