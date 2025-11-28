import { MongoClient } from 'mongodb';
import readline from 'readline';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync, existsSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Get MongoDB connection string
function getMongoConnectionString() {
  // Check for command line argument first
  const args = process.argv.slice(2);
  const connectionArg = args.find(arg => arg.startsWith('mongodb://') || arg.startsWith('mongodb+srv://'));
  if (connectionArg) {
    return connectionArg;
  }
  
  // Try to read from .env file
  const envPath = join(__dirname, '..', '.env');
  if (existsSync(envPath)) {
    const envContent = readFileSync(envPath, 'utf-8');
    const mongoMatch = envContent.match(/MONGODB_URI=(.+)/);
    if (mongoMatch && mongoMatch[1]) {
      const uri = mongoMatch[1].trim();
      return uri; // Use the connection string from .env (can be Atlas or local)
    }
  }
  
  // Default to local MongoDB
  console.log('⚠️  No MONGODB_URI found in .env file. Using local MongoDB.');
  return 'mongodb://localhost:27017';
}

// Create readline interface for user input
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

// Ask for confirmation
function askConfirmation(question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      resolve(answer.toLowerCase().trim());
    });
  });
}

async function cleanDatabase() {
  const connectionString = getMongoConnectionString();
  // Allow database name to be specified as command line argument
  const args = process.argv.slice(2).filter(arg => !arg.startsWith('mongodb://') && !arg.startsWith('mongodb+srv://'));
  const dbName = args[0] || 'test';
  
  console.log('\n🔍 MongoDB Database Cleaner');
  console.log('=' .repeat(50));
  // Mask password in connection string for security
  const maskedConnection = connectionString.includes('@') 
    ? connectionString.replace(/:\/\/[^:]+:[^@]+@/, '://***:***@')
    : connectionString;
  console.log(`Connection: ${maskedConnection}`);
  console.log(`Target Database: ${dbName}`);
  if (connectionString.includes('mongodb+srv://')) {
    console.log(`📍 Connected to: MongoDB Atlas (Cloud)`);
  } else if (connectionString.includes('localhost')) {
    console.log(`📍 Connected to: Local MongoDB`);
  }
  console.log('=' .repeat(50));
  
  // Safety confirmation
  const confirmation = await askConfirmation(
    `\n⚠️  WARNING: This will PERMANENTLY DELETE the "${dbName}" database!\n` +
    `   All data in this database will be lost and cannot be recovered.\n\n` +
    `   Type "yes" or "y" to confirm, or anything else to cancel: `
  );
  
  if (confirmation !== 'yes' && confirmation !== 'y') {
    console.log('\n❌ Operation cancelled. Database was not modified.');
    rl.close();
    process.exit(0);
  }
  
  let client;
  
  try {
    console.log('\n📡 Connecting to MongoDB...');
    client = new MongoClient(connectionString, {
      serverSelectionTimeoutMS: 5000,
    });
    
    await client.connect();
    console.log('✅ Connected to MongoDB successfully');
    
    // List all databases to confirm we're connected
    const adminDb = client.db().admin();
    const dbList = await adminDb.listDatabases();
    const dbNames = dbList.databases.map(db => db.name);
    
    console.log(`\n📋 Databases with data: ${dbNames.join(', ')}`);
    console.log(`   (Note: Empty databases may not appear in this list)`);
    
    // Safety check: Warn if StaffSynth database exists (production)
    if (dbNames.includes('StaffSynth') || dbNames.includes('staffsynth')) {
      console.log(`\n⚠️  WARNING: Production database "StaffSynth" detected!`);
      console.log(`   This script will ONLY clean the "${dbName}" database.`);
      console.log(`   The StaffSynth database will NOT be touched.\n`);
    }
    
    // Extra safety check: Prevent cleaning StaffSynth database
    if (dbName === 'StaffSynth' || dbName === 'staffsynth') {
      console.log(`\n❌ ERROR: Cannot clean production database "StaffSynth"!`);
      console.log(`   This is a safety measure to prevent accidental data loss.`);
      console.log(`   If you really need to clean it, modify the script manually.\n`);
      rl.close();
      await client.close();
      process.exit(1);
    }
    
    // Try to access the database even if it doesn't appear in listDatabases()
    // (Empty databases may not appear in the list, but can still be accessed and dropped)
    const db = client.db(dbName);
    let collections = [];
    let databaseAccessible = false;
    
    try {
      collections = await db.listCollections().toArray();
      databaseAccessible = true;
    } catch (error) {
      // Database might not exist or be inaccessible
      databaseAccessible = false;
    }
    
    // If database is not in the list and we can't access it, it probably doesn't exist
    if (!dbNames.includes(dbName) && !databaseAccessible) {
      console.log(`\n⚠️  Database "${dbName}" does not exist or cannot be accessed.`);
      console.log(`\n💡 Available databases you can clean:`);
      const userDatabases = dbNames.filter(name => 
        !name.startsWith('admin') && 
        !name.startsWith('config') && 
        !name.startsWith('local')
      );
      
      if (userDatabases.length === 0) {
        console.log(`   (no user databases found)`);
      } else {
        userDatabases.forEach(name => {
          const marker = (name === 'StaffSynth' || name === 'staffsynth') ? ' ⚠️  PRODUCTION' : '';
          console.log(`   - ${name}${marker}`);
        });
      }
      
      console.log(`\n💡 To clean a different database, run:`);
      console.log(`   npm run clean-db <database-name>`);
      console.log(`   Example: npm run clean-db mydatabase`);
      rl.close();
      await client.close();
      process.exit(0);
    }
    
    // If database exists but is empty (not in listDatabases), inform user
    if (databaseAccessible && !dbNames.includes(dbName)) {
      console.log(`\n📊 Database "${dbName}" exists but is empty (no collections with data).`);
      console.log(`   Will proceed to drop the empty database.`);
    }
    
    const collectionNames = collections.map(c => c.name);
    
    console.log(`\n📊 Database "${dbName}" contains ${collections.length} collection(s):`);
    if (collectionNames.length > 0) {
      collectionNames.forEach(name => console.log(`   - ${name}`));
    } else {
      console.log('   (no collections)');
    }
    
    // Final confirmation
    const finalConfirmation = await askConfirmation(
      `\n⚠️  Final confirmation: Drop database "${dbName}" with ${collections.length} collection(s)? (yes/y): `
    );
    
    if (finalConfirmation !== 'yes' && finalConfirmation !== 'y') {
      console.log('\n❌ Operation cancelled. Database was not modified.');
      rl.close();
      await client.close();
      process.exit(0);
    }
    
    // Drop the database
    console.log(`\n🗑️  Dropping database "${dbName}"...`);
    await db.dropDatabase();
    
    console.log('\n✅ Database "test" cleared successfully!');
    console.log('=' .repeat(50));
    
  } catch (error) {
    console.error('\n❌ Error occurred:');
    console.error(error.message);
    
    if (error.message.includes('ECONNREFUSED') || error.message.includes('timeout')) {
      console.error('\n💡 Tip: Make sure MongoDB is running on your local machine.');
      console.error('   You can start it with: mongod (or as a service)');
    }
    
    rl.close();
    process.exit(1);
  } finally {
    if (client) {
      await client.close();
      console.log('\n🔌 Disconnected from MongoDB');
    }
    rl.close();
  }
}

// Run the script
cleanDatabase().catch((error) => {
  console.error('Fatal error:', error);
  rl.close();
  process.exit(1);
});

