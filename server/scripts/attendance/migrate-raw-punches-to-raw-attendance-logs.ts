import 'dotenv/config';
import mongoose, { Types } from 'mongoose';

type LegacyRawPunch = {
  _id: Types.ObjectId;
  companyId?: string;
  employeeId?: string;
  deviceId?: string | number;
  biometricId?: string | number;
  deviceUserId?: string | number;
  punchTimeUTC?: Date | string;
  timestamp?: Date | string;
  punchTime?: Date | string;
  source?: string;
  processed?: boolean;
  isProcessed?: boolean;
  isValid?: boolean;
  ignoredReason?: string;
  rejectedReason?: string;
  processingError?: string;
  lastProcessingError?: string;
  processedAt?: Date | string;
  receivedAt?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

const BATCH_SIZE = Number(process.env.RAW_PUNCH_MIGRATION_BATCH_SIZE || 500);
const DRY_RUN = process.argv.includes('--dry-run');

function toDate(value: unknown): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function toStringValue(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const v = String(value).trim();
  return v.length ? v : null;
}

async function run(): Promise<void> {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/attendance');
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database connection unavailable');

  const source = db.collection<LegacyRawPunch>('raw_punches');
  const target = db.collection('raw_attendance_logs');

  let lastId: Types.ObjectId | null = null;
  let scanned = 0;
  let skipped = 0;
  let failed = 0;
  let inserted = 0;
  let deduped = 0;

  while (true) {
    const query: Record<string, unknown> = lastId ? { _id: { $gt: lastId } } : {};
    const docs: LegacyRawPunch[] = await source.find(query).sort({ _id: 1 }).limit(BATCH_SIZE).toArray();
    if (!docs.length) break;

    const ops = [] as any[];

    for (const doc of docs) {
      scanned += 1;
      lastId = doc._id;

      const companyId = toStringValue(doc.companyId);
      const deviceId = toStringValue(doc.deviceId);
      const deviceUserId =
        toStringValue(doc.deviceUserId) ||
        toStringValue(doc.biometricId) ||
        toStringValue(doc.employeeId);
      const punchTimeUTC =
        toDate(doc.punchTimeUTC) || toDate(doc.timestamp) || toDate(doc.punchTime);

      if (!companyId || !deviceId || !deviceUserId || !punchTimeUTC) {
        skipped += 1;
        continue;
      }

      const processed = doc.isProcessed ?? doc.processed ?? false;
      const rejectedReason = doc.rejectedReason || doc.ignoredReason || null;
      const isValid = doc.isValid ?? !rejectedReason;
      const receivedAt = toDate(doc.receivedAt) || toDate(doc.createdAt) || new Date();
      const processedAt = processed
        ? toDate(doc.processedAt) || toDate(doc.updatedAt) || new Date()
        : null;

      ops.push({
        updateOne: {
          filter: {
            companyId,
            deviceId,
            deviceUserId,
            punchTimeUTC,
          },
          update: {
            $setOnInsert: {
              companyId,
              employeeId: toStringValue(doc.employeeId),
              deviceId,
              deviceUserId,
              punchTimeUTC,
              source: doc.source || 'legacy-migration',
              receivedAt,
              createdAt: receivedAt,
            },
            $set: {
              isProcessed: processed,
              processedAt,
              isValid,
              rejectedReason,
              lastProcessingError: doc.lastProcessingError || doc.processingError || null,
              updatedAt: new Date(),
            },
          },
          upsert: true,
        },
      });
    }

    if (!ops.length) continue;

    if (DRY_RUN) {
      inserted += ops.length;
      continue;
    }

    try {
      const result = await target.bulkWrite(ops, { ordered: false });
      inserted += result.upsertedCount;
      deduped += result.matchedCount;
    } catch (error) {
      failed += ops.length;
      console.error('Batch write failure:', error);
    }
  }

  console.log('Raw punch migration complete');
  console.log({ scanned, inserted, deduped, skipped, failed, dryRun: DRY_RUN, batchSize: BATCH_SIZE });

  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error('Migration failed:', error);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
