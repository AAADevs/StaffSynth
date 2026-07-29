export type {
  BuildStorageKeyParams,
  IStorageProvider,
  StorageBody,
  StorageExistsResult,
  StorageSignedUrlOptions,
  StorageUploadParams,
  StorageUploadResult,
} from "./storage.types";

export {
  StorageError,
  isStorageError,
  storageConfigError,
  storageInvalidKeyError,
  storageNotFoundError,
} from "./storage.errors";

export {
  DEFAULT_SIGNED_URL_EXPIRES_IN,
  isR2StorageConfigured,
  loadR2StorageConfig,
  type R2StorageConfig,
} from "./storage.config";

export {
  assertValidStorageKey,
  buildStorageKey,
  generateUniqueFileName,
  sanitizeMetadataFileName,
  sanitizeStorageSegment,
} from "./storage.keys";

export {
  StorageService,
  createR2StorageService,
  getStorageService,
  resetStorageServiceForTests,
  storageService,
} from "./storage.service";

/** Provider export for advanced wiring / tests only — prefer StorageService in modules. */
export { R2StorageProvider } from "./r2/r2.storage.provider";
export { createR2Client } from "./r2/r2.client";
