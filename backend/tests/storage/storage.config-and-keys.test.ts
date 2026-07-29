import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  loadR2StorageConfig,
  isR2StorageConfigured,
  DEFAULT_SIGNED_URL_EXPIRES_IN,
} from "../../src/services/storage/storage.config";
import { StorageError } from "../../src/services/storage/storage.errors";
import {
  getStorageService,
  resetStorageServiceForTests,
} from "../../src/services/storage/storage.service";
import {
  buildStorageKey,
  generateUniqueFileName,
  sanitizeStorageSegment,
} from "../../src/services/storage/storage.keys";

const ENV_KEYS = [
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET_NAME",
  "STORAGE_SIGNED_URL_EXPIRES_IN",
] as const;

describe("storage.config", () => {
  const original: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      original[key] = process.env[key];
      delete process.env[key];
    }
    resetStorageServiceForTests();
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = original[key];
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    resetStorageServiceForTests();
  });

  it("loads valid R2 configuration", () => {
    process.env.R2_ACCOUNT_ID = "account-123";
    process.env.R2_ACCESS_KEY_ID = "AKIAxxxx";
    process.env.R2_SECRET_ACCESS_KEY = "super-secret";
    process.env.R2_BUCKET_NAME = "staffsynth-docs";
    process.env.STORAGE_SIGNED_URL_EXPIRES_IN = "600";

    const config = loadR2StorageConfig();
    expect(config.endpoint).toBe("https://account-123.r2.cloudflarestorage.com");
    expect(config.bucketName).toBe("staffsynth-docs");
    expect(config.signedUrlExpiresIn).toBe(600);
    expect(isR2StorageConfigured()).toBe(true);
  });

  it("defaults signed URL expiry when unset", () => {
    process.env.R2_ACCOUNT_ID = "account-123";
    process.env.R2_ACCESS_KEY_ID = "AKIAxxxx";
    process.env.R2_SECRET_ACCESS_KEY = "super-secret";
    process.env.R2_BUCKET_NAME = "staffsynth-docs";

    expect(loadR2StorageConfig().signedUrlExpiresIn).toBe(DEFAULT_SIGNED_URL_EXPIRES_IN);
  });

  it("throws when required env vars are missing", () => {
    expect(() => loadR2StorageConfig()).toThrow(StorageError);
    expect(() => loadR2StorageConfig()).toThrow(/R2_ACCOUNT_ID/);
    expect(isR2StorageConfigured()).toBe(false);
  });

  it("getStorageService rejects missing configuration", () => {
    expect(() => getStorageService()).toThrow(StorageError);
    expect(() => getStorageService()).toThrow(/Object storage is not configured/);
  });
});

describe("storage.keys", () => {
  it("builds hierarchical unique keys without using the original filename", () => {
    const key = buildStorageKey({
      namespace: "employees",
      segments: ["emp-42", "documents", "cnic"],
      originalFileName: "../../My CNIC (scan).PDF",
    });

    expect(key.startsWith("employees/emp-42/documents/cnic/")).toBe(true);
    expect(key.endsWith(".pdf")).toBe(true);
    expect(key.includes("My CNIC")).toBe(false);
    expect(key.includes("..")).toBe(false);
  });

  it("generates unique filenames", () => {
    const a = generateUniqueFileName("report.docx");
    const b = generateUniqueFileName("report.docx");
    expect(a).not.toBe(b);
    expect(a.endsWith(".docx")).toBe(true);
  });

  it("rejects unsafe segments", () => {
    expect(() => sanitizeStorageSegment("..")).toThrow(StorageError);
  });
});
