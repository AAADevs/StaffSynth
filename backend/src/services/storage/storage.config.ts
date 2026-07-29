import { storageConfigError } from "./storage.errors";

export interface R2StorageConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  /** Cloudflare R2 S3-compatible endpoint. */
  endpoint: string;
  /** Default presigned URL lifetime in seconds. */
  signedUrlExpiresIn: number;
}

const DEFAULT_SIGNED_URL_EXPIRES_IN = 300;

function readRequired(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw storageConfigError(
      `Missing required environment variable: ${name}. Configure Cloudflare R2 credentials in the backend environment.`,
    );
  }
  return value;
}

function parseSignedUrlExpiresIn(): number {
  const raw = process.env.STORAGE_SIGNED_URL_EXPIRES_IN?.trim();
  if (!raw) {
    return DEFAULT_SIGNED_URL_EXPIRES_IN;
  }

  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw storageConfigError(
      "STORAGE_SIGNED_URL_EXPIRES_IN must be a positive integer (seconds).",
    );
  }
  return parsed;
}

export function loadR2StorageConfig(): R2StorageConfig {
  const accountId = readRequired("R2_ACCOUNT_ID");
  const accessKeyId = readRequired("R2_ACCESS_KEY_ID");
  const secretAccessKey = readRequired("R2_SECRET_ACCESS_KEY");
  const bucketName = readRequired("R2_BUCKET_NAME");

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    signedUrlExpiresIn: parseSignedUrlExpiresIn(),
  };
}

export function isR2StorageConfigured(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim() &&
      process.env.R2_BUCKET_NAME?.trim(),
  );
}

export { DEFAULT_SIGNED_URL_EXPIRES_IN };
