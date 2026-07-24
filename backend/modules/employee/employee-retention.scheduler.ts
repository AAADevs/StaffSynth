import logger from "../../src/common/logger";
import { OFFBOARD_RETENTION_DAYS } from "./employee-retention";
import { hardDeleteExpiredOffboardedEmployees } from "./employee-hard-delete.service";

let started = false;
let running = false;
let lastDailyRunKey = "";

function dailyRunKey(date: Date): string {
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`;
}

async function runRetentionHardDelete() {
  if (running) return;
  running = true;

  try {
    const result = await hardDeleteExpiredOffboardedEmployees(OFFBOARD_RETENTION_DAYS);
    logger.info("Offboard retention hard-delete completed", {
      retentionDays: OFFBOARD_RETENTION_DAYS,
      scanned: result.scanned,
      deleted: result.deleted,
      failed: result.failed,
      cutoff: result.cutoff.toISOString(),
    });
  } catch (error) {
    logger.error("Offboard retention hard-delete failed", error);
  } finally {
    running = false;
  }
}

export function startOffboardRetentionScheduler() {
  if (started) return;
  started = true;

  // Delay first run slightly so boot completes
  setTimeout(() => {
    runRetentionHardDelete().catch((error) => {
      logger.error("Initial offboard retention hard-delete failed", error);
    });
  }, 15_000);

  setInterval(() => {
    const now = new Date();
    const runKey = dailyRunKey(now);

    // Run once daily shortly after 01:00 UTC
    if (now.getUTCHours() === 1 && now.getUTCMinutes() < 5 && lastDailyRunKey !== runKey) {
      lastDailyRunKey = runKey;
      runRetentionHardDelete().catch((error) => {
        logger.error("Scheduled offboard retention hard-delete failed", error);
      });
    }
  }, 60_000);

  logger.info("Offboard retention scheduler started", {
    retentionDays: OFFBOARD_RETENTION_DAYS,
  });
}
