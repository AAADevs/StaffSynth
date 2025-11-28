// Safe cleanup script - only removes application collections, keeps system collections
import { mongoose } from "../db";

// List of collections to keep (system collections, etc.)
const COLLECTIONS_TO_KEEP = [
  'system.users',
  'system.version',
];

// Application collections to remove
const APPLICATION_COLLECTIONS = [
  'users',
  'employees',
  'departments',
  'shifts',
  'attendancerecords',
  'payrollrecords',
  'companies',
  'subscriptionplans',
  'subscriptions',
  'invitations',
  'roles',
  'permissions',
  'rolepermissions',
  'userroles',
  'companysettings',
  'biometricdevices',
  'devicesynclogs',
  'devicestatus',
  'synclogs',
  'sessions', // Session storage
];

async function cleanDatabaseSafe() {
  console.log("🧹 Safe Database Cleanup");
  console.log("This will remove all application data but keep system collections.\n");

  try {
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
        throw new Error(`Wrong database: connected to "${dbName}" instead of "test"`);
      }
      console.log(`✓ Verified: Using "test" database (${dbName})`);
    } else if (process.env.NODE_ENV === 'production') {
      // Production: Must use "staffsynth" database
      if (dbName !== 'staffsynth') {
        console.error(`\n❌ ERROR: Expected "staffsynth" database but connected to "${dbName}"`);
        console.error("   This script should only run on the 'staffsynth' database in production!");
        throw new Error(`Wrong database: connected to "${dbName}" instead of "staffsynth"`);
      }
      console.log(`✓ Verified: Using "staffsynth" database (${dbName})`);
    }

    // Get all collection names
    const collections = await db.listCollections().toArray();
    const allCollectionNames = collections.map(c => c.name);

    // Filter to only application collections
    const collectionsToRemove = allCollectionNames.filter(name => {
      // Remove system collections
      if (name.startsWith('system.')) return false;
      // Remove if in keep list
      if (COLLECTIONS_TO_KEEP.includes(name)) return false;
      // Include if in application list or if it's not a known system collection
      return APPLICATION_COLLECTIONS.includes(name.toLowerCase()) || 
             !name.includes('system');
    });

    if (collectionsToRemove.length === 0) {
      console.log("✓ No application collections found to clean.");
      return;
    }

    console.log(`Found ${collectionsToRemove.length} application collections to remove:`);
    collectionsToRemove.forEach(name => {
      console.log(`  - ${name}`);
    });
    console.log("");

    // Remove all documents from collections (safer than dropping)
    console.log("Removing all documents from collections...");
    let cleaned = 0;
    let errors = 0;

    for (const collectionName of collectionsToRemove) {
      try {
        const collection = db.collection(collectionName);
        const count = await collection.countDocuments();
        
        if (count > 0) {
          await collection.deleteMany({});
          console.log(`  ✓ Cleaned: ${collectionName} (${count} documents removed)`);
        } else {
          console.log(`  ⏭️  Already empty: ${collectionName}`);
        }
        cleaned++;
      } catch (error: any) {
        if (error.codeName === 'NamespaceNotFound') {
          console.log(`  ⏭️  Collection not found: ${collectionName}`);
        } else {
          console.error(`  ✗ Error cleaning ${collectionName}:`, error.message);
          errors++;
        }
      }
    }

    console.log(`\n✓ Cleanup complete!`);
    console.log(`   Cleaned: ${cleaned} collections`);
    if (errors > 0) {
      console.log(`   Errors: ${errors} collections`);
    }

  } catch (error: any) {
    console.error("Cleanup failed:", error);
    throw error;
  }
}

// Run cleanup if called directly
if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes('clean-database-safe')) {
  cleanDatabaseSafe()
    .then(() => {
      console.log("\n✓ Safe database cleanup completed!");
      process.exit(0);
    })
    .catch((error) => {
      console.error("\n✗ Safe database cleanup failed:", error);
      process.exit(1);
    });
}

export { cleanDatabaseSafe };

