import 'dotenv/config';
import mongoose from 'mongoose';
import { getDateKey } from '../../utils/date-key';

const DRY_RUN = process.argv.includes('--dry-run');
const KEEP_SOURCE = process.argv.includes('--keep-source');

function normalizeWorkDate(session: any): string {
  if (typeof session?.workDate === 'string' && session.workDate.trim().length > 0) {
    return session.workDate;
  }

  if (session?.clockInUTC) {
    return getDateKey(new Date(session.clockInUTC));
  }

  return getDateKey(new Date());
}

async function run(): Promise<void> {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/attendance';
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database connection unavailable');

  const sourceName = 'attendance_sessions';
  const sourceExists = await db.listCollections({ name: sourceName }).hasNext();
  if (!sourceExists) {
    console.log('[MIGRATE][SESSIONS] attendance_sessions does not exist. Nothing to migrate.');
    return;
  }

  const source = db.collection(sourceName);
  const target = db.collection('attendance_days');

  const sourceCount = await source.countDocuments();
  console.log(`[MIGRATE][SESSIONS] Found ${sourceCount} sessions`);

  if (sourceCount === 0) {
    if (!KEEP_SOURCE && !DRY_RUN) {
      await source.drop();
      console.log('[MIGRATE][SESSIONS] Dropped empty attendance_sessions collection');
    }
    return;
  }

  const cursor = source.find({}).sort({ clockInUTC: 1, _id: 1 });
  let migrated = 0;
  let updated = 0;
  let skipped = 0;

  for await (const session of cursor) {
    const companyId = String(session.companyId || '');
    const employeeId = Number(session.employeeId);

    if (!companyId || !Number.isFinite(employeeId)) {
      skipped++;
      continue;
    }

    const workDate = normalizeWorkDate(session);
    const filter = { companyId, employeeId, workDate };
    const existing = await target.findOne(filter, {
      projection: { _id: 1, clockInUTC: 1, clockOutUTC: 1, status: 1 },
    });

    const clockInUTC = session.clockInUTC ? new Date(session.clockInUTC) : null;

    if (!existing) {
      migrated++;
      if (DRY_RUN) continue;

      await target.updateOne(
        filter,
        {
          $setOnInsert: {
            companyId,
            employeeId,
            workDate,
            clockInUTC,
            clockOutUTC: null,
            workMinutes: 0,
            source: String(session.source || 'SYSTEM').toUpperCase(),
            deviceId: session.deviceId ? String(session.deviceId) : null,
            status: 'PRESENT',
            isOverridden: false,
            overriddenBy: null,
            overriddenAt: null,
            overrideReason: null,
            overrideMetadata: {
              migratedFrom: 'attendance_sessions',
              migratedAt: new Date().toISOString(),
              sessionId: String(session._id),
            },
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { upsert: true }
      );
      continue;
    }

    if (!existing.clockInUTC && clockInUTC) {
      updated++;
      if (DRY_RUN) continue;

      await target.updateOne(
        { _id: existing._id },
        {
          $set: {
            clockInUTC,
            updatedAt: new Date(),
          },
          $setOnInsert: {
            overrideMetadata: {
              migratedFrom: 'attendance_sessions',
              migratedAt: new Date().toISOString(),
              sessionId: String(session._id),
            },
          },
        }
      );
      continue;
    }

    skipped++;
  }

  console.log(`[MIGRATE][SESSIONS] migrated=${migrated} updated=${updated} skipped=${skipped} dryRun=${DRY_RUN}`);

  if (DRY_RUN || KEEP_SOURCE) {
    return;
  }

  const archiveName = `attendance_sessions_archive_${new Date().toISOString().replace(/[:.-]/g, '').slice(0, 14)}`;
  await source.rename(archiveName);
  console.log(`[MIGRATE][SESSIONS] Archived source collection as ${archiveName}`);
}

run()
  .catch(async (error) => {
    console.error('[MIGRATE][SESSIONS] FAILED:', error);
    try { await mongoose.disconnect(); } catch {}
    process.exit(1);
  })
  .finally(async () => {
    try { await mongoose.disconnect(); } catch {}
  });
