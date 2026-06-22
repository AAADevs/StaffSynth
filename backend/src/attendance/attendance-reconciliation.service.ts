import { prisma } from "../services/prisma.service";
import logger from "../common/logger";
import { resolveEmployeeByDeviceUserId } from "./employee-device-resolve";

export async function runNightlyReconciliation(
  tenantId: string,
  daysBack = 7,
): Promise<{
  unprocessedPunches: number;
  reprocessed: number;
  mismatches: number;
}> {
  const since = new Date();
  since.setDate(since.getDate() - daysBack);

  const orphaned = await prisma.rawPunch.findMany({
    where: {
      tenantId,
      employeeId: "",
      timestamp: { gte: since },
    },
    take: 200,
  });

  for (const punch of orphaned) {
    const employee = await resolveEmployeeByDeviceUserId(
      tenantId,
      punch.deviceUserId,
    );
    if (!employee) continue;
    await prisma.rawPunch.update({
      where: { id: punch.id },
      data: {
        employeeId: employee.id,
        isValid: true,
        rejectedReason: null,
        isProcessed: false,
      },
    });
  }

  const unprocessed = await prisma.rawPunch.findMany({
    where: {
      tenantId,
      isProcessed: false,
      timestamp: { gte: since },
      employeeId: { not: "" },
    },
    take: 500,
  });

  const { processRawPunchForPrisma } = await import("./punch-processor.service");
  const settings = await prisma.tenantSetting.findUnique({
    where: { tenantId },
  });

  let reprocessed = 0;
  for (const punch of unprocessed) {
    try {
      const result = await processRawPunchForPrisma(
        {
          id: punch.id,
          employeeId: punch.employeeId,
          timestamp: punch.timestamp,
          tenantId: punch.tenantId,
          deviceName: punch.deviceName,
        },
        settings ?? undefined,
      );
      if (result.success) reprocessed++;
    } catch (err) {
      logger.warn(`Reconciliation reprocess failed for punch ${punch.id}`, err);
    }
  }

  const mismatches = await prisma.rawPunch.count({
    where: {
      tenantId,
      isProcessed: false,
      timestamp: { gte: since },
    },
  });

  logger.info(
    `Reconciliation tenant=${tenantId}: reprocessed=${reprocessed}, remaining=${mismatches}`,
  );

  return {
    unprocessedPunches: unprocessed.length,
    reprocessed,
    mismatches,
  };
}
