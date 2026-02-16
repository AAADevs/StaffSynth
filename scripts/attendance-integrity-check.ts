import "dotenv/config";
import mongoose from 'mongoose';
import { AttendanceDayModel } from '../server/models/attendance-engine';
import { RawAttendanceLogModel } from '../server/storage';
import { getDateKey } from '../server/utils/date-key';

type Severity = 'CRITICAL' | 'WARNING' | 'INFO';

interface Issue {
  severity: Severity;
  code: string;
  message: string;
  details?: any;
}

async function findDuplicateAttendance() {
  const pipeline = [
    { $group: {
      _id: { companyId: '$companyId', employeeId: '$employeeId', workDate: '$workDate' },
      count: { $sum: 1 },
      docs: { $push: '$$ROOT' }
    }},
    { $match: { count: { $gt: 1 } } }
  ];

  return AttendanceDayModel.aggregate(pipeline).allowDiskUse(true).exec();
}

async function checkNegativeHours() {
  const cursor = AttendanceDayModel.find({}).lean().cursor();
  const issues: Issue[] = [];
  for await (const doc of cursor) {
    const clockIn = doc.clockIn ? new Date(doc.clockIn).getTime() : null;
    const clockOut = doc.clockOut ? new Date(doc.clockOut).getTime() : null;
    if (clockIn !== null && clockOut !== null && clockOut < clockIn) {
      issues.push({
        severity: 'CRITICAL',
        code: 'NEGATIVE_HOURS',
        message: `Negative work minutes for company=${doc.companyId} employee=${doc.employeeId} workDate=${getDateKey(doc.workDate)}`,
        details: { id: doc._id, clockIn: doc.clockIn, clockOut: doc.clockOut }
      });
    }
  }
  return issues;
}

async function checkOverlappingSessions() {
  // Stream all attendance days sorted by companyId, employeeId, workDate
  const issues: Issue[] = [];
  const cursor = AttendanceDayModel.find({}).sort({ companyId: 1, employeeId: 1, workDate: 1 }).lean().cursor();

  let prevKey: string | null = null;
  let prevDoc: any | null = null;

  for await (const doc of cursor) {
    const key = `${doc.companyId}|${doc.employeeId}`;
    if (prevKey === key && prevDoc) {
      const prevOut = prevDoc.clockOut ? new Date(prevDoc.clockOut).getTime() : null;
      const curIn = doc.clockIn ? new Date(doc.clockIn).getTime() : null;
      if (prevOut && curIn && prevOut > curIn) {
        issues.push({
          severity: 'CRITICAL',
          code: 'OVERLAPPING_SESSIONS',
          message: `Overlapping sessions for company=${doc.companyId} employee=${doc.employeeId}`,
          details: { prevId: prevDoc._id, prevWorkDate: getDateKey(prevDoc.workDate), curId: doc._id, curWorkDate: getDateKey(doc.workDate) }
        });
      }
    }
    prevKey = key;
    prevDoc = doc;
  }

  return issues;
}

async function checkMissingRawLogs() {
  const cursor = AttendanceDayModel.find({ source: 'biometric' }).lean().cursor();
  const issues: Issue[] = [];
  for await (const doc of cursor) {
    const start = new Date(doc.workDate);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    const raw = await RawAttendanceLogModel.findOne({
      companyId: doc.companyId,
      employeeId: doc.employeeId,
      punchTimeUTC: { $gte: start, $lt: end },
      isValid: true,
    }).lean();
    if (!raw) {
      issues.push({
        severity: 'WARNING',
        code: 'MISSING_RAW_LOGS',
        message: `No raw punches found for biometric AttendanceDay company=${doc.companyId} employee=${doc.employeeId} workDate=${getDateKey(doc.workDate)}`,
        details: { id: doc._id }
      });
    }
  }
  return issues;
}

async function checkMultipleStatesInDuplicates(duplicateGroups: any[]) {
  const issues: Issue[] = [];
  for (const group of duplicateGroups) {
    const states = new Set(group.docs.map((d: any) => d.state));
    if (states.size > 1) {
      issues.push({
        severity: 'CRITICAL',
        code: 'MULTIPLE_STATES',
        message: `Multiple states for same company/employee/date: company=${group._id.companyId} employee=${group._id.employeeId} workDate=${getDateKey(group.docs[0].workDate)}`,
        details: { states: Array.from(states), docs: group.docs.map((d: any) => ({ id: d._id, state: d.state })) }
      });
    } else {
      issues.push({
        severity: 'CRITICAL',
        code: 'DUPLICATE_RECORDS',
        message: `Duplicate AttendanceDay records for company=${group._id.companyId} employee=${group._id.employeeId} workDate=${getDateKey(group.docs[0].workDate)}`,
        details: { count: group.count, docs: group.docs.map((d: any) => d._id) }
      });
    }
  }
  return issues;
}

function printIssues(issues: Issue[]) {
  const bySeverity: Record<string, Issue[]> = { CRITICAL: [], WARNING: [], INFO: [] };
  for (const it of issues) {
    bySeverity[it.severity].push(it);
  }

  for (const sev of ['CRITICAL','WARNING','INFO'] as Severity[]) {
    const list = bySeverity[sev] || [];
    if (list.length === 0) continue;
    console.log('='.repeat(80));
    console.log(`${sev} (${list.length})`);
    console.log('='.repeat(80));
    for (const item of list) {
      console.log(`- [${item.code}] ${item.message}`);
      if (item.details) console.log(`  details: ${JSON.stringify(item.details)}`);
    }
    console.log('');
  }
}

async function main() {
  const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URL || 'mongodb://localhost:27017/attendance';

  console.log('Connecting to MongoDB...');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 30000 });

  console.log('Scanning for duplicate attendance records...');
  const duplicates = await findDuplicateAttendance();

  console.log('Checking duplicates for multiple states...');
  const dupIssues = await checkMultipleStatesInDuplicates(duplicates);

  console.log('Checking negative hours...');
  const negIssues = await checkNegativeHours();

  console.log('Checking overlapping sessions...');
  const overlapIssues = await checkOverlappingSessions();

  console.log('Checking missing raw logs for biometric attendance...');
  const missingRawIssues = await checkMissingRawLogs();

  const allIssues = [...dupIssues, ...negIssues, ...overlapIssues, ...missingRawIssues];

  printIssues(allIssues);

  const criticals = allIssues.filter(i => i.severity === 'CRITICAL');
  if (criticals.length > 0) {
    console.error(`Found ${criticals.length} CRITICAL issue(s). Exiting with code 2.`);
    await mongoose.disconnect();
    process.exit(2);
  }

  console.log('No CRITICAL issues found. Exiting 0.');
  await mongoose.disconnect();
  process.exit(0);
}

main().catch(async (err) => {
  console.error('Error running attendance integrity check:', err);
  try { await mongoose.disconnect(); } catch (e) {}
  process.exit(3);
});
