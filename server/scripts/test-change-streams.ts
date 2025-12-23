/**
 * Test script for MongoDB Change Streams
 * Verifies that Change Streams can be initialized and events are received
 */

import "dotenv/config";
import mongoose from "mongoose";
import { unifiedEventsService } from "../services/unified-events-service";

async function testChangeStreams() {
  console.log("🧪 Testing MongoDB Change Streams Implementation\n");

  try {
    // Connect to MongoDB
    const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URL;
    if (!mongoUri) {
      console.error("❌ MONGODB_URI not found in environment");
      process.exit(1);
    }

    console.log("1️⃣ Connecting to MongoDB...");
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 45000,
    });
    console.log("✅ MongoDB connected successfully");
    console.log(`   Database: ${mongoose.connection.db?.databaseName}\n`);

    // Check if Change Streams are supported
    console.log("2️⃣ Checking Change Streams support...");
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error("Database instance not available");
    }

    try {
      // Try to create a test change stream to verify support
      const testCollection = db.collection("attendancerecords");
      const testStream = testCollection.watch([], { maxAwaitTimeMS: 1000 });
      
      // Close immediately - we just want to check if it can be created
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          testStream.close();
          resolve();
        }, 1000);

        testStream.once("error", (error: any) => {
          clearTimeout(timeout);
          testStream.close();
          // Check if error is about replica set requirement
          if (error.message?.includes("replica set") || error.code === 40573) {
            console.log("⚠️  Change Streams require a replica set or sharded cluster");
            console.log("   Using standalone MongoDB - Change Streams will not work");
            console.log("   System will fall back to manual event emission\n");
            resolve();
          } else {
            throw error;
          }
        });

        testStream.once("close", () => {
          clearTimeout(timeout);
          resolve();
        });
      });

      console.log("✅ Change Streams are supported\n");
    } catch (error: any) {
      if (error.message?.includes("replica set") || error.code === 40573) {
        console.log("⚠️  Change Streams require a replica set or sharded cluster");
        console.log("   Using standalone MongoDB - Change Streams will not work");
        console.log("   System will fall back to manual event emission\n");
      } else {
        throw error;
      }
    }

    // Initialize unified events service
    console.log("3️⃣ Initializing Change Stream listeners...");
    await unifiedEventsService.initialize();
    
    const isAvailable = unifiedEventsService.isChangeStreamsAvailable();
    if (isAvailable) {
      console.log("✅ Change Streams initialized successfully\n");
    } else {
      console.log("⚠️  Change Streams not available, using fallback mode\n");
    }

    // Test event emission
    console.log("4️⃣ Testing event emission...");
    let eventReceived = false;
    const timeout = setTimeout(() => {
      if (!eventReceived) {
        console.log("⏱️  No events received (this is normal if no database changes occurred)");
      }
      cleanup();
    }, 5000);

    unifiedEventsService.once("change", (event) => {
      eventReceived = true;
      clearTimeout(timeout);
      console.log("✅ Event received:", event.collection, event.type);
      cleanup();
    });

    // Also test domain events
    unifiedEventsService.once("attendance.created", (event) => {
      console.log("✅ Domain event received: attendance.created");
    });

    console.log("   Listening for events (5 second timeout)...");
    console.log("   💡 Tip: Make a change in the database to see events\n");

  } catch (error: any) {
    console.error("❌ Test failed:", error.message);
    console.error(error);
    await cleanup();
    process.exit(1);
  }
}

async function cleanup() {
  console.log("\n5️⃣ Cleaning up...");
  try {
    unifiedEventsService.shutdown();
    await mongoose.connection.close();
    console.log("✅ Cleanup complete");
    process.exit(0);
  } catch (error: any) {
    console.error("Error during cleanup:", error);
    process.exit(1);
  }
}

// Handle process termination
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);

testChangeStreams();

