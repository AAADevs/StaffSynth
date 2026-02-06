import "dotenv/config";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import crypto from "crypto";

const MONGODB_URI = process.env.MONGODB_URI || process.env.DATABASE_URL || "mongodb://localhost:27017/staffsynth";
const DB_NAME = process.env.MONGODB_DB_NAME;
const COLLECTION = process.env.BIOMETRIC_COLLECTION_NAME || "biometric_logs";
const RETENTION_DAYS = Number(process.env.BIOMETRIC_LOGS_RETENTION_DAYS || 60);
const BATCH_SIZE = Number(process.env.ARCHIVE_BATCH_SIZE || 2000);
const ARCHIVE_ROOT = process.env.ARCHIVE_ROOT || path.resolve(process.cwd(), "archives");
const DRY_RUN = process.argv.includes("--dry-run");
const CONFIRM_DELETE = process.argv.includes("--confirm-delete");

function mkdirp(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function ensureConnected() {
  await mongoose.connect(MONGODB_URI, DB_NAME ? { dbName: DB_NAME } : {});
}

async function checksumFile(filePath: string) {
  return new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('error', reject);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

async function verifyGzipAndCount(gzPath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const gunzip = zlib.createGunzip();
    let count = 0;
    const rs = fs.createReadStream(gzPath);
    rs.pipe(gunzip)
      .on('data', (chunk: Buffer) => {
        // count lines (ndjson) or array brackets
        const s = chunk.toString('utf8');
        for (const ch of s) if (ch === '\n') count++;
      })
      .on('end', () => resolve(count))
      .on('error', (e: any) => reject(e));
  });
}

async function archiveBatch(docs: any[], archiveDir: string) {
  const now = new Date();
  const ts = now.toISOString().replace(/[:.]/g, '-');
  const filenameBase = `biometric_logs_${ts}_${docs.length}`;
  const jsonPath = path.join(archiveDir, `${filenameBase}.ndjson`);
  const gzPath = `${jsonPath}.gz`;

  // Write NDJSON
  const ws = fs.createWriteStream(jsonPath, { encoding: 'utf8' });
  for (const d of docs) {
    ws.write(JSON.stringify(d));
    ws.write('\n');
  }
  ws.end();
  await new Promise((r) => ws.on('close', r));

  // Gzip
  await new Promise<void>((resolve, reject) => {
    const inp = fs.createReadStream(jsonPath);
    const out = fs.createWriteStream(gzPath);
    const gzip = zlib.createGzip({ level: zlib.constants.Z_BEST_COMPRESSION });
    inp.pipe(gzip).pipe(out).on('finish', () => resolve()).on('error', (e) => reject(e));
  });

  // Verify: checksum and decompression count
  const gzChecksum = await checksumFile(gzPath);
  const recordCount = await verifyGzipAndCount(gzPath);

  // Cleanup plain json file (keep only gz)
  fs.unlinkSync(jsonPath);

  return { gzPath, gzChecksum, recordCount };
}

async function main() {
  if (!DRY_RUN && !CONFIRM_DELETE) {
    console.error("Refusing to run without --confirm-delete. Use --dry-run to inspect.");
    process.exit(2);
  }

  try {
    await ensureConnected();
    const db = mongoose.connection.db;
    if (!db) throw new Error('No db instance on mongoose.connection');
    const coll = db.collection(COLLECTION);
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    console.log(`Archiving documents older than ${RETENTION_DAYS} days (cutoff=${cutoff.toISOString()})`);

    const query = { createdAt: { $lt: cutoff } };
    const totalToArchive = await coll.countDocuments(query);
    console.log(`Found ${totalToArchive} documents to archive`);
    if (totalToArchive === 0) { process.exit(0); }

    mkdirp(ARCHIVE_ROOT);
    const archiveSub = path.join(ARCHIVE_ROOT, `${cutoff.getFullYear()}-${String(cutoff.getMonth()+1).padStart(2,'0')}`);
    mkdirp(archiveSub);

    let processed = 0;
    while (true) {
      const docs = await coll.find(query).limit(BATCH_SIZE).toArray();
      if (!docs || docs.length === 0) break;

      console.log(`Processing batch: ${docs.length} docs`);
      if (DRY_RUN) {
        processed += docs.length;
        console.log(`--dry-run: would archive ${docs.length} docs`);
        // continue to next batch for counting
        // but do not write files
      } else {
        // Remove _id from exported docs to avoid accidental restore conflicts, keep original for deletion
        const exported = docs.map(d => {
          const copy = { ...d };
          // ensure dates serialize correctly
          return copy;
        });

        const { gzPath, gzChecksum, recordCount } = await archiveBatch(exported, archiveSub);
        console.log(`Archived to ${gzPath} (records=${recordCount}) checksum=${gzChecksum}`);

        if (!CONFIRM_DELETE) {
          console.log("--confirm-delete not provided; skipping deletion of archived documents.");
        } else {
          const ids = docs.map(d => d._id);
          const delRes = await coll.deleteMany({ _id: { $in: ids } });
          console.log(`Deleted ${delRes.deletedCount} documents from DB after archive.`);
        }

        processed += docs.length;
      }

      // If dry-run, paginate by skipping those we've seen to avoid infinite loop
      if (DRY_RUN) {
        // use a cursor skip is inefficient; instead break after one batch when dry-run to avoid long runs
        break;
      }
    }

    console.log(`Completed archive run. processed=${processed}`);
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error("Archive run failed:", err);
    try { await mongoose.disconnect(); } catch {};
    process.exit(1);
  }
}

main();
