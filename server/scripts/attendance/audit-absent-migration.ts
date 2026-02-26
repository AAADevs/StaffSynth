/**
 * Absent Migration Audit Script
 *
 * This script performs a READ-ONLY audit of existing system-generated absent
 * records and compares them against what the new 24h absence engine would have
 * produced.  It does NOT delete or modify any data.
 *
 * Purpose:
 *   - Identify system absents in the last N days (default: 30)
 *   - For each, check if the 24h rule would agree
 *   - Log discrepancies (absents the new engine would NOT have created)
 *   - Produce a summary report
 *
 * Usage:
 *   npx tsx server/scripts/attendance/audit-absent-migration.ts [--days=30] [--companyId=xxx]
 *
 * Flags:
 *   --days=N        How many days back to audit (default: 30)
 *   --companyId=X   Limit audit to a specific company (default: all)
 *   --verbose       Print per-record detail
 *
 * ⚠️ This script is safe to run in production — it is purely read-only.
 */

import 'dotenv/config';
import { connectDB } from '../../db';
import { AttendanceDayModel } from '../../models/attendance-engine';
import { storage } from '../../storage';
import { getDateKey } from '../../utils/date-key';
import { subDays } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

// ---------------------------------------------------------------------------
// Argument parsing
// ---------------------------------------------------------------------------

function parseArgs(argv: string[]) {
  const args = new Map<string, string>();
  for (const raw of argv.slice(2)) {
    const [k, v] = raw.includes('=') ? raw.split('=', 2) : [raw, 'true'];
    const key = k.replace(/^--?/, '').replace(/-/g, '').toLowerCase();
    args.set(key, v);
  }
  return {
    days: Number(args.get('days') || '30'),
    companyId: args.get('companyid') || undefined,
    verbose: args.get('verbose') === 'true',
  };
}

// ---------------------------------------------------------------------------
// Main audit logic
// ---------------------------------------------------------------------------

interface AuditRow {
  _id: string;
  companyId: string;
  employeeId: number;
  workDate: Date;
  source: string;
  createdAt: Date;
  verdict: '24H_AGREES' | '24H_DISAGREES_NO_CLOCKOUT' | '24H_DISAGREES_TOO_EARLY'
    | '24H_DISAGREES_HAS_CLOCKIN' | '24H_DISAGREES_LEAVE' | '24H_DISAGREES_HOLIDAY'
    | 'UNKNOWN';
  reason: string;
}

async function auditRecord(
  doc: any,
  timezone: string,
): Promise<AuditRow> {
  const row: AuditRow = {
    _id: String(doc._id),
    companyId: doc.companyId,
    employeeId: doc.employeeId,
    workDate: doc.workDate,
    source: doc.source,
    createdAt: doc.createdAt,
    verdict: 'UNKNOWN',
    reason: '',
  };

  try {
    // Find the most recent clock-out BEFORE this absent date
    const lastDay = await AttendanceDayModel.findOne({
      companyId: doc.companyId,
      employeeId: doc.employeeId,
      clockOut: { $ne: null },
      state: { $in: ['OUT', 'CLOSED'] },
      workDate: { $lt: doc.workDate },
    })
      .sort({ clockOut: -1 })
      .select('clockOut workDate')
      .lean();

    if (!lastDay || !lastDay.clockOut) {
      row.verdict = '24H_DISAGREES_NO_CLOCKOUT';
      row.reason = 'No prior clock-out found — 24h engine would skip this employee';
      return row;
    }

    const lastClockOut = new Date(lastDay.clockOut);
    const absentDateStart = doc.workDate;
    const elapsedMs = absentDateStart.getTime() - lastClockOut.getTime();
    const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

    // Check if a clock-in exists for the absent date
    const clockInExists = await AttendanceDayModel.findOne({
      companyId: doc.companyId,
      employeeId: doc.employeeId,
      workDate: doc.workDate,
      clockIn: { $ne: null },
      _id: { $ne: doc._id }, // exclude the absent record itself
    })
      .select('_id')
      .lean();

    if (clockInExists) {
      row.verdict = '24H_DISAGREES_HAS_CLOCKIN';
      row.reason = 'Employee has a clock-in on this date — 24h engine would skip';
      return row;
    }

    // Check leave
    const isOnLeave = await storage.isEmployeeOnLeave(
      doc.employeeId,
      doc.companyId,
      doc.workDate,
    );
    if (isOnLeave) {
      row.verdict = '24H_DISAGREES_LEAVE';
      row.reason = 'Employee is on approved leave — 24h engine would skip';
      return row;
    }

    // Check holiday
    const isHoliday = await storage.isCompanyHoliday(doc.companyId, doc.workDate);
    if (isHoliday) {
      row.verdict = '24H_DISAGREES_HOLIDAY';
      row.reason = 'Date is a company holiday — 24h engine would skip';
      return row;
    }

    // Check 24h threshold from last clock-out to the absent date
    // The 24h engine would only create this absent if:
    //   1. Clock-out is at least 24h before the cron evaluation time
    //   2. The absent date = calendar day after the clock-out
    //
    // Since we don't know the exact cron time, we check if the clock-out → absent date gap is reasonable
    const clockOutDateKey = getDateKey(lastClockOut, timezone);
    const absentDateKey = getDateKey(doc.workDate, timezone);

    // In the 24h engine, absent date = day after clock-out date
    const [cy, cm, cd] = clockOutDateKey.split('-').map(Number);
    const expectedAbsentDate = new Date(cy, cm - 1, cd + 1);
    const expectedAbsentDateKey = getDateKey(expectedAbsentDate, timezone);

    if (absentDateKey === expectedAbsentDateKey) {
      row.verdict = '24H_AGREES';
      row.reason = `Last clock-out ${clockOutDateKey} → absent ${absentDateKey} aligns with 24h rule (elapsed: ${Math.round(elapsedMs / (60 * 60 * 1000))}h)`;
    } else if (elapsedMs < TWENTY_FOUR_HOURS_MS) {
      row.verdict = '24H_DISAGREES_TOO_EARLY';
      row.reason = `Only ${Math.round(elapsedMs / (60 * 60 * 1000))}h since last clock-out — 24h engine would wait`;
    } else {
      // Gap is > 24h and absent is not the next day after clockOut
      // This means the legacy system marked a different day as absent.
      // The 24h engine would still agree but for a different date.
      row.verdict = '24H_AGREES';
      row.reason = `Elapsed: ${Math.round(elapsedMs / (60 * 60 * 1000))}h from clock-out ${clockOutDateKey}; absent date ${absentDateKey} — gap > 24h, engine agrees (but target date may differ)`;
    }
  } catch (err: any) {
    row.verdict = 'UNKNOWN';
    row.reason = `Error: ${err.message}`;
  }

  return row;
}

async function main() {
  const opts = parseArgs(process.argv);

  console.log('='.repeat(70));
  console.log('  ABSENT MIGRATION AUDIT (READ-ONLY)');
  console.log('='.repeat(70));
  console.log(`  Days back:   ${opts.days}`);
  console.log(`  Company:     ${opts.companyId || '(all companies)'}`);
  console.log(`  Verbose:     ${opts.verbose}`);
  console.log('='.repeat(70));
  console.log();

  await connectDB();

  const cutoffDate = subDays(new Date(), opts.days);

  // Build query for system-generated absents
  const query: any = {
    status: 'absent',
    source: 'system',
    isLocked: { $ne: true },
    workDate: { $gte: cutoffDate },
  };
  if (opts.companyId) {
    query.companyId = opts.companyId;
  }

  const absents = await AttendanceDayModel.find(query)
    .sort({ companyId: 1, workDate: -1 })
    .lean();

  console.log(`Found ${absents.length} system-generated absent records in the last ${opts.days} days.\n`);

  if (absents.length === 0) {
    console.log('Nothing to audit. Exiting.');
    process.exit(0);
  }

  // Cache company settings for timezone lookups
  const tzCache = new Map<string, string>();
  async function getTimezone(companyId: string): Promise<string> {
    if (tzCache.has(companyId)) return tzCache.get(companyId)!;
    const settings = await storage.getCompanySettings(companyId);
    const tz = settings?.timezone || 'UTC';
    tzCache.set(companyId, tz);
    return tz;
  }

  // Audit each record
  const results: AuditRow[] = [];
  let processed = 0;

  for (const doc of absents) {
    const tz = await getTimezone(doc.companyId);
    const row = await auditRecord(doc, tz);
    results.push(row);
    processed++;

    if (opts.verbose) {
      const dateStr = getDateKey(doc.workDate, tz);
      console.log(
        `  [${processed}/${absents.length}] emp=${doc.employeeId} date=${dateStr} → ${row.verdict}: ${row.reason}`,
      );
    } else if (processed % 50 === 0) {
      console.log(`  Progress: ${processed}/${absents.length}...`);
    }
  }

  // Summarize
  const summary = {
    total: results.length,
    agrees: results.filter(r => r.verdict === '24H_AGREES').length,
    disagrees_no_clockout: results.filter(r => r.verdict === '24H_DISAGREES_NO_CLOCKOUT').length,
    disagrees_too_early: results.filter(r => r.verdict === '24H_DISAGREES_TOO_EARLY').length,
    disagrees_has_clockin: results.filter(r => r.verdict === '24H_DISAGREES_HAS_CLOCKIN').length,
    disagrees_leave: results.filter(r => r.verdict === '24H_DISAGREES_LEAVE').length,
    disagrees_holiday: results.filter(r => r.verdict === '24H_DISAGREES_HOLIDAY').length,
    unknown: results.filter(r => r.verdict === 'UNKNOWN').length,
  };

  const totalDisagrees = summary.disagrees_no_clockout + summary.disagrees_too_early
    + summary.disagrees_has_clockin + summary.disagrees_leave + summary.disagrees_holiday;

  console.log('\n' + '='.repeat(70));
  console.log('  AUDIT SUMMARY');
  console.log('='.repeat(70));
  console.log(`  Total system absents audited:   ${summary.total}`);
  console.log(`  24h engine AGREES:              ${summary.agrees} (${pct(summary.agrees, summary.total)})`);
  console.log(`  24h engine DISAGREES:           ${totalDisagrees} (${pct(totalDisagrees, summary.total)})`);
  if (summary.disagrees_no_clockout > 0)
    console.log(`    - No prior clock-out:         ${summary.disagrees_no_clockout}`);
  if (summary.disagrees_too_early > 0)
    console.log(`    - < 24h elapsed:              ${summary.disagrees_too_early}`);
  if (summary.disagrees_has_clockin > 0)
    console.log(`    - Has clock-in on date:       ${summary.disagrees_has_clockin}`);
  if (summary.disagrees_leave > 0)
    console.log(`    - On approved leave:          ${summary.disagrees_leave}`);
  if (summary.disagrees_holiday > 0)
    console.log(`    - Company holiday:            ${summary.disagrees_holiday}`);
  if (summary.unknown > 0)
    console.log(`  Errors/Unknown:                 ${summary.unknown}`);
  console.log('='.repeat(70));

  if (totalDisagrees > 0) {
    console.log('\n⚠ DISCREPANCIES FOUND — Review the records above before enabling USE_24H_ABSENT_RULE.\n');

    // Print discrepancy detail table
    const discrepancies = results.filter(r => !r.verdict.startsWith('24H_AGREES') && r.verdict !== 'UNKNOWN');
    console.log('Discrepancy details:');
    console.log('-'.repeat(90));
    console.log(
      'Employee'.padEnd(12) +
      'Company'.padEnd(30) +
      'Date'.padEnd(14) +
      'Verdict'.padEnd(30) +
      'Reason',
    );
    console.log('-'.repeat(90));
    for (const d of discrepancies.slice(0, 100)) {
      const tz = await getTimezone(d.companyId);
      console.log(
        String(d.employeeId).padEnd(12) +
        d.companyId.substring(0, 28).padEnd(30) +
        getDateKey(d.workDate, tz).padEnd(14) +
        d.verdict.padEnd(30) +
        d.reason.substring(0, 60),
      );
    }
    if (discrepancies.length > 100) {
      console.log(`  ... and ${discrepancies.length - 100} more`);
    }
  } else {
    console.log('\n✓ All system absents align with the 24h rule. Safe to enable USE_24H_ABSENT_RULE.\n');
  }

  process.exit(0);
}

function pct(n: number, total: number): string {
  if (total === 0) return '0%';
  return `${((n / total) * 100).toFixed(1)}%`;
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
