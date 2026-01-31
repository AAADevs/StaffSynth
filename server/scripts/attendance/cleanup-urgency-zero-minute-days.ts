/**
 * One-time maintenance script to remove invalid URGENCY attendance_days.
 *
 * Deletes attendance_days where:
 * - status = "URGENCY"
 * - AND (workMinutes = 0 OR clockInUTC == clockOutUTC)
 *
 * Execute with:
 *   npx tsx server/scripts/attendance/cleanup-urgency-zero-minute-days.ts
 */

import "dotenv/config";
import mongoose from "mongoose";

async function runCleanup() {
  console.log("=".repeat(80));
  console.log("ATTENDANCE URGENCY CLEANUP SCRIPT");
  console.log("=".repeat(80));
  console.log("");

  const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URL;
  if (!mongoUri) {
    throw new Error("MONGODB_URI must be set in environment variables");
  }

  console.log("Connecting to MongoDB...");
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }

  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 30000,
    socketTimeoutMS: 45000,
    maxPoolSize: 10,
    minPoolSize: 1,
  });

  const dbName = mongoose.connection.db?.databaseName || "unknown";
  console.log(`✓ Connected to database: ${dbName}`);
  console.log("");

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("Database connection not established");
  }

  const collection = db.collection("attendance_days");

  const filter = {
    status: "URGENCY",
    $or: [
      { workMinutes: 0 },
      {
        $expr: {
          $and: [
            { $ne: ["$clockInUTC", null] },
            { $eq: ["$clockInUTC", "$clockOutUTC"] },
          ],
        },
      },
    ],
  };

  const totalToDelete = await collection.countDocuments(filter);
  console.log(`Found ${totalToDelete} URGENCY day(s) to delete`);

  if (totalToDelete > 0) {
    const result = await collection.deleteMany(filter);
    console.log(`✓ Deleted ${result.deletedCount || 0} URGENCY day(s)`);
  } else {
    console.log("✓ Nothing to delete");
  }

  await mongoose.connection.close();
  console.log("✓ Done");
}

runCleanup().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error("Cleanup failed:", message);
  process.exit(1);
});
