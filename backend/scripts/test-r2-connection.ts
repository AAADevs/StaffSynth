/**
 * Manual smoke test against a real Cloudflare R2 bucket.
 *
 * Usage (from backend/):
 *   npx tsx scripts/test-r2-connection.ts
 *
 * Requires R2_* env vars in backend/.env (loaded via dotenv).
 * Does not print credentials.
 */
import dotenv from "dotenv";
import {
  buildStorageKey,
  createR2StorageService,
  isR2StorageConfigured,
} from "../src/services/storage";

dotenv.config();

async function main() {
  if (!isR2StorageConfigured()) {
    console.error(
      "R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME in backend/.env",
    );
    process.exit(1);
  }

  const storage = createR2StorageService();
  const key = buildStorageKey({
    namespace: "system",
    segments: ["healthchecks", "r2"],
    originalFileName: "ping.txt",
  });

  console.log(`Provider: ${storage.providerName}`);
  console.log(`Uploading probe object: ${key}`);

  await storage.upload({
    key,
    body: Buffer.from(`r2-healthcheck ${new Date().toISOString()}`),
    contentType: "text/plain",
    metadata: { originalFileName: "ping.txt", purpose: "healthcheck" },
  });

  const exists = await storage.exists(key);
  console.log(`Exists: ${exists.exists}`);

  const url = await storage.getSignedDownloadUrl(key, { expiresInSeconds: 60 });
  console.log(`Signed download URL generated (expires in 60s): ${url.slice(0, 64)}...`);

  await storage.delete(key);
  const afterDelete = await storage.exists(key);
  console.log(`Exists after delete: ${afterDelete.exists}`);

  console.log("R2 connection test passed.");
}

main().catch((error) => {
  console.error("R2 connection test failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
