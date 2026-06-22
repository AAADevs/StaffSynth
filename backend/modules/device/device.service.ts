import logger from "../../src/common/logger";
import { prisma } from "../../src/services/prisma.service";
import { scheduleAttendanceFetching } from "../../src/services/queue.service";
import { zkService } from "../../src/services/zk.service";
import { sanitizeDeviceInput } from "./device.mapper";

// modules/device/device.service.ts
export class DeviceService {
  async create(data: Record<string, unknown>, tenantId: string) {
    const prismaData = sanitizeDeviceInput(data);

    const device = await prisma.device.create({
      data: {
        ...prismaData,
        name: prismaData.name ?? "Device",
        ip: prismaData.ip ?? "",
        port: prismaData.port ?? 4370,
        tenantId,
        deviceModel: prismaData.deviceModel ?? "K50",
        deviceType: prismaData.deviceType ?? "ZKTeco",
        protocol: prismaData.protocol ?? "TCP/IP",
        timeout: prismaData.timeout ?? 10000,
        retryCount: prismaData.retryCount ?? 3,
        retryDelay: prismaData.retryDelay ?? 1000,
        syncMode: prismaData.syncMode ?? "scheduled",
        isActive: prismaData.isActive ?? true,
        passcodeEnabled: prismaData.passcodeEnabled ?? false,
      },
    });
    return device;
  }

  async getAll(tenantId: string) {
    return prisma.device.findMany({
      where: { tenantId },
    });
  }

  async update(id: string, tenantId: string, data: Record<string, unknown>) {
    const existing = await prisma.device.findFirst({
      where: { id, tenantId },
    });
    if (!existing) {
      throw new Error("Device not found");
    }

    const prismaData = sanitizeDeviceInput(data);
    if (Object.keys(prismaData).length === 0) {
      return existing;
    }

    const device = await prisma.device.update({
      where: { id: existing.id },
      data: prismaData,
    });

    await scheduleAttendanceFetching();
    return device;
  }

  async delete(id: string, tenantId: string) {
    const existing = await prisma.device.findFirst({
      where: { id, tenantId },
    });
    if (!existing) {
      throw new Error("Device not found");
    }

    await prisma.device.delete({
      where: { id: existing.id },
    });

    // await scheduleAttendanceFetching();
  }

  async getDeviceBytenant(tenantId: string) {
    try {
      return await prisma.device.findFirst({
        where: { tenantId, isActive: true },
      });
    } catch (err: any) {
      console.error(`Error fetching device for tenant ${tenantId}:`, err);
      throw new Error("Failed to fetch device");
    }
  }

  async clearAndResync(tenantId: string) {
    
await prisma.rawPunch.updateMany({
    where: { tenantId: tenantId },
    data: { isProcessed: false } // Reset this to false to trigger re-processing
  });

    logger.info(`Cleared is skip records for tenant ${tenantId}`);

    // 2. Get all devices for this tenant
    const devices = await prisma.device.findMany({
      where: { tenantId },
    });

    // 3. Trigger background sync
    for (const device of devices) {
      zkService.fetchAttendance(device.id).catch((err) => {
        logger.error(`Resync failed for device ${device.id}:`, err);
      });
    }

    return devices.length;
  }
}
