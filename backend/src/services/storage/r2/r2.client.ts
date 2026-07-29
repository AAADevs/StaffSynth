import { S3Client } from "@aws-sdk/client-s3";
import type { R2StorageConfig } from "../storage.config";

export function createR2Client(config: R2StorageConfig): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    forcePathStyle: true,
  });
}
