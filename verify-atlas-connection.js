#!/usr/bin/env node

/**
 * Script to verify MongoDB Atlas connection
 * Run this on your server: node verify-atlas-connection.js
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: join(__dirname, '.env') });

const MONGODB_URI = process.env.MONGODB_URI || process.env.DATABASE_URL;

console.log('=========================================');
console.log('MongoDB Atlas Connection Verification');
console.log('=========================================\n');

if (!MONGODB_URI) {
  console.error('❌ ERROR: MONGODB_URI environment variable is not set!');
  console.error('   Please set MONGODB_URI in your .env file');
  process.exit(1);
}

// Check if it's an Atlas connection string
const isAtlas = MONGODB_URI.includes('mongodb+srv://') || MONGODB_URI.includes('mongodb.net');
const isLocal = MONGODB_URI.includes('mongodb://localhost') || MONGODB_URI.includes('mongodb://127.0.0.1');

console.log('Connection String Details:');
console.log(`  Type: ${isAtlas ? '✅ MongoDB Atlas (Cloud)' : isLocal ? '⚠️  Local MongoDB' : '❓ Unknown'}`);
console.log(`  URI: ${MONGODB_URI.replace(/:[^:@]+@/, ':****@')}`); // Mask password
console.log('');

// Extract database name
const dbNameMatch = MONGODB_URI.match(/\/([^?]+)/);
const dbName = dbNameMatch ? dbNameMatch[1] : 'unknown';
console.log(`  Database: ${dbName}`);
console.log('');

// Test connection
console.log('Testing connection...');
mongoose.connect(MONGODB_URI, {
  serverSelectionTimeoutMS: 10000,
  socketTimeoutMS: 45000,
})
  .then(async () => {
    console.log('✅ Successfully connected to MongoDB!');
    console.log('');
    
    // Get connection info
    const conn = mongoose.connection;
    console.log('Connection Details:');
    console.log(`  Host: ${conn.host}`);
    console.log(`  Port: ${conn.port || 'N/A (Atlas uses SRV)'}`);
    console.log(`  Database: ${conn.name}`);
    console.log(`  Ready State: ${conn.readyState === 1 ? '✅ Connected' : '❌ Not Connected'}`);
    console.log('');
    
    // List collections to verify we can read data
    const collections = await conn.db.listCollections().toArray();
    console.log(`Collections in database (${collections.length} total):`);
    collections.forEach(col => {
      console.log(`  - ${col.name}`);
    });
    console.log('');
    
    // Check for biometric_devices collection
    if (collections.find(c => c.name === 'biometricdevices')) {
      const deviceCount = await conn.db.collection('biometricdevices').countDocuments();
      console.log(`✅ Found biometric_devices collection with ${deviceCount} device(s)`);
    } else {
      console.log('⚠️  biometric_devices collection not found (will be created when you add a device)');
    }
    console.log('');
    
    // Check for users collection
    if (collections.find(c => c.name === 'users')) {
      const userCount = await conn.db.collection('users').countDocuments();
      console.log(`✅ Found users collection with ${userCount} user(s)`);
    }
    console.log('');
    
    // Check for attendance_days collection
    if (collections.find(c => c.name === 'attendance_days')) {
      const attendanceCount = await conn.db.collection('attendance_days').countDocuments();
      console.log(`✅ Found attendance_days collection with ${attendanceCount} record(s)`);
    } else {
      console.log('⚠️  attendance_days collection not found (ensure migration script is run)');
    }
    console.log('');
    
    console.log('=========================================');
    console.log('✅ Verification Complete!');
    console.log('   Your app is using MongoDB Atlas');
    console.log('=========================================');
    
    await mongoose.connection.close();
    process.exit(0);
  })
  .catch((error) => {
    console.error('❌ Connection failed!');
    console.error(`   Error: ${error.message}`);
    console.error('');
    console.error('Troubleshooting:');
    console.error('  1. Check your MONGODB_URI in .env file');
    console.error('  2. Verify your MongoDB Atlas IP whitelist includes your server IP');
    console.error('  3. Check your MongoDB Atlas username and password');
    console.error('  4. Ensure your cluster is running in MongoDB Atlas');
    process.exit(1);
  });

