import mongoose from 'mongoose';
import crypto from 'crypto';

/**
 * Employee-level distributed lock stored in MongoDB.
 * - One lock per (companyId, employeeId)
 * - TTL on `expiresAt` to auto-expire in case of crashes
 */

export interface EmployeeLockDoc {
  _id: mongoose.Types.ObjectId;
  companyId: string;
  employeeId: number;
  ownerId: string; // random token identifying owner
  expiresAt: Date;
  createdAt: Date;
}

const EmployeeLockSchema = new mongoose.Schema<EmployeeLockDoc>({
  companyId: { type: String, required: true },
  employeeId: { type: Number, required: true },
  ownerId: { type: String, required: true, unique: false },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now, immutable: true }
}, { collection: 'attendance_employee_locks' });

// Unique per employee within a company
EmployeeLockSchema.index({ companyId: 1, employeeId: 1 }, { unique: true });

// TTL index on expiresAt to allow automatic cleanup (Mongo will remove expired docs)
EmployeeLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const EmployeeLockModel = mongoose.models.AttendanceEmployeeLock || mongoose.model<EmployeeLockDoc>('AttendanceEmployeeLock', EmployeeLockSchema);

/**
 * Try to acquire a lock for an employee. Returns an owner token if acquired, otherwise null.
 * ttlMs controls how long the lock is valid.
 */
export async function tryAcquireEmployeeLock(companyId: string, employeeId: number, ttlMs: number): Promise<string | null> {
  const ownerId = crypto.randomBytes(16).toString('hex');
  const expiresAt = new Date(Date.now() + ttlMs);

  try {
    await EmployeeLockModel.create({ companyId, employeeId, ownerId, expiresAt });
    return ownerId;
  } catch (err: any) {
    // Duplicate key -> lock exists. Try to remove if expired (don't rely on TTL monitor timing).
    if (err?.code === 11000) {
      const removed = await EmployeeLockModel.deleteOne({
        companyId,
        employeeId,
        expiresAt: { $lt: new Date() }
      }).catch(() => ({ deletedCount: 0 }));

      if (removed.deletedCount > 0) {
        // Expired lock cleared — retry insert once
        try {
          await EmployeeLockModel.create({ companyId, employeeId, ownerId, expiresAt });
          return ownerId;
        } catch {
          return null;
        }
      }
    }
    return null;
  }
}

/**
 * Acquire a lock with simple retry/backoff. Throws if cannot acquire within timeoutMs.
 */
export async function acquireEmployeeLock(companyId: string, employeeId: number, ttlMs: number, timeoutMs: number = 30_000): Promise<string> {
  const start = Date.now();
  const backoffBase = 100;
  let attempt = 0;

  while (Date.now() - start < timeoutMs) {
    attempt++;
    const owner = await tryAcquireEmployeeLock(companyId, employeeId, ttlMs);
    if (owner) return owner;

    // Backoff
    const delay = Math.min(backoffBase * attempt, 2000);
    await new Promise(r => setTimeout(r, delay));
  }

  throw new Error(`Could not acquire lock for employee ${employeeId} (company ${companyId}) within ${timeoutMs}ms`);
}

/**
 * Release a lock by ownerId. Safe to call if already expired/not present.
 */
export async function releaseEmployeeLock(companyId: string, employeeId: number, ownerId: string): Promise<void> {
  await EmployeeLockModel.deleteOne({ companyId, employeeId, ownerId }).catch(() => null);
}
