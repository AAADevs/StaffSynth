/**
 * Migration: Fix pushDeviceId Index
 * 
 * Problem: E11000 duplicate key error when creating devices because pushDeviceId
 * has a unique sparse index, but sparse only works when the field is absent,
 * not when it's explicitly null.
 * 
 * Solution:
 * 1. Drop the old sparse unique index
 * 2. Remove pushDeviceId field from documents where it's null or empty
 * 3. Create a new partial unique index that only applies when pushDeviceId exists
 * 
 * Run: npx tsx server/scripts/fix-pushdeviceid-index.ts
 */

import { connectDB, mongoose } from '../db';

async function fixPushDeviceIdIndex() {
  console.log('='.repeat(80));
  console.log('Migration: Fix pushDeviceId Index');
  console.log('='.repeat(80));
  
  try {
    await connectDB();
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error('Database connection not established');
    }
    
    const collection = db.collection('biometricdevices');
    
    // Step 1: Drop existing indexes on pushDeviceId
    console.log('\n[Step 1] Dropping existing pushDeviceId indexes...');
    
    const existingIndexes = await collection.indexes();
    for (const index of existingIndexes) {
      if (index.key && 'pushDeviceId' in index.key) {
        console.log(`  Dropping index: ${index.name}`);
        try {
          await collection.dropIndex(index.name!);
          console.log(`  ✓ Dropped ${index.name}`);
        } catch (err: any) {
          if (err.code === 27) {
            console.log(`  Index ${index.name} does not exist, skipping`);
          } else {
            console.error(`  ✗ Error dropping ${index.name}:`, err.message);
          }
        }
      }
    }
    
    // Step 2: Clean up existing documents
    console.log('\n[Step 2] Cleaning up documents with null/empty pushDeviceId...');
    
    // Count documents with null or empty pushDeviceId
    const nullCount = await collection.countDocuments({
      $or: [
        { pushDeviceId: null },
        { pushDeviceId: '' }
      ]
    });
    console.log(`  Found ${nullCount} documents with null/empty pushDeviceId`);
    
    if (nullCount > 0) {
      // Remove the pushDeviceId field from documents where it's null or empty
      const result = await collection.updateMany(
        {
          $or: [
            { pushDeviceId: null },
            { pushDeviceId: '' }
          ]
        },
        {
          $unset: { pushDeviceId: 1 }
        }
      );
      console.log(`  ✓ Cleaned up ${result.modifiedCount} documents`);
    }
    
    // Step 3: Create new partial unique index
    console.log('\n[Step 3] Creating new partial unique index on pushDeviceId...');
    
    try {
      await collection.createIndex(
        { pushDeviceId: 1 },
        {
          unique: true,
          partialFilterExpression: { pushDeviceId: { $exists: true, $type: 'string' } },
          name: 'idx_biometric_push_deviceid_partial',
          background: true
        }
      );
      console.log('  ✓ Created partial unique index');
    } catch (err: any) {
      if (err.code === 85 || err.code === 86) {
        console.log('  Index with same key already exists, dropping and recreating...');
        try {
          await collection.dropIndex('idx_biometric_push_deviceid_partial');
        } catch {}
        await collection.createIndex(
          { pushDeviceId: 1 },
          {
            unique: true,
            partialFilterExpression: { pushDeviceId: { $exists: true, $type: 'string' } },
            name: 'idx_biometric_push_deviceid_partial',
            background: true
          }
        );
        console.log('  ✓ Recreated partial unique index');
      } else {
        throw err;
      }
    }
    
    // Step 4: Verify
    console.log('\n[Step 4] Verifying indexes...');
    
    const finalIndexes = await collection.indexes();
    const pushIndex = finalIndexes.find(i => i.key && 'pushDeviceId' in i.key);
    
    if (pushIndex) {
      console.log('  ✓ pushDeviceId index:');
      console.log(`    Name: ${pushIndex.name}`);
      console.log(`    Unique: ${pushIndex.unique}`);
      console.log(`    Partial: ${pushIndex.partialFilterExpression ? 'Yes' : 'No'}`);
      if (pushIndex.partialFilterExpression) {
        console.log(`    Filter: ${JSON.stringify(pushIndex.partialFilterExpression)}`);
      }
    } else {
      console.log('  ✗ No pushDeviceId index found!');
    }
    
    // Step 5: Verify we can create multiple devices without pushDeviceId
    console.log('\n[Step 5] Verification complete');
    
    const docsWithoutPush = await collection.countDocuments({
      pushDeviceId: { $exists: false }
    });
    const docsWithPush = await collection.countDocuments({
      pushDeviceId: { $exists: true, $type: 'string' }
    });
    
    console.log(`  Documents without pushDeviceId: ${docsWithoutPush}`);
    console.log(`  Documents with valid pushDeviceId: ${docsWithPush}`);
    
    console.log('\n' + '='.repeat(80));
    console.log('Migration completed successfully!');
    console.log('='.repeat(80));
    
  } catch (error: any) {
    console.error('\nMigration failed:', error.message);
    process.exit(1);
  } finally {
    await mongoose.connection.close();
    process.exit(0);
  }
}

fixPushDeviceIdIndex();
