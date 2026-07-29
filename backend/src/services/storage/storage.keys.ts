import path from "path";
import { randomUUID } from "crypto";
import type { BuildStorageKeyParams } from "./storage.types";
import { storageInvalidKeyError } from "./storage.errors";

const UNSAFE_SEGMENT = /[^a-zA-Z0-9._-]+/g;
const MULTI_DOT = /\.{2,}/g;

/**
 * Sanitize a single path segment for use in object keys.
 * Does not allow path traversal or empty segments.
 */
export function sanitizeStorageSegment(value: string | number): string {
  const cleaned = String(value)
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean)
    .join("-")
    .replace(UNSAFE_SEGMENT, "-")
    .replace(MULTI_DOT, ".")
    .replace(/^-+|-+$/g, "");

  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw storageInvalidKeyError(`Invalid storage path segment: "${value}"`);
  }

  return cleaned.slice(0, 120);
}

/**
 * Derive a collision-resistant object filename from the original upload name.
 * Preserves a safe extension when present; never uses the raw original name as the key.
 */
export function generateUniqueFileName(originalFileName: string): string {
  const base = path.basename(String(originalFileName || "file"));
  const ext = path.extname(base).toLowerCase().replace(UNSAFE_SEGMENT, "");
  const safeExt = ext && ext.length <= 16 ? ext : "";
  return `${Date.now()}-${randomUUID()}${safeExt}`;
}

/**
 * Build a hierarchical storage key.
 *
 * Example:
 *   buildStorageKey({
 *     namespace: "employees",
 *     segments: [employeeId, "documents", documentType],
 *     originalFileName: file.originalname,
 *   })
 *   → employees/{employeeId}/documents/{documentType}/{uniqueFileName}
 */
export function buildStorageKey(params: BuildStorageKeyParams): string {
  const namespace = sanitizeStorageSegment(params.namespace);
  const parts = (params.segments ?? [])
    .filter((segment) => segment !== null && segment !== undefined && String(segment).trim() !== "")
    .map((segment) => sanitizeStorageSegment(segment as string | number));

  const uniqueName = generateUniqueFileName(params.originalFileName);
  const key = [namespace, ...parts, uniqueName].join("/");

  assertValidStorageKey(key);
  return key;
}

/**
 * Soft-sanitize an original filename for S3 object metadata (ASCII-leaning).
 */
export function sanitizeMetadataFileName(originalFileName: string): string {
  return String(originalFileName || "file")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/["\\]/g, "")
    .trim()
    .slice(0, 200) || "file";
}

export function assertValidStorageKey(key: string): void {
  const value = String(key || "").trim();
  if (!value) {
    throw storageInvalidKeyError("Storage key is required");
  }
  if (value.startsWith("/") || value.includes("\\") || value.includes("..")) {
    throw storageInvalidKeyError("Storage key must be a relative path without '..'");
  }
  if (value.length > 1024) {
    throw storageInvalidKeyError("Storage key exceeds maximum length");
  }
}
