/**
 * Per-employee advisory locks for sequential punch processing.
 * Ported from staffsynth-front attendance_employee_locks (Mongo).
 */

import { createHash } from "crypto";
import { prisma } from "../services/prisma.service";

const LOCK_TIMEOUT_MS = 30_000;

function advisoryKeys(tenantId: string, employeeId: string): [number, number] {
  const hash = createHash("sha256")
    .update(`${tenantId}:${employeeId}`)
    .digest();
  const k1 = hash.readInt32BE(0);
  const k2 = hash.readInt32BE(4);
  return [k1, k2];
}

export async function withEmployeeLock<T>(
  tenantId: string,
  employeeId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const [k1, k2] = advisoryKeys(tenantId, employeeId);
  const deadline = Date.now() + LOCK_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const rows = await prisma.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_lock(${k1}::int, ${k2}::int) AS locked
    `;
    if (rows[0]?.locked) {
      try {
        return await fn();
      } finally {
        await prisma.$executeRaw`SELECT pg_advisory_unlock(${k1}::int, ${k2}::int)`;
      }
    }
    await new Promise((r) => setTimeout(r, 50));
  }

  throw new Error("LOCK_TIMEOUT");
}
