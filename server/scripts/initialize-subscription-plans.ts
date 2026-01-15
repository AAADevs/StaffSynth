// Script to initialize default subscription plans
import "dotenv/config";
import mongoose from "mongoose";
import { subscriptionPlanService } from "../modules/subscription-plans/service";

async function initializePlans() {
  console.log("Initializing default subscription plans...");
  
  try {
    // Connect to database directly (bypass connection cache)
    const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URL;
    if (!mongoUri) {
      throw new Error("MONGODB_URI must be set in environment variables");
    }
    
    console.log("Connecting to MongoDB...");
    
    // Close any existing connection first
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
    
    // Connect with explicit options
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 30000, // 30 second timeout
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
      minPoolSize: 1,
    });
    
    // Wait for connection to be ready
    if (mongoose.connection.readyState !== 1) {
      throw new Error(`MongoDB connection not ready. State: ${mongoose.connection.readyState}`);
    }
    
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error("MongoDB connection database handle not available");
    }
    
    // Ping the database to ensure it's fully ready
    await db.admin().ping();
    
    console.log(`✓ Connected to MongoDB: ${db.databaseName || 'unknown'}`);
    
    // Small delay to ensure everything is ready
    await new Promise(resolve => setTimeout(resolve, 500));
    
    await subscriptionPlanService.initializeDefaultPlans();
    console.log("✓ Default subscription plans initialized successfully!");
    
    // List all plans
    const plans = await subscriptionPlanService.findAll();
    console.log("\nAvailable plans:");
    plans.forEach(plan => {
      console.log(`  - ${plan.name} (${plan.slug}): ${plan.userLimit === -1 ? 'Unlimited' : plan.userLimit} users, $${plan.monthlyPrice}/month`);
    });
    
    // Close connection
    await mongoose.connection.close();
    console.log("✓ Database connection closed");
  } catch (error: any) {
    console.error("Failed to initialize plans:", error);
    // Close connection on error
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close().catch(() => {});
    }
    throw error;
  }
}

// Run if called directly
if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes('initialize-subscription-plans')) {
  initializePlans()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

export { initializePlans };

