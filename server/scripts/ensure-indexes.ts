/**
 * Ensure Indexes Script
 * 
 * Creates and updates indexes for all attendance-related collections.
 * Run periodically or on deployment to ensure optimal query performance.
 * 
 * Usage: npx ts-node server/scripts/ensure-indexes.ts
 * 
 * @module scripts/ensure-indexes
 */

import mongoose from 'mongoose';
import { config } from 'dotenv';
config();

interface IndexOptions {
  unique?: boolean;
  sparse?: boolean;
  name?: string;
  partialFilterExpression?: Record<string, unknown>;
}

interface IndexSpec {
  collection: string;
  indexes: Array<{
    keys: Record<string, 1 | -1>;
    options?: IndexOptions;
  }>;
}

const INDEXES: IndexSpec[] = [
  // Raw Attendance Logs - Performance Critical
  {
    collection: 'raw_attendance_logs',
    indexes: [
      // Unique constraint: prevent duplicate punches
      {
        keys: { companyId: 1, deviceId: 1, deviceUserId: 1, punchTimeUTC: 1 },
        options: { unique: true, name: 'unique_punch' },
      },
      // Unprocessed punches for retry
      {
        keys: { companyId: 1, isProcessed: 1, receivedAt: 1 },
        options: { name: 'unprocessed_lookup' },
      },
      // Rejection analysis
      {
        keys: { companyId: 1, rejectedReason: 1, receivedAt: -1 },
        options: { name: 'rejection_analysis' },
      },
      // Employee punch lookup
      {
        keys: { companyId: 1, employeeId: 1, punchTimeUTC: 1 },
        options: { name: 'employee_punches' },
      },
      // Recent punches for device
      {
        keys: { companyId: 1, deviceId: 1, receivedAt: -1 },
        options: { name: 'device_recent' },
      },
      // Valid punches query
      {
        keys: { companyId: 1, isValid: 1, punchTimeUTC: 1 },
        options: { name: 'valid_punches' },
      },
      // Stats queries
      {
        keys: { companyId: 1, receivedAt: 1 },
        options: { name: 'stats_timerange' },
      },
    ],
  },

  // Attendance Days (Engine v2)
  {
    collection: 'attendancedayengines',
    indexes: [
      // Primary unique constraint
      {
        keys: { companyId: 1, employeeId: 1, workDate: 1 },
        options: { unique: true, name: 'unique_day' },
      },
      // Daily reports (with pagination support)
      {
        keys: { companyId: 1, workDate: -1, _id: -1 },
        options: { name: 'daily_report_paginated' },
      },
      // Employee history
      {
        keys: { companyId: 1, employeeId: 1, workDate: -1 },
        options: { name: 'employee_history' },
      },
      // Status filtering
      {
        keys: { companyId: 1, status: 1, workDate: 1 },
        options: { name: 'status_filter' },
      },
      // Absent records for re-evaluation
      {
        keys: { status: 1, workDate: 1, isLocked: 1 },
        options: { name: 'absent_reeval' },
      },
    ],
  },

  // Attendance Sessions (Engine v2)
  {
    collection: 'attendancesessionengines',
    indexes: [
      // One active session per employee
      {
        keys: { companyId: 1, employeeId: 1, state: 1 },
        options: { name: 'active_session' },
      },
      // Session lookup by work date
      {
        keys: { companyId: 1, workDate: 1 },
        options: { name: 'session_by_date' },
      },
      // Stuck session detection
      {
        keys: { state: 1, punchInTime: 1 },
        options: { name: 'stuck_sessions' },
      },
    ],
  },

  // Reconciliation Reports
  {
    collection: 'reconciliation_reports',
    indexes: [
      // Company reports by time
      {
        keys: { companyId: 1, runAt: -1 },
        options: { name: 'company_reports' },
      },
      // All reports by time (admin view)
      {
        keys: { runAt: -1 },
        options: { name: 'all_reports' },
      },
    ],
  },

  // Attendance Alerts
  {
    collection: 'attendance_alerts',
    indexes: [
      // Company alerts (unacknowledged first)
      {
        keys: { companyId: 1, acknowledged: 1, createdAt: -1 },
        options: { name: 'company_alerts' },
      },
      // Alert type analysis
      {
        keys: { companyId: 1, type: 1, createdAt: -1 },
        options: { name: 'alert_type' },
      },
      // Severity monitoring
      {
        keys: { severity: 1, acknowledged: 1, createdAt: -1 },
        options: { name: 'severity_monitoring' },
      },
    ],
  },

  // Device Unmapped Logs
  {
    collection: 'device_unmapped_logs',
    indexes: [
      // Unmapped lookup
      {
        keys: { companyId: 1, biometricId: 1 },
        options: { name: 'unmapped_lookup' },
      },
      // Recent unmapped
      {
        keys: { companyId: 1, createdAt: -1 },
        options: { name: 'recent_unmapped' },
      },
      // Dedup
      {
        keys: { deviceLogHash: 1, companyId: 1 },
        options: { name: 'unmapped_dedup' },
      },
    ],
  },

  // Employees - Additional Performance Indexes
  {
    collection: 'employees',
    indexes: [
      // Fast biometric lookup
      {
        keys: { biometricId: 1, companyId: 1 },
        options: { sparse: true, name: 'biometric_lookup' },
      },
      // Active employees by department
      {
        keys: { companyId: 1, status: 1, departmentId: 1 },
        options: { name: 'active_by_dept' },
      },
    ],
  },

  // Biometric Devices
  {
    collection: 'biometricdevices',
    indexes: [
      // Device by push ID
      {
        keys: { pushDeviceId: 1 },
        options: {
          unique: true,
          sparse: true,
          partialFilterExpression: { pushDeviceId: { $exists: true, $ne: null } },
          name: 'push_device_id',
        },
      },
      // Last sync monitoring
      {
        keys: { companyId: 1, lastSeenAt: -1 },
        options: { name: 'device_health' },
      },
    ],
  },
];

async function ensureIndexes(): Promise<void> {
  const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('DATABASE_URL or MONGODB_URI not set');
  }

  await mongoose.connect(mongoUri);
  console.log('Connected to MongoDB');

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database not available');
  }

  let created = 0;
  let skipped = 0;
  let errors = 0;

  for (const spec of INDEXES) {
    console.log(`\nProcessing collection: ${spec.collection}`);

    // Check if collection exists
    const collections = await db.listCollections({ name: spec.collection }).toArray();
    if (collections.length === 0) {
      console.log(`  Collection ${spec.collection} does not exist, skipping...`);
      continue;
    }

    const collection = db.collection(spec.collection);

    for (const indexDef of spec.indexes) {
      try {
        const indexName = indexDef.options?.name || Object.keys(indexDef.keys).join('_');
        
        // Check if index already exists
        const existingIndexes = await collection.indexes();
        const exists = existingIndexes.some((idx: any) => idx.name === indexName);

        if (exists) {
          console.log(`  ✓ Index ${indexName} already exists`);
          skipped++;
        } else {
          await collection.createIndex(indexDef.keys, indexDef.options || {});
          console.log(`  + Created index ${indexName}`);
          created++;
        }
      } catch (error: any) {
        console.error(`  ✗ Error creating index: ${error.message}`);
        errors++;
      }
    }
  }

  console.log('\n========================================');
  console.log('INDEX CREATION SUMMARY');
  console.log('========================================');
  console.log(`Created: ${created}`);
  console.log(`Already exists: ${skipped}`);
  console.log(`Errors: ${errors}`);

  await mongoose.disconnect();
  console.log('\nDisconnected from MongoDB');
}

// Run if called directly
if (require.main === module) {
  ensureIndexes()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error('Fatal error:', error);
      process.exit(1);
    });
}

export { ensureIndexes };
