// modules/tenant/tenant-setting.service.ts
import { prisma } from "../../src/services/prisma.service";
import path from "path";
import fs from "fs/promises";
import { sanitizeTenantSettingInput } from "./tenant-setting.mapper";

export class TenantSettingService {
  async getByTenantId(tenantId: string) {
    return prisma.tenantSetting.findUnique({
      where: { tenantId },
    });
  }

  async updateSettings(tenantId: string, data: Record<string, unknown>) {
    const prismaData = sanitizeTenantSettingInput(data);

    if (prismaData.logoUrl) {
      const current = await this.getByTenantId(tenantId);
      if (current?.logoUrl && current.logoUrl !== prismaData.logoUrl) {
        await this.deleteFile(current.logoUrl);
      }
    }

    return prisma.tenantSetting.upsert({
      where: { tenantId },
      update: prismaData,
      create: {
        ...prismaData,
        tenantId,
      },
    });
  }

  // Helper to remove files from VPS storage
  private async deleteFile(relativeUrl: string) {
    try {
      // Logic: removes leading slash and joins with root directory
      const filePath = path.join(process.cwd(), relativeUrl);
      await fs.unlink(filePath);
    } catch (error) {
      console.error("Cleanup error (file might not exist):", error);
    }
  }
}
