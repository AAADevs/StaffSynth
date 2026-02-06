import "dotenv/config";
import mongoose from "mongoose";

const MONGODB_URI = process.env.MONGODB_URI || process.env.DATABASE_URL || "mongodb://localhost:27017/staffsynth";
const DB_NAME = process.env.MONGODB_DB_NAME;
const COLLECTION = process.env.BIOMETRIC_COLLECTION_NAME || "biometric_logs";
const RETENTION_DAYS = Number(process.env.BIOMETRIC_LOGS_RETENTION_DAYS || process.env.RETENTION_DAYS || 60);
const DRY_RUN = process.argv.includes("--dry-run");

async function main() {
  try {
    await mongoose.connect(MONGODB_URI, DB_NAME ? { dbName: DB_NAME } : {});
    console.log(`Connected to MongoDB, preparing TTL index on ${COLLECTION}.createdAt for ${RETENTION_DAYS} days`);

    const db = mongoose.connection.db;
    if (!db) throw new Error('No db instance on mongoose.connection');
    const coll = db.collection(COLLECTION);
    const desiredExpire = RETENTION_DAYS * 24 * 60 * 60; // seconds

    const indexes = await coll.indexes();
    const createdAtIndex = indexes.find((ix: any) => ix.key && ix.key.createdAt === 1);

    if (!createdAtIndex) {
      console.log("No existing createdAt index found.");
      if (!DRY_RUN) {
        await coll.createIndex({ createdAt: 1 }, { expireAfterSeconds: desiredExpire, name: "ttl_createdAt" });
        console.log(`Created TTL index 'ttl_createdAt' with expireAfterSeconds=${desiredExpire}`);
      } else {
        console.log("--dry-run: would create TTL index");
      }
    } else {
      const existingExpire = createdAtIndex.expireAfterSeconds ?? null;
      console.log(`Found existing createdAt index (expireAfterSeconds=${existingExpire})`);
      if (existingExpire !== desiredExpire) {
        console.log(`Expire value differs (desired=${desiredExpire}). Will recreate index.`);
        if (!DRY_RUN) {
          try {
            await coll.dropIndex(createdAtIndex.name || "createdAt_1");
            console.log("Dropped existing createdAt index");
          } catch (e: any) {
            console.warn("Could not drop existing index:", e.message || e);
          }
          await coll.createIndex({ createdAt: 1 }, { expireAfterSeconds: desiredExpire, name: "ttl_createdAt" });
          console.log(`Recreated TTL index 'ttl_createdAt' with expireAfterSeconds=${desiredExpire}`);
        } else {
          console.log("--dry-run: would drop+create TTL index");
        }
      } else {
        console.log("TTL index already configured with desired expiry; no action needed.");
      }
    }

    await mongoose.disconnect();
    console.log("Finished TTL index setup.");
    process.exit(0);
  } catch (err: any) {
    console.error("Failed to setup TTL index:", err);
    try { await mongoose.disconnect(); } catch {};
    process.exit(1);
  }
}

main();
