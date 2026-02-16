import 'dotenv/config';
import mongoose from 'mongoose';

const DROP_COLLECTION = process.argv.includes('--drop-collection');
const DRY_RUN = process.argv.includes('--dry-run');

async function run(): Promise<void> {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/attendance');
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database connection unavailable');

  const collections = await db.listCollections({ name: 'raw_punches' }).toArray();
  if (!collections.length) {
    console.log('raw_punches collection does not exist; nothing to clean up.');
    await mongoose.disconnect();
    return;
  }

  const rawPunches = db.collection('raw_punches');
  const indexes = await rawPunches.indexes();

  for (const index of indexes) {
    if (index.name === '_id_') continue;
    if (!index.name) continue;
    if (DRY_RUN) {
      console.log(`[dry-run] would drop index ${index.name}`);
      continue;
    }
    await rawPunches.dropIndex(index.name);
    console.log(`dropped index ${index.name}`);
  }

  if (DROP_COLLECTION) {
    if (DRY_RUN) {
      console.log('[dry-run] would drop raw_punches collection');
    } else {
      await rawPunches.drop();
      console.log('dropped raw_punches collection');
    }
  }

  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error('Legacy cleanup failed:', error);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
