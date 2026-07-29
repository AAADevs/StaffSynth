/**
 * Storage errors follow the project's statusCode-on-Error pattern
 * so the global errorHandler can map them to HTTP responses.
 */

export type StorageErrorCode =
  | "STORAGE_CONFIG_INVALID"
  | "STORAGE_UPLOAD_FAILED"
  | "STORAGE_DOWNLOAD_FAILED"
  | "STORAGE_SIGNED_URL_FAILED"
  | "STORAGE_DELETE_FAILED"
  | "STORAGE_NOT_FOUND"
  | "STORAGE_EXISTS_FAILED"
  | "STORAGE_AUTH_FAILED"
  | "STORAGE_INVALID_KEY";

export class StorageError extends Error {
  statusCode: number;
  code: StorageErrorCode;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode: number,
    code: StorageErrorCode,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "StorageError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function isStorageError(error: unknown): error is StorageError {
  return error instanceof StorageError;
}

export function storageConfigError(message: string): StorageError {
  return new StorageError(message, 500, "STORAGE_CONFIG_INVALID");
}

export function storageNotFoundError(key: string): StorageError {
  return new StorageError("Storage object not found", 404, "STORAGE_NOT_FOUND", { key });
}

export function storageInvalidKeyError(message = "Invalid storage key"): StorageError {
  return new StorageError(message, 400, "STORAGE_INVALID_KEY");
}

export function mapProviderError(
  error: unknown,
  fallbackCode: StorageErrorCode,
  fallbackMessage: string,
  context?: Record<string, unknown>,
): StorageError {
  if (isStorageError(error)) {
    return error;
  }

  const err = error as {
    name?: string;
    message?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };

  const awsCode = err.Code || err.name || "";
  const statusFromAws = err.$metadata?.httpStatusCode;

  if (
    awsCode === "NoSuchKey" ||
    awsCode === "NotFound" ||
    awsCode === "404" ||
    statusFromAws === 404
  ) {
    return storageNotFoundError(String(context?.key ?? ""));
  }

  if (
    awsCode === "InvalidAccessKeyId" ||
    awsCode === "SignatureDoesNotMatch" ||
    awsCode === "AccessDenied" ||
    awsCode === "InvalidToken" ||
    statusFromAws === 403
  ) {
    return new StorageError(
      "Object storage authentication failed",
      502,
      "STORAGE_AUTH_FAILED",
      context,
    );
  }

  return new StorageError(fallbackMessage, 502, fallbackCode, {
    ...context,
    providerErrorName: awsCode || undefined,
  });
}
