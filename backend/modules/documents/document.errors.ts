export type DocumentErrorCode =
  | "DOCUMENT_NOT_FOUND"
  | "DOCUMENT_FORBIDDEN"
  | "DOCUMENT_VALIDATION"
  | "DOCUMENT_ENTITY_NOT_FOUND"
  | "DOCUMENT_UPLOAD_FAILED"
  | "DOCUMENT_DELETE_FAILED";

export class DocumentError extends Error {
  statusCode: number;
  code: DocumentErrorCode;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode: number,
    code: DocumentErrorCode,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "DocumentError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function documentNotFoundError(): DocumentError {
  return new DocumentError("Document not found", 404, "DOCUMENT_NOT_FOUND");
}

export function documentUnauthorizedError(
  message = "Unauthorized",
): DocumentError {
  return new DocumentError(message, 401, "DOCUMENT_FORBIDDEN");
}

export function documentForbiddenError(
  message = "Forbidden: You are not allowed to access this document",
): DocumentError {
  return new DocumentError(message, 403, "DOCUMENT_FORBIDDEN");
}

export function documentValidationError(
  message: string,
  details?: Record<string, unknown>,
): DocumentError {
  return new DocumentError(message, 400, "DOCUMENT_VALIDATION", details);
}

export function documentEntityNotFoundError(
  message = "Related entity not found",
): DocumentError {
  return new DocumentError(message, 404, "DOCUMENT_ENTITY_NOT_FOUND");
}
