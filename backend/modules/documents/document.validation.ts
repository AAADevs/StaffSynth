import {
  DOCUMENT_ENTITY_TYPES,
  DOCUMENT_TYPES_BY_ENTITY,
  type DocumentEntityType,
  type DocumentFileInput,
} from "./document.types";
import { documentValidationError } from "./document.errors";
import { z } from "zod";

export const DEFAULT_DOCUMENT_MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

const DEFAULT_ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

const PROFILE_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export function getDocumentMaxFileSizeBytes(): number {
  const raw = process.env.DOCUMENT_MAX_FILE_SIZE_BYTES?.trim();
  if (!raw) {
    return DEFAULT_DOCUMENT_MAX_FILE_SIZE_BYTES;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_DOCUMENT_MAX_FILE_SIZE_BYTES;
  }
  return parsed;
}

export function isDocumentEntityType(value: unknown): value is DocumentEntityType {
  return (
    typeof value === "string" &&
    (DOCUMENT_ENTITY_TYPES as readonly string[]).includes(value)
  );
}

export function assertDocumentEntityType(value: unknown): DocumentEntityType {
  if (!isDocumentEntityType(value)) {
    throw documentValidationError(
      `Invalid entityType. Expected one of: ${DOCUMENT_ENTITY_TYPES.join(", ")}`,
    );
  }
  return value;
}

export function assertDocumentTypeForEntity(
  entityType: DocumentEntityType,
  documentType: unknown,
): string {
  if (typeof documentType !== "string" || !documentType.trim()) {
    throw documentValidationError("documentType is required");
  }

  const normalized = documentType.trim().toUpperCase();
  const allowed = DOCUMENT_TYPES_BY_ENTITY[entityType];
  if (!(allowed as readonly string[]).includes(normalized)) {
    throw documentValidationError(
      `Invalid documentType "${documentType}" for entityType ${entityType}. Expected one of: ${allowed.join(", ")}`,
      { entityType, documentType },
    );
  }
  return normalized;
}

export function allowedMimeTypesForDocumentType(documentType: string): readonly string[] {
  if (documentType === "PROFILE_PHOTO") {
    return PROFILE_PHOTO_MIME_TYPES;
  }
  return DEFAULT_ALLOWED_MIME_TYPES;
}

export function assertDocumentFile(
  file: DocumentFileInput | null | undefined,
  documentType: string,
): DocumentFileInput {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw documentValidationError("File is required");
  }

  const maxBytes = getDocumentMaxFileSizeBytes();
  const size = file.size > 0 ? file.size : file.buffer.length;
  if (size > maxBytes) {
    throw documentValidationError(
      `File exceeds maximum size of ${maxBytes} bytes`,
      { maxBytes, size },
    );
  }

  const mimeType = String(file.mimeType || "").trim().toLowerCase();
  if (!mimeType) {
    throw documentValidationError("File MIME type is required");
  }

  const allowed = allowedMimeTypesForDocumentType(documentType);
  if (!(allowed as readonly string[]).includes(mimeType)) {
    throw documentValidationError(
      `Unsupported file type "${mimeType}". Allowed: ${allowed.join(", ")}`,
      { mimeType, documentType },
    );
  }

  const originalFileName = String(file.originalFileName || "").trim();
  if (!originalFileName) {
    throw documentValidationError("Original file name is required");
  }

  return {
    buffer: file.buffer,
    originalFileName,
    mimeType,
    size,
  };
}

export function assertEntityId(entityId: unknown): string {
  if (typeof entityId !== "string" || !entityId.trim()) {
    throw documentValidationError("entityId is required");
  }
  return entityId.trim();
}

export const documentIdParamSchema = z.object({
  id: z.string().uuid("Invalid document ID format"),
});

export const documentUploadBodySchema = z.object({
  entityType: z.enum(DOCUMENT_ENTITY_TYPES),
  entityId: z.string().uuid("Invalid entity ID format"),
  documentType: z.string().trim().min(1, "documentType is required").max(80),
});


export const employeeDocumentUploadBodySchema = z.object({
  documentType: z.string().trim().min(1, "documentType is required").max(80),
});

export const employeeIdDocumentsParamSchema = z.object({
  employeeId: z.string().uuid("Invalid employee ID format"),
});
