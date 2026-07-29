import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { R2StorageProvider } from "../../src/services/storage/r2/r2.storage.provider";
import type { R2StorageConfig } from "../../src/services/storage/storage.config";
import { StorageError } from "../../src/services/storage/storage.errors";

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: vi.fn(async () => "https://signed.example/object?X-Amz-Signature=abc"),
}));

vi.mock("@aws-sdk/lib-storage", () => ({
  Upload: vi.fn().mockImplementation(() => ({
    done: vi.fn(async () => ({ ETag: '"multipart-etag"', Key: "stream-key" })),
  })),
}));

vi.mock("../../src/common/logger", () => ({
  default: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

const config: R2StorageConfig = {
  accountId: "acct",
  accessKeyId: "key",
  secretAccessKey: "secret",
  bucketName: "hr-docs",
  endpoint: "https://acct.r2.cloudflarestorage.com",
  signedUrlExpiresIn: 300,
};

describe("R2StorageProvider", () => {
  let send: ReturnType<typeof vi.fn>;
  let provider: R2StorageProvider;

  beforeEach(() => {
    send = vi.fn();
    const client = { send } as unknown as S3Client;
    provider = new R2StorageProvider(client, config);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("uploads a buffer successfully", async () => {
    send.mockResolvedValueOnce({ ETag: '"etag-1"' });

    const result = await provider.upload({
      key: "employees/emp-1/profile/photo.bin",
      body: Buffer.from("hello"),
      contentType: "image/jpeg",
      metadata: { originalFileName: "My Photo.jpg" },
    });

    expect(result).toEqual({
      key: "employees/emp-1/profile/photo.bin",
      etag: '"etag-1"',
      contentType: "image/jpeg",
      bucket: "hr-docs",
      provider: "r2",
    });
    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0][0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input.Bucket).toBe("hr-docs");
    expect(command.input.Key).toBe("employees/emp-1/profile/photo.bin");
    expect(command.input.ContentType).toBe("image/jpeg");
    expect(command.input.Metadata?.originalfilename).toBe("My Photo.jpg");
  });

  it("maps upload failures to StorageError without exposing secrets", async () => {
    send.mockRejectedValue({
      name: "SignatureDoesNotMatch",
      message: "secret leaked?",
      $metadata: { httpStatusCode: 403 },
    });

    let caught: unknown;
    try {
      await provider.upload({
        key: "employees/emp-1/documents/id/file.pdf",
        body: Buffer.from("x"),
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toMatchObject({
      name: "StorageError",
      code: "STORAGE_AUTH_FAILED",
      statusCode: 502,
    });
    const message = String((caught as Error).message);
    expect(message).not.toContain("secret");
    expect(message).not.toContain(config.secretAccessKey);
  });

  it("generates a signed download URL", async () => {
    const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
    const url = await provider.getSignedDownloadUrl("payroll/emp-1/payslips/2026/slip.pdf", {
      expiresInSeconds: 120,
    });

    expect(url).toContain("https://signed.example/object");
    expect(getSignedUrl).toHaveBeenCalledTimes(1);
    const [, command, opts] = (getSignedUrl as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(command).toBeInstanceOf(GetObjectCommand);
    expect(opts).toEqual({ expiresIn: 120 });
  });

  it("deletes an object", async () => {
    send.mockResolvedValueOnce({});
    await provider.delete("employees/emp-1/contracts/c1.pdf");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBeInstanceOf(DeleteObjectCommand);
  });

  it("returns exists=true for HeadObject success", async () => {
    send.mockResolvedValueOnce({
      ContentType: "application/pdf",
      ContentLength: 12,
      ETag: '"e"',
      LastModified: new Date("2026-01-01T00:00:00.000Z"),
    });

    await expect(provider.exists("onboarding/emp-1/id/doc.pdf")).resolves.toEqual({
      exists: true,
      contentType: "application/pdf",
      contentLength: 12,
      etag: '"e"',
      lastModified: new Date("2026-01-01T00:00:00.000Z"),
    });
    expect(send.mock.calls[0][0]).toBeInstanceOf(HeadObjectCommand);
  });

  it("returns exists=false when object is missing", async () => {
    send.mockRejectedValueOnce({ name: "NotFound", $metadata: { httpStatusCode: 404 } });
    await expect(provider.exists("missing/key.bin")).resolves.toEqual({ exists: false });
  });

  it("rejects invalid storage keys", async () => {
    await expect(
      provider.upload({ key: "../escape", body: Buffer.from("x") }),
    ).rejects.toBeInstanceOf(StorageError);

    await expect(provider.delete("")).rejects.toMatchObject({
      code: "STORAGE_INVALID_KEY",
    });
  });

  it("downloads object bytes", async () => {
    send.mockResolvedValueOnce({
      Body: {
        transformToByteArray: async () => new Uint8Array([1, 2, 3]),
      },
    });

    const buf = await provider.download("employees/emp-1/profile/a.bin");
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.equals(Buffer.from([1, 2, 3]))).toBe(true);
    expect(send.mock.calls[0][0]).toBeInstanceOf(GetObjectCommand);
  });
});
