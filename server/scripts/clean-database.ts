// Script to clean MongoDB database - removes all collections and data
import { mongoose } from "../db";

async function cleanDatabase() {
  console.log("⚠️  WARNING: This will DELETE ALL DATA from the database!");
  console.log("⚠️  This action cannot be undone!\n");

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
    const collectionNames = collections.map(c => c.name);

    if (collectionNames.length === 0) {
      console.log("✓ Database is already empty.");
      return;
    }

    console.log(`Found ${collectionNames.length} collections:`);
    collectionNames.forEach(name => {
      console.log(`  - ${name}`);
    });
    console.log("");

    // Drop all collections
    console.log("Dropping all collections...");
    let dropped = 0;
    let errors = 0;

    for (const collectionName of collectionNames) {
      try {
        // Skip system collections
        if (collectionName.startsWith('system.')) {
          console.log(`  ⏭️  Skipping system collection: ${collectionName}`);
          continue;
        }

        await db.collection(collectionName).drop();
        console.log(`  ✓ Dropped: ${collectionName}`);
        dropped++;
      } catch (error: any) {
        // Collection might not exist or already dropped
        if (error.codeName === 'NamespaceNotFound') {
          console.log(`  ⏭️  Already removed: ${collectionName}`);
        } else {
          console.error(`  ✗ Error dropping ${collectionName}:`, error.message);
          errors++;
        }
      }
    }

    console.log(`\n✓ Cleanup complete!`);
    console.log(`   Dropped: ${dropped} collections`);
    if (errors > 0) {
      console.log(`   Errors: ${errors} collections`);
    }

    // Verify cleanup
    const remainingCollections = await db.listCollections().toArray();
    const remainingNames = remainingCollections
      .map(c => c.name)
      .filter(name => !name.startsWith('system.'));

    if (remainingNames.length === 0) {
      console.log("\n✓ Database is now empty (excluding system collections)");
    } else {
      console.log(`\n⚠️  ${remainingNames.length} collections still exist:`);
      remainingNames.forEach(name => console.log(`  - ${name}`));
    }

  } catch (error: any) {
    console.error("Cleanup failed:", error);
    throw error;
  }
}

// Run cleanup if called directly
if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes('clean-database')) {
  // Add a small delay to show the warning
  console.log("Starting database cleanup in 2 seconds...");
  console.log("Press Ctrl+C to cancel\n");
  
  setTimeout(() => {
    cleanDatabase()
      .then(() => {
        console.log("\n✓ Database cleanup completed successfully!");
        process.exit(0);
      })
      .catch((error) => {
        console.error("\n✗ Database cleanup failed:", error);
        process.exit(1);
      });
  }, 2000);
}

export { cleanDatabase };

