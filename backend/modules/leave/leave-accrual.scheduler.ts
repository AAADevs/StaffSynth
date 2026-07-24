import logger from "../../src/common/logger";
import { leaveAccrualService } from "./leave-accrual.service";

let started = false;
let running = false;
let lastDailyRunKey = "";

function dailyRunKey(date: Date): string {
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`;
}

async function runDailyAccrualSync() {
  if (running) return;
  running = true;

  try {
    const year = new Date().getFullYear();
    const result = await leaveAccrualService.syncAllTenants(year);
    logger.info("Leave accrual sync completed", result);
  } catch (error) {
    logger.error("Leave accrual sync failed", error);
  } finally {
    running = false;
  }
}

export function startLeaveAccrualScheduler() {
  if (started) return;
  started = true;

  runDailyAccrualSync().catch((error) => {
    logger.error("Initial leave accrual sync failed", error);
  });

  setInterval(() => {
    const now = new Date();
    const runKey = dailyRunKey(now);

    if (now.getUTCHours() === 0 && now.getUTCMinutes() < 5 && lastDailyRunKey !== runKey) {
      lastDailyRunKey = runKey;
      runDailyAccrualSync().catch((error) => {
        logger.error("Scheduled leave accrual sync failed", error);
      });
    }
  }, 60_000);

  logger.info("Leave accrual scheduler started");
}
