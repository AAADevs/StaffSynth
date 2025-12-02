// Simple MongoDB connection test
import "dotenv/config";
import mongoose from "mongoose";

async function testConnection() {
  const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URL;
  
  if (!mongoUri) {
    console.error("❌ MONGODB_URI not found in environment");
    process.exit(1);
  }
  
  console.log("Testing MongoDB connection...");
  console.log("URI:", mongoUri.replace(/:[^:@]+@/, ':****@')); // Hide password
  
  try {
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 45000,
    });
    
    console.log("✓ Connected successfully!");
    console.log("Database:", mongoose.connection.db?.databaseName);
    console.log("Ready state:", mongoose.connection.readyState);
    
    // Try a simple query
    const collections = await mongoose.connection.db.listCollections().toArray();
    console.log("Collections:", collections.map(c => c.name));
    
    await mongoose.connection.close();
    console.log("✓ Connection closed");
    process.exit(0);
  } catch (error: any) {
    console.error("❌ Connection failed:", error.message);
    console.error("Error details:", error);
    process.exit(1);
  }
}

testConnection();

