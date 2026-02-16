import 'dotenv/config';
import mongoose from 'mongoose';

const DRY_RUN = process.argv.includes('--dry-run');
const DROP_SOURCE = process.argv.includes('--drop-source');
const HISTORY_COLLECTION = 'attendance_days_v2_history';

type AttendanceDayKey = {
  companyId: string;
  employeeId: number;
  workDate: string;
};

type AnyDoc = Record<string, any>;
type BulkOp = mongoose.mongo.AnyBulkWriteOperation<mongoose.mongo.Document>;

function getSourceDbUri(): string {
  return process.env.MONGODB_URI || 'mongodb://localhost:27017/attendance';
}

function buildKey(doc: AnyDoc): AttendanceDayKey | null {
  if (!doc?.companyId || doc?.employeeId === undefined || !doc?.workDate) {
    return null;
  }

  return {
    companyId: String(doc.companyId),
    employeeId: Number(doc.employeeId),
    workDate: String(doc.workDate),
  };
}

function keyToString(key: AttendanceDayKey): string {
  return `${key.companyId}:${key.employeeId}:${key.workDate}`;
}

function normalizeForTarget(doc: AnyDoc): AnyDoc {
  const normalized: AnyDoc = { ...doc };
  delete normalized._id;

  if (normalized.workedMinutes !== undefined && normalized.workMinutes === undefined) {
    normalized.workMinutes = normalized.workedMinutes;
  }

  return normalized;
}

async function run(): Promise<void> {
  await mongoose.connect(getSourceDbUri());
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database connection unavailable');
  }

  const sourceCollectionName = 'attendance_days_v2';
  const targetCollectionName = 'attendance_days';
  const sourceExists = await db.listCollections({ name: sourceCollectionName }).hasNext();

  if (!sourceExists) {
    console.log(`[MIGRATION] ${sourceCollectionName} does not exist. Nothing to migrate.`);
    return;
  }

  const source = db.collection(sourceCollectionName);
  const target = db.collection(targetCollectionName);
  const history = db.collection(HISTORY_COLLECTION);

  const sourceCount = await source.countDocuments();
  console.log(`[MIGRATION] Found ${sourceCount} documents in ${sourceCollectionName}`);

  if (sourceCount === 0) {
    console.log('[MIGRATION] Source collection is empty. Nothing to merge.');
    if (DROP_SOURCE && !DRY_RUN) {
      await source.drop();
      console.log(`[MIGRATION] Dropped empty source collection: ${sourceCollectionName}`);
    }
    return;
  }

  const historyPayload = {
    sourceCollection: sourceCollectionName,
    archivedAt: new Date(),
    mode: DRY_RUN ? 'dry-run' : 'apply',
  };

  const dedupedByKey = new Map<string, AnyDoc>();
  const cursor = source
    .find({})
    .sort({ companyId: 1, employeeId: 1, workDate: 1, updatedAt: -1, createdAt: -1, _id: -1 });

  for await (const doc of cursor) {
    const key = buildKey(doc);
    if (!key) {
      continue;
    }

    const keyStr = keyToString(key);
    if (!dedupedByKey.has(keyStr)) {
      dedupedByKey.set(keyStr, doc);
    }
  }

  console.log(`[MIGRATION] Deduped source keys: ${dedupedByKey.size}`);

  if (DRY_RUN) {
    console.log(`[DRY RUN] Would archive ${sourceCount} source docs into ${HISTORY_COLLECTION}`);
    console.log(`[DRY RUN] Would upsert ${dedupedByKey.size} deduped docs into ${targetCollectionName}`);
    if (DROP_SOURCE) {
      console.log(`[DRY RUN] Would drop source collection: ${sourceCollectionName}`);
    }
    return;
  }

  const archiveCursor = source.find({});
  const archiveOps: BulkOp[] = [];
  let archived = 0;
  for await (const doc of archiveCursor) {
    archiveOps.push({
      insertOne: {
        document: {
          ...doc,
          migrationMeta: historyPayload,
          originalId: doc._id,
          _id: new mongoose.Types.ObjectId(),
        },
      },
    });

    if (archiveOps.length >= 500) {
      await history.bulkWrite(archiveOps, { ordered: false });
      archived += archiveOps.length;
      archiveOps.length = 0;
    }
  }

  if (archiveOps.length > 0) {
    await history.bulkWrite(archiveOps, { ordered: false });
    archived += archiveOps.length;
  }

  const upsertOps = Array.from(dedupedByKey.values()).map((sourceDoc) => {
    const key = buildKey(sourceDoc)!;
    const normalized = normalizeForTarget(sourceDoc);

    return {
      updateOne: {
        filter: {
          companyId: key.companyId,
          employeeId: key.employeeId,
          workDate: key.workDate,
        },
        update: {
          $set: {
            ...normalized,
            migratedFrom: sourceCollectionName,
            migratedAt: new Date(),
          },
          $setOnInsert: {
            createdAt: normalized.createdAt || new Date(),
          },
        },
        upsert: true,
      },
    };
  });

  let merged = 0;
  for (let offset = 0; offset < upsertOps.length; offset += 500) {
    const chunk = upsertOps.slice(offset, offset + 500);
    await target.bulkWrite(chunk, { ordered: false });
    merged += chunk.length;
  }

  console.log(`[MIGRATION] Archived ${archived} source docs into ${HISTORY_COLLECTION}`);
  console.log(`[MIGRATION] Merged ${merged} deduped docs into ${targetCollectionName}`);

  if (DROP_SOURCE) {
    await source.drop();
    console.log(`[MIGRATION] Dropped source collection: ${sourceCollectionName}`);
  }
}

run()
  .catch(async (error) => {
    console.error('[MIGRATION] attendance_days_v2 merge failed:', error);
    try {
      await mongoose.disconnect();
    } catch {}
    process.exit(1);
  })
  .finally(async () => {
    try {
      await mongoose.disconnect();
    } catch {}
  });