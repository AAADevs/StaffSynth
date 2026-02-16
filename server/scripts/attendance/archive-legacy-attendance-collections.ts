import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../../db";

const LEGACY_COLLECTIONS = [
  "attendance_days_v2",
  "attendance_sessions",
  "attendance_sessions_v2",
  "raw_punches",
];

function timestampTag(): string {
  return new Date().toISOString().replace(/[:.-]/g, "").slice(0, 14);
}

async function main() {
  await connectDB();

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("MongoDB connection unavailable");
  }

  const dryRun = process.argv.includes("--dry-run");
  const suffix = timestampTag();

  const existingCollections = await db.listCollections().toArray();
  const names = new Set(existingCollections.map((c) => c.name));

  const archived: Array<{ from: string; to: string }> = [];
  const skipped: string[] = [];

  for (const legacyName of LEGACY_COLLECTIONS) {
    if (!names.has(legacyName)) {
      skipped.push(legacyName);
      continue;
    }

    const archiveName = `${legacyName}_archive_${suffix}`;
    if (names.has(archiveName)) {
      throw new Error(`Archive collection already exists: ${archiveName}`);
    }

    if (dryRun) {
      console.log(`[DRY RUN] Would archive ${legacyName} -> ${archiveName}`);
      continue;
    }

    await db.collection(legacyName).rename(archiveName, { dropTarget: false });
    archived.push({ from: legacyName, to: archiveName });
    names.delete(legacyName);
    names.add(archiveName);
    console.log(`[ARCHIVE] ${legacyName} -> ${archiveName}`);
  }

  console.log(`[SUMMARY] archived=${archived.length} skipped=${skipped.length}`);
  if (skipped.length > 0) {
    console.log(`[SUMMARY] missing: ${skipped.join(", ")}`);
  }

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error("[ARCHIVE] Failed:", error?.message || error);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
