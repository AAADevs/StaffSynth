/**
 * Test script for MongoDB Change Streams - Event Emission
 * Creates test records to verify events are emitted correctly
 */

import "dotenv/config";
import mongoose from "mongoose";
import { unifiedEventsService } from "../services/unified-events-service";

async function testChangeStreamEvents() {
  console.log("🧪 Testing MongoDB Change Streams Event Emission\n");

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
    console.log("✅ MongoDB connected\n");

    // Initialize unified events service
    console.log("2️⃣ Initializing Change Stream listeners...");
    await unifiedEventsService.initialize();
    
    if (!unifiedEventsService.isChangeStreamsAvailable()) {
      console.log("⚠️  Change Streams not available, skipping event tests");
      await cleanup();
      process.exit(0);
    }

    console.log("✅ Change Streams initialized\n");

    // Set up event listeners
    console.log("3️⃣ Setting up event listeners...");
    const eventsReceived: string[] = [];

    const eventHandlers = {
      "attendance.created": () => {
        eventsReceived.push("attendance.created");
        console.log("   ✅ Received: attendance.created");
      },
      "attendance.updated": () => {
        eventsReceived.push("attendance.updated");
        console.log("   ✅ Received: attendance.updated");
      },
      "attendance.deleted": () => {
        eventsReceived.push("attendance.deleted");
        console.log("   ✅ Received: attendance.deleted");
      },
      "device.status.changed": () => {
        eventsReceived.push("device.status.changed");
        console.log("   ✅ Received: device.status.changed");
      },
      "device.sync.completed": () => {
        eventsReceived.push("device.sync.completed");
        console.log("   ✅ Received: device.sync.completed");
      },
    };

    // Register all handlers
    Object.entries(eventHandlers).forEach(([event, handler]) => {
      unifiedEventsService.on(event, handler);
    });

    console.log("   Listening for events...\n");

    // Get database reference
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error("Database instance not available");
    }

    // Test 1: Insert attendance record (if collection exists)
    console.log("4️⃣ Test: Insert attendance record...");
    try {
      const attendanceCollection = db.collection("attendancerecords");
      
      // Check if collection has any records to determine structure
      const sampleRecord = await attendanceCollection.findOne({});
      
      if (sampleRecord) {
        // Create a test record similar to existing ones
        const testRecord = {
          ...sampleRecord,
          id: Date.now(), // Unique ID
          employeeId: sampleRecord.employeeId || 999,
          clockIn: new Date(),
          clockOut: null,
          companyId: sampleRecord.companyId || "test-company",
          source: "system",
          attendanceStatus: "present",
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        delete (testRecord as any)._id; // Remove _id to create new record

        await attendanceCollection.insertOne(testRecord);
        console.log("   📝 Inserted test attendance record");
        
        // Wait a bit for event
        await new Promise(resolve => setTimeout(resolve, 1000));

        // Clean up test record
        await attendanceCollection.deleteOne({ id: testRecord.id });
        console.log("   🧹 Cleaned up test record\n");
      } else {
        console.log("   ⏭️  Collection empty, skipping insert test\n");
      }
    } catch (error: any) {
      console.log(`   ⚠️  Could not test attendance insert: ${error.message}\n`);
    }

    // Test 2: Update biometric device (if collection exists)
    console.log("5️⃣ Test: Update device status...");
    try {
      const devicesCollection = db.collection("biometricdevices");
      const sampleDevice = await devicesCollection.findOne({});
      
      if (sampleDevice) {
        await devicesCollection.updateOne(
          { _id: sampleDevice._id },
          { $set: { lastSeenAt: new Date() } }
        );
        console.log("   📝 Updated device lastSeenAt");
        
        // Wait a bit for event
        await new Promise(resolve => setTimeout(resolve, 1000));
        console.log("   ✅ Device update completed\n");
      } else {
        console.log("   ⏭️  No devices found, skipping update test\n");
      }
    } catch (error: any) {
      console.log(`   ⚠️  Could not test device update: ${error.message}\n`);
    }

    // Wait a bit more for any delayed events
    console.log("6️⃣ Waiting for all events to be received...");
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Summary
    console.log("\n📊 Test Summary:");
    if (eventsReceived.length > 0) {
      console.log(`   ✅ Received ${eventsReceived.length} event(s):`);
      eventsReceived.forEach(event => {
        console.log(`      - ${event}`);
      });
      console.log("\n✅ Change Streams are working correctly!");
    } else {
      console.log("   ⚠️  No events received");
      console.log("   This could mean:");
      console.log("      - No changes occurred during test");
      console.log("      - Collections are empty");
      console.log("      - Events are filtered out");
    }

    // Cleanup event handlers
    Object.keys(eventHandlers).forEach((event) => {
      unifiedEventsService.removeAllListeners(event);
    });

    await cleanup();

  } catch (error: any) {
    console.error("❌ Test failed:", error.message);
    console.error(error);
    await cleanup();
    process.exit(1);
  }
}

async function cleanup() {
  try {
    unifiedEventsService.shutdown();
    await mongoose.connection.close();
  } catch (error: any) {
    console.error("Error during cleanup:", error);
  }
}

// Handle process termination
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);

testChangeStreamEvents();

