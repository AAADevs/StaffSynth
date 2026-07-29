import type { Readable } from "stream";

export type StorageBody = Buffer | Uint8Array | Readable | string;

export interface StorageUploadParams {
  key: string;
  body: StorageBody;
  contentType?: string;
  metadata?: Record<string, string>;
}

export interface StorageUploadResult {
  key: string;
  etag?: string;
  contentType?: string;
  bucket: string;
  provider: "r2";
}

export interface StorageSignedUrlOptions {
  expiresInSeconds?: number;
  contentType?: string;
}

export interface StorageExistsResult {
  exists: boolean;
  contentType?: string;
  contentLength?: number;
  etag?: string;
  lastModified?: Date;
}

/**
 * Low-level provider contract implemented by R2 (and future providers).
 */
export interface IStorageProvider {
  readonly providerName: string;
  upload(params: StorageUploadParams): Promise<StorageUploadResult>;
  getSignedDownloadUrl(key: string, options?: StorageSignedUrlOptions): Promise<string>;
  getSignedUploadUrl(key: string, options?: StorageSignedUrlOptions): Promise<string>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<StorageExistsResult>;
  download(key: string): Promise<Buffer>;
}

/**
 * Helpers for building hierarchical object keys from business modules.
 */
export interface BuildStorageKeyParams {
  namespace: string;
  segments?: Array<string | number | null | undefined>;
  originalFileName: string;
}
