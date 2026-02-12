/**
 * Device Mapping Cleanup Script
 * 
 * This script finds and fixes device mapping issues:
 * - Employees with null/empty biometricId
 * - Duplicate biometricIds across employees
 * - Orphaned unmapped logs
 * 
 * Run with: npx ts-node server/scripts/cleanup-device-mappings.ts [companyId] [--dry-run]
 * 
 * @module scripts/cleanup-device-mappings
 */

import mongoose from 'mongoose';
import { config } from 'dotenv';
config();

// ============================================================================
// TYPES
// ============================================================================

interface CleanupReport {
  companyId: string;
  nullMappings: {
    count: number;
    employees: Array<{ id: number; name: string; employeeId?: string }>;
  };
  duplicates: {
    count: number;
    conflicts: Array<{
      biometricId: string;
      employees: Array<{ id: number; name: string }>;
    }>;
  };
  orphanedUnmappedLogs: {
    count: number;
    biometricIds: string[];
  };
  autoFixed: {
    employeeIdTooBiometric: number;  // Used employeeId as biometricId where null
  };
  errors: string[];
}

// ============================================================================
// MAIN FUNCTION
// ============================================================================

async function cleanupDeviceMappings(
  companyId?: string,
  dryRun: boolean = true
): Promise<CleanupReport[]> {
  const reports: CleanupReport[] = [];

  // Connect to MongoDB
  const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('DATABASE_URL or MONGODB_URI not set');
  }

  await mongoose.connect(mongoUri);
  console.log('Connected to MongoDB');

  try {
    const EmployeeModel = mongoose.model('Employee');
    const DeviceUnmappedLogModel = mongoose.model('DeviceUnmappedLog');

    // Get companies to process
    const companyIds: string[] = companyId
      ? [companyId]
      : await EmployeeModel.distinct('companyId');

    console.log(`Processing ${companyIds.length} companies...`);

    for (const cId of companyIds) {
      console.log(`\n========== Company: ${cId} ==========`);
      
      const report: CleanupReport = {
        companyId: cId,
        nullMappings: { count: 0, employees: [] },
        duplicates: { count: 0, conflicts: [] },
        orphanedUnmappedLogs: { count: 0, biometricIds: [] },
        autoFixed: { employeeIdTooBiometric: 0 },
        errors: [],
      };

      // ========== Find Null Mappings ==========
      const employeesWithNullBiometric = await EmployeeModel.find({
        companyId: cId,
        $or: [
          { biometricId: null },
          { biometricId: '' },
          { biometricId: { $exists: false } },
        ],
      }).lean();

      report.nullMappings.count = employeesWithNullBiometric.length;
      report.nullMappings.employees = employeesWithNullBiometric.map((e: any) => ({
        id: e.id,
        name: `${e.firstName || ''} ${e.lastName || ''}`.trim() || `Employee ${e.id}`,
        employeeId: e.employeeId,
      }));

      console.log(`  Null mappings: ${report.nullMappings.count}`);

      // ========== Find Duplicates ==========
      const duplicates = await EmployeeModel.aggregate([
        { $match: { companyId: cId, biometricId: { $nin: [null, ''] } } },
        {
          $group: {
            _id: '$biometricId',
            employees: {
              $push: { id: '$id', firstName: '$firstName', lastName: '$lastName' },
            },
            count: { $sum: 1 },
          },
        },
        { $match: { count: { $gt: 1 } } },
      ]);

      report.duplicates.count = duplicates.length;
      report.duplicates.conflicts = duplicates.map((d: any) => ({
        biometricId: d._id,
        employees: d.employees.map((e: any) => ({
          id: e.id,
          name: `${e.firstName || ''} ${e.lastName || ''}`.trim() || `Employee ${e.id}`,
        })),
      }));

      console.log(`  Duplicate biometricIds: ${report.duplicates.count}`);

      // ========== Find Orphaned Unmapped Logs ==========
      // Get all biometricIds that are now mapped
      const allMappedBiometricIds = await EmployeeModel.distinct('biometricId', {
        companyId: cId,
        biometricId: { $nin: [null, ''] },
      });

      // Find unmapped logs that reference now-mapped biometricIds
      const orphanedLogs = await DeviceUnmappedLogModel.find({
        companyId: cId,
        biometricId: { $in: allMappedBiometricIds },
      }).distinct('biometricId');

      report.orphanedUnmappedLogs.count = orphanedLogs.length;
      report.orphanedUnmappedLogs.biometricIds = orphanedLogs;

      console.log(`  Orphaned unmapped logs: ${report.orphanedUnmappedLogs.count}`);

      // ========== Auto-Fix: Use employeeId as biometricId where null ==========
      if (!dryRun) {
        for (const emp of employeesWithNullBiometric) {
          const empData = emp as any;
          if (empData.employeeId && String(empData.employeeId).trim()) {
            const employeeIdAsString = String(empData.employeeId).trim();
            
            // Check if this employeeId is already used as a biometricId
            const existing = await EmployeeModel.findOne({
              companyId: cId,
              biometricId: employeeIdAsString,
              id: { $ne: empData.id },
            });

            if (!existing) {
              try {
                await EmployeeModel.updateOne(
                  { companyId: cId, id: empData.id },
                  { $set: { biometricId: employeeIdAsString } }
                );
                report.autoFixed.employeeIdTooBiometric++;
                console.log(`    Auto-fixed: Employee ${empData.id} -> biometricId = ${employeeIdAsString}`);
              } catch (e: any) {
                report.errors.push(`Failed to auto-fix employee ${empData.id}: ${e.message}`);
              }
            }
          }
        }

        // Clean up orphaned unmapped logs
        if (orphanedLogs.length > 0) {
          const deleteResult = await DeviceUnmappedLogModel.deleteMany({
            companyId: cId,
            biometricId: { $in: orphanedLogs },
          });
          console.log(`    Deleted ${deleteResult.deletedCount} orphaned unmapped logs`);
        }
      }

      console.log(`  Auto-fixed (employeeId -> biometricId): ${report.autoFixed.employeeIdTooBiometric}`);

      reports.push(report);
    }

    return reports;
  } finally {
    await mongoose.disconnect();
    console.log('\nDisconnected from MongoDB');
  }
}

// ============================================================================
// CLI ENTRY POINT
// ============================================================================

async function main() {
  const args = process.argv.slice(2);
  const companyId = args.find((a) => !a.startsWith('--')) || undefined;
  const dryRun = !args.includes('--execute');

  console.log('======================================');
  console.log('Device Mapping Cleanup Script');
  console.log('======================================');
  console.log(`Mode: ${dryRun ? 'DRY RUN (no changes)' : 'EXECUTE (will make changes)'}`);
  console.log(`Company: ${companyId || 'ALL'}`);
  console.log('');

  if (dryRun) {
    console.log('To actually make changes, run with --execute flag');
    console.log('');
  }

  try {
    const reports = await cleanupDeviceMappings(companyId, dryRun);

    console.log('\n======================================');
    console.log('SUMMARY');
    console.log('======================================');

    let totalNull = 0;
    let totalDuplicates = 0;
    let totalOrphans = 0;
    let totalFixed = 0;
    let totalErrors = 0;

    for (const report of reports) {
      totalNull += report.nullMappings.count;
      totalDuplicates += report.duplicates.count;
      totalOrphans += report.orphanedUnmappedLogs.count;
      totalFixed += report.autoFixed.employeeIdTooBiometric;
      totalErrors += report.errors.length;

      if (report.errors.length > 0) {
        console.log(`\nErrors for ${report.companyId}:`);
        report.errors.forEach((e) => console.log(`  - ${e}`));
      }
    }

    console.log(`\nTotal companies processed: ${reports.length}`);
    console.log(`Total null mappings: ${totalNull}`);
    console.log(`Total duplicate biometricIds: ${totalDuplicates}`);
    console.log(`Total orphaned unmapped logs: ${totalOrphans}`);
    console.log(`Total auto-fixed: ${totalFixed}`);
    console.log(`Total errors: ${totalErrors}`);

    // Output detailed report as JSON if verbose
    if (args.includes('--verbose')) {
      console.log('\n======================================');
      console.log('DETAILED REPORT (JSON)');
      console.log('======================================');
      console.log(JSON.stringify(reports, null, 2));
    }

    process.exit(totalErrors > 0 ? 1 : 0);
  } catch (error: any) {
    console.error('Fatal error:', error.message);
    process.exit(1);
  }
}

// Only run if called directly
if (require.main === module) {
  main();
}

export { cleanupDeviceMappings, CleanupReport };
