// Script to recreate all MongoDB collections with proper indexes
import * as dotenv from "dotenv";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";
import { existsSync } from "fs";

// Load environment variables BEFORE any other imports
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Try loading .env from root
const envPath = resolve(__dirname, "../../.env");

if (existsSync(envPath)) {
  dotenv.config({ path: envPath });
  console.log("✓ Loaded .env from root");
} else {
  // Try default .env location
  dotenv.config();
  console.log("✓ Loaded .env from default location");
}

// Verify MONGODB_URI is set
if (!process.env.MONGODB_URI && !process.env.DATABASE_URL) {
  console.error("❌ Error: MONGODB_URI or DATABASE_URL must be set in environment variables");
  console.error("   Please set MONGODB_URI in your .env file or as an environment variable");
  process.exit(1);
}

async function recreateCollections() {
  console.log("🔄 Recreating all MongoDB collections...\n");

  try {
    // Import after env is loaded
    const { mongoose, connectDB } = await import("../db");
    const { CompanyModel } = await import("../modules/companies/models");
    const { InvitationModel } = await import("../modules/invitations/models");
    const { SubscriptionModel } = await import("../modules/subscriptions/models");
    const { SubscriptionPlanModel } = await import("../modules/subscription-plans/models");

    // Import storage to register models
    await import("../storage");

    // Connect to database
    await connectDB();
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error("Database connection not established");
    }

    // Safety check: Verify we're using the correct database
    const dbName = db.databaseName;
    if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV !== 'production') {
      // Development: Must use "test" database
      if (dbName !== 'test') {
        console.error(`\n❌ ERROR: Expected "test" database but connected to "${dbName}"`);
        console.error("   This script should only run on the 'test' database in local development!");
        console.error("   Please check your MONGODB_URI connection string.");
        throw new Error(`Wrong database: connected to "${dbName}" instead of "test"`);
      }
      console.log(`✓ Verified: Using "test" database (${dbName})`);
    } else if (process.env.NODE_ENV === 'production') {
      // Production: Must use "staffsynth" database
      if (dbName !== 'staffsynth') {
        console.error(`\n❌ ERROR: Expected "staffsynth" database but connected to "${dbName}"`);
        console.error("   This script should only run on the 'staffsynth' database in production!");
        console.error("   Please check your MONGODB_URI connection string.");
        throw new Error(`Wrong database: connected to "${dbName}" instead of "staffsynth"`);
      }
      console.log(`✓ Verified: Using "staffsynth" database (${dbName})`);
    } else {
      console.log(`⚠️  Warning: Running in ${process.env.NODE_ENV || 'unknown'} mode on database: ${dbName}`);
    }

    // Step 1: Drop all existing collections
    console.log("Step 1: Dropping existing collections...");
    const existingCollections = await db.listCollections().toArray();
    const collectionNames = existingCollections
      .map(c => c.name)
      .filter(name => !name.startsWith('system.'));

    if (collectionNames.length > 0) {
      for (const collectionName of collectionNames) {
        try {
          await db.collection(collectionName).drop();
          console.log(`  ✓ Dropped: ${collectionName}`);
        } catch (error: any) {
          if (error.codeName !== 'NamespaceNotFound') {
            console.error(`  ✗ Error dropping ${collectionName}:`, error.message);
          }
        }
      }
    } else {
      console.log("  ⏭️  No collections to drop");
    }

    console.log("\nStep 2: Creating collections with indexes...");

    // Step 2: Create collections by initializing models
    // This will create collections with proper indexes automatically
    
    // Core models from storage.ts
    const UserModel = mongoose.model('User');
    const EmployeeModel = mongoose.model('Employee');
    const DepartmentModel = mongoose.model('Department');
    const ShiftModel = mongoose.model('Shift');
    const AttendanceRecordModel = mongoose.model('AttendanceRecord');
    const RoleModel = mongoose.model('Role');
    const PermissionModel = mongoose.model('Permission');
    const RolePermissionModel = mongoose.model('RolePermission');
    const UserRoleModel = mongoose.model('UserRole');
    const CompanySettingsModel = mongoose.model('CompanySettings');
    const BiometricDeviceModel = mongoose.model('BiometricDevice');
    const DeviceSyncLogModel = mongoose.model('DeviceSyncLog');
    const WhatsAppIntegrationModel = mongoose.model('WhatsAppIntegration');
    const WhatsAppMessageLogModel = mongoose.model('WhatsAppMessageLog');
    const LegacySubscriptionModel = mongoose.model('LegacySubscription');

    // Create collections by creating indexes (this creates the collection if it doesn't exist)
    const models = [
      { name: 'users', model: UserModel },
      { name: 'employees', model: EmployeeModel },
      { name: 'departments', model: DepartmentModel },
      { name: 'shifts', model: ShiftModel },
      { name: 'attendancerecords', model: AttendanceRecordModel },
      { name: 'roles', model: RoleModel },
      { name: 'permissions', model: PermissionModel },
      { name: 'rolepermissions', model: RolePermissionModel },
      { name: 'userroles', model: UserRoleModel },
      { name: 'companysettings', model: CompanySettingsModel },
      { name: 'biometricdevices', model: BiometricDeviceModel },
      { name: 'devicesynclogs', model: DeviceSyncLogModel },
      { name: 'whatsappintegrations', model: WhatsAppIntegrationModel },
      { name: 'whatsappmessagelogs', model: WhatsAppMessageLogModel },
      { name: 'legacysubscriptions', model: LegacySubscriptionModel },
      { name: 'companies', model: CompanyModel },
      { name: 'invitations', model: InvitationModel },
      { name: 'subscriptions', model: SubscriptionModel },
      { name: 'subscriptionplans', model: SubscriptionPlanModel },
    ];

    for (const { name, model } of models) {
      try {
        // Create collection by creating indexes (this creates the collection if it doesn't exist)
        await model.createIndexes();
        console.log(`  ✓ Created: ${name} (with indexes)`);
      } catch (error: any) {
        console.error(`  ✗ Error creating ${name}:`, error.message);
      }
    }

    // Step 3: Initialize subscription plans
    console.log("\nStep 3: Initializing subscription plans...");
    try {
      const { subscriptionPlanService } = await import("../modules/subscription-plans/service");
      await subscriptionPlanService.initializeDefaultPlans();
      console.log("  ✓ Subscription plans initialized");
    } catch (error: any) {
      console.warn(`  ⚠️  Warning: Could not initialize subscription plans: ${error.message}`);
    }

    // Verify
    console.log("\nStep 4: Verifying collections...");
    const newCollections = await db.listCollections().toArray();
    const newCollectionNames = newCollections
      .map(c => c.name)
      .filter(name => !name.startsWith('system.'))
      .sort();

    console.log(`\n✓ Successfully recreated ${newCollectionNames.length} collections:`);
    newCollectionNames.forEach(name => {
      console.log(`  - ${name}`);
    });

    console.log("\n✓ All collections recreated successfully!");
    console.log("  Note: Collections are empty. Run migrations or seed data as needed.");

  } catch (error: any) {
    console.error("\n✗ Failed to recreate collections:", error);
    throw error;
  }
}

// Run if called directly
if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes('recreate-collections')) {
  recreateCollections()
    .then(() => {
      console.log("\n✓ Process completed successfully!");
      process.exit(0);
    })
    .catch((error) => {
      console.error("\n✗ Process failed:", error);
      process.exit(1);
    });
}

export { recreateCollections };
