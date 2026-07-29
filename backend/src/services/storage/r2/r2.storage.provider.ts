import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Readable } from "stream";
import logger from "../../../common/logger";
import type { R2StorageConfig } from "../storage.config";
import { mapProviderError, storageNotFoundError } from "../storage.errors";
import { assertValidStorageKey, sanitizeMetadataFileName } from "../storage.keys";
import type {
  IStorageProvider,
  StorageExistsResult,
  StorageSignedUrlOptions,
  StorageUploadParams,
  StorageUploadResult,
} from "../storage.types";

function isReadableStream(value: unknown): value is Readable {
  return Boolean(value && typeof (value as Readable).pipe === "function");
}

function normalizeMetadata(
  metadata?: Record<string, string>,
): Record<string, string> | undefined {
  if (!metadata) {
    return undefined;
  }

  const normalized: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(metadata)) {
    if (rawValue === undefined || rawValue === null) {
      continue;
    }
    const key = String(rawKey)
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .slice(0, 64);
    if (!key) {
      continue;
    }
    const value =
      key === "originalfilename" || key === "original-filename"
        ? sanitizeMetadataFileName(String(rawValue))
        : String(rawValue).slice(0, 1024);
    normalized[key] = value;
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}


export class R2StorageProvider implements IStorageProvider {
  readonly providerName = "r2";

  constructor(
    private readonly client: S3Client,
    private readonly config: R2StorageConfig,
  ) {}

  async upload(params: StorageUploadParams): Promise<StorageUploadResult> {
    assertValidStorageKey(params.key);

    try {
      const metadata = normalizeMetadata(params.metadata);
      const contentType = params.contentType || "application/octet-stream";

      if (isReadableStream(params.body)) {
        const upload = new Upload({
          client: this.client,
          params: {
            Bucket: this.config.bucketName,
            Key: params.key,
            Body: params.body,
            ContentType: contentType,
            Metadata: metadata,
          },
        });

        const result = await upload.done();

        logger.info("storage.upload.success", {
          provider: this.providerName,
          key: params.key,
          contentType,
        });

        return {
          key: params.key,
          etag: result.ETag,
          contentType,
          bucket: this.config.bucketName,
          provider: "r2",
        };
      }

      const body =
        typeof params.body === "string" ? Buffer.from(params.body) : params.body;

      const result = await this.client.send(
        new PutObjectCommand({
          Bucket: this.config.bucketName,
          Key: params.key,
          Body: body,
          ContentType: contentType,
          Metadata: metadata,
        }),
      );

      logger.info("storage.upload.success", {
        provider: this.providerName,
        key: params.key,
        contentType,
      });

      return {
        key: params.key,
        etag: result.ETag,
        contentType,
        bucket: this.config.bucketName,
        provider: "r2",
      };
    } catch (error) {
      logger.error("storage.upload.failed", {
        provider: this.providerName,
        key: params.key,
        message: error instanceof Error ? error.message : "unknown",
      });
      throw mapProviderError(error, "STORAGE_UPLOAD_FAILED", "Failed to upload object to storage", {
        key: params.key,
      });
    }
  }

  async getSignedDownloadUrl(
    key: string,
    options: StorageSignedUrlOptions = {},
  ): Promise<string> {
    assertValidStorageKey(key);
    const expiresIn = options.expiresInSeconds ?? this.config.signedUrlExpiresIn;

    try {
      const url = await getSignedUrl(
        this.client,
        new GetObjectCommand({
          Bucket: this.config.bucketName,
          Key: key,
        }),
        { expiresIn },
      );

      logger.info("storage.signed_download_url.success", {
        provider: this.providerName,
        key,
        expiresIn,
      });

      return url;
    } catch (error) {
      logger.error("storage.signed_download_url.failed", {
        provider: this.providerName,
        key,
        message: error instanceof Error ? error.message : "unknown",
      });
      throw mapProviderError(
        error,
        "STORAGE_SIGNED_URL_FAILED",
        "Failed to generate signed download URL",
        { key },
      );
    }
  }

  async getSignedUploadUrl(
    key: string,
    options: StorageSignedUrlOptions = {},
  ): Promise<string> {
    assertValidStorageKey(key);
    const expiresIn = options.expiresInSeconds ?? this.config.signedUrlExpiresIn;

    try {
      const url = await getSignedUrl(
        this.client,
        new PutObjectCommand({
          Bucket: this.config.bucketName,
          Key: key,
          ContentType: options.contentType || "application/octet-stream",
        }),
        { expiresIn },
      );

      logger.info("storage.signed_upload_url.success", {
        provider: this.providerName,
        key,
        expiresIn,
      });

      return url;
    } catch (error) {
      logger.error("storage.signed_upload_url.failed", {
        provider: this.providerName,
        key,
        message: error instanceof Error ? error.message : "unknown",
      });
      throw mapProviderError(
        error,
        "STORAGE_SIGNED_URL_FAILED",
        "Failed to generate signed upload URL",
        { key },
      );
    }
  }

  async delete(key: string): Promise<void> {
    assertValidStorageKey(key);

    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.config.bucketName,
          Key: key,
        }),
      );

      logger.info("storage.delete.success", {
        provider: this.providerName,
        key,
      });
    } catch (error) {
      logger.error("storage.delete.failed", {
        provider: this.providerName,
        key,
        message: error instanceof Error ? error.message : "unknown",
      });
      throw mapProviderError(error, "STORAGE_DELETE_FAILED", "Failed to delete storage object", {
        key,
      });
    }
  }

  async exists(key: string): Promise<StorageExistsResult> {
    assertValidStorageKey(key);

    try {
      const result = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.config.bucketName,
          Key: key,
        }),
      );

      return {
        exists: true,
        contentType: result.ContentType,
        contentLength: result.ContentLength,
        etag: result.ETag,
        lastModified: result.LastModified,
      };
    } catch (error) {
      const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === "NotFound" || err.$metadata?.httpStatusCode === 404) {
        return { exists: false };
      }

      logger.error("storage.exists.failed", {
        provider: this.providerName,
        key,
        message: error instanceof Error ? error.message : "unknown",
      });
      throw mapProviderError(
        error,
        "STORAGE_EXISTS_FAILED",
        "Failed to check whether storage object exists",
        { key },
      );
    }
  }

  async download(key: string): Promise<Buffer> {
    assertValidStorageKey(key);

    try {
      const result = await this.client.send(
        new GetObjectCommand({
          Bucket: this.config.bucketName,
          Key: key,
        }),
      );

      if (!result.Body) {
        throw storageNotFoundError(key);
      }

      const bytes = await result.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (error) {
      logger.error("storage.download.failed", {
        provider: this.providerName,
        key,
        message: error instanceof Error ? error.message : "unknown",
      });
      throw mapProviderError(
        error,
        "STORAGE_DOWNLOAD_FAILED",
        "Failed to download storage object",
        { key },
      );
    }
  }
}
