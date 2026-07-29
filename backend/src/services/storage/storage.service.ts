import { isR2StorageConfigured, loadR2StorageConfig } from "./storage.config";
import { storageConfigError } from "./storage.errors";
import { createR2Client } from "./r2/r2.client";
import { R2StorageProvider } from "./r2/r2.storage.provider";
import type {
  IStorageProvider,
  StorageExistsResult,
  StorageSignedUrlOptions,
  StorageUploadParams,
  StorageUploadResult,
} from "./storage.types";

export class StorageService {
  constructor(private readonly provider: IStorageProvider) {}

  get providerName(): string {
    return this.provider.providerName;
  }

  upload(params: StorageUploadParams): Promise<StorageUploadResult> {
    return this.provider.upload(params);
  }

  getSignedDownloadUrl(key: string, options?: StorageSignedUrlOptions): Promise<string> {
    return this.provider.getSignedDownloadUrl(key, options);
  }

  getSignedUploadUrl(key: string, options?: StorageSignedUrlOptions): Promise<string> {
    return this.provider.getSignedUploadUrl(key, options);
  }

  delete(key: string): Promise<void> {
    return this.provider.delete(key);
  }

  exists(key: string): Promise<StorageExistsResult> {
    return this.provider.exists(key);
  }

  download(key: string): Promise<Buffer> {
    return this.provider.download(key);
  }
}

let defaultInstance: StorageService | null = null;

/**
 * Creates a StorageService backed by Cloudflare R2 using current env config.
 */
export function createR2StorageService(): StorageService {
  const config = loadR2StorageConfig();
  const client = createR2Client(config);
  return new StorageService(new R2StorageProvider(client, config));
}

export function getStorageService(): StorageService {
  if (!defaultInstance) {
    if (!isR2StorageConfigured()) {
      throw storageConfigError(
        "Object storage is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME.",
      );
    }
    defaultInstance = createR2StorageService();
  }
  return defaultInstance;
}

export function resetStorageServiceForTests(): void {
  defaultInstance = null;
}

export const storageService: StorageService = new Proxy({} as StorageService, {
  get(_target, property, receiver) {
    const instance = getStorageService();
    const value = Reflect.get(instance, property, receiver);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
