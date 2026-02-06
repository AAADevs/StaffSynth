import mongoose from "mongoose";

// Production-ready cleanup script for biometric_logs
// Deletes documents older than 60 days based on `punchTimeUTC` in batches

const MONGODB_URI = process.env.MONGODB_URI || process.env.TEST_MONGODB_URI || "mongodb://localhost:27017/staffsynth";
const DB_NAME = process.env.MONGODB_DB_NAME; // optional override
const COLLECTION_NAME = process.env.BIOMETRIC_COLLECTION_NAME || "biometric_logs";
const DAYS = Number(process.env.CLEANUP_DAYS) || 60;
const BATCH_SIZE = Number(process.env.CLEANUP_BATCH_SIZE) || 1000;
const PAUSE_MS = Number(process.env.CLEANUP_PAUSE_MS) || 200; // short pause between batches
const DRY_RUN = (process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true") || process.argv.includes("--dry-run");
const CONFIRM_DELETE = process.argv.includes("--confirm-delete") || process.env.CONFIRM_DELETE === "1";

// Safety: refuse to run automatic deletes unless explicitly confirmed
if (!DRY_RUN && !CONFIRM_DELETE) {
  console.error("Automatic deletion disabled. Use --dry-run to inspect or --confirm-delete to run destructive actions.");
  process.exit(2);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureConnected(uri: string) {
  try {
    await mongoose.connect(uri, DB_NAME ? { dbName: DB_NAME, autoIndex: false } : { autoIndex: false });
    console.info("Connected to MongoDB");
  } catch (err) {
    console.error("Failed to connect to MongoDB:", err);

    // If the configured URI used SRV (mongodb+srv) and a DNS/TXT lookup failed
    // allow an explicit non-SRV fallback URI via environment variables.
    // This helps when the runtime's DNS resolver cannot resolve Atlas SRV/TXT records.
    const looksLikeSrv = String(uri).includes("mongodb+srv") || String(uri).includes(".mongodb.net");
    if (looksLikeSrv) {
      const fallback = process.env.MONGODB_URI_NOSRV || process.env.MONGODB_URI_LEGACY || process.env.MONGODB_URI_ALT;
      if (fallback) {
        console.info("Attempting MongoDB connection using non-SRV fallback URI from environment...");
        try {
          await mongoose.connect(fallback, DB_NAME ? { dbName: DB_NAME, autoIndex: false } : { autoIndex: false });
          console.info("Connected to MongoDB (fallback non-SRV URI)");
          return;
        } catch (err2) {
          console.error("Fallback MongoDB connection failed:", err2);
        }
      } else {
        console.warn("No non-SRV fallback URI found. Set MONGODB_URI_NOSRV or MONGODB_URI_LEGACY to an explicit mongodb:// host list to bypass SRV lookups.");
      }
    }

    throw err;
  }
}

async function cleanup() {
  const cutoff = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000);

  const db = mongoose.connection.db;
  if (!db) throw new Error("Connected but no db instance available on mongoose.connection.db");
  const collection: any = db.collection(COLLECTION_NAME);

  // Check index on punchTimeUTC and warn if absent - recommended to create TTL or index for performance
  try {
    const indexes = await collection.indexes();
    const hasPunchIndex = indexes.some((ix: any) => (ix.key && (ix.key.punchTimeUTC || ix.key["punchTimeUTC"])));
    if (!hasPunchIndex) {
      console.warn(`Index on 'punchTimeUTC' not found for collection '${COLLECTION_NAME}'. For large datasets add an index or TTL index for better performance.`);
    }
  } catch (err) {
    console.warn("Could not list indexes, continuing anyway:", err);
  }

  let totalDeleted = 0;

  if (DRY_RUN) {
    try {
      const totalToDelete = await collection.countDocuments({ punchTimeUTC: { $lt: cutoff } });
      console.info(`[DRY RUN] Documents that would be deleted from '${COLLECTION_NAME}': ${totalToDelete}`);
    } catch (err) {
      console.warn("[DRY RUN] Could not count documents:", err);
    }
    return;
  }

  while (true) {
    // Fetch batch of _id values to delete (avoid loading full documents)
    const docs: Array<{ _id: any }> = await collection
      .find({ punchTimeUTC: { $lt: cutoff } }, { projection: { _id: 1 } })
      .limit(BATCH_SIZE)
      .toArray();

    if (!docs || docs.length === 0) break;

    const ids = docs.map((d) => d._id);

    // Delete current batch by _id set
    const res = await collection.deleteMany({ _id: { $in: ids } });
    const deleted = res.deletedCount ?? 0;
    totalDeleted += deleted;

    console.info(`Deleted ${deleted} documents (batch size: ${docs.length}). Total deleted so far: ${totalDeleted}`);

    // Pause a bit to reduce pressure on database
    await sleep(PAUSE_MS);
  }

  console.info(`Cleanup complete. Total documents deleted from '${COLLECTION_NAME}': ${totalDeleted}`);
}

async function main() {
  try {
    await ensureConnected(MONGODB_URI);
    await cleanup();
    await mongoose.disconnect();
    console.info("Disconnected from MongoDB. Exiting.");
    process.exit(0);
  } catch (err) {
    console.error("Cleanup job failed:", err);
    try {
      await mongoose.disconnect();
    } catch (e) {
      console.error("Error during disconnect:", e);
    }
    process.exit(1);
  }
}

// Handle signals to exit cleanly
process.on("SIGINT", async () => {
  console.info("Received SIGINT, shutting down cleanup job...");
  try {
    await mongoose.disconnect();
  } finally {
    process.exit(0);
  }
});

process.on("SIGTERM", async () => {
  console.info("Received SIGTERM, shutting down cleanup job...");
  try {
    await mongoose.disconnect();
  } finally {
    process.exit(0);
  }
});

// Run when executed directly
if (typeof process !== "undefined") {
  main();
}
