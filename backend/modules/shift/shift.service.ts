import { prisma } from '../../src/services/prisma.service';

export class ShiftService {
  async create(data: any, tenantId: string) {
    return prisma.shift.create({
      data: {
        name: data.name,
        startTime: data.startTime,
        endTime: data.endTime,
        description: data.description || "",
        // Map frontend 'workingDays' or 'daysOfWeek' to schema 'daysOfWeek'
        daysOfWeek: data.daysOfWeek || data.workingDays || [],
        // Ensure margins are integers
        clockInLateMargin: Number(data.clockInLateMargin || 0),
        clockOutEarlyMargin: Number(data.clockOutEarlyMargin || 0),
        tenantId: tenantId,
      }
    });
  }

  async getAll(tenantId: string) {
    return prisma.shift.findMany({ 
      where: { tenantId },
      orderBy: { createdAt: 'desc' } 
    });
  }

  async update(id: string, data: any, tenantId: string) {
    return prisma.shift.update({
      where: { id, tenantId }, // Security: ensures user can only update their own tenant's shifts
      data: {
        ...data,
        // Ensure daysOfWeek is properly formatted if passed
        ...(data.daysOfWeek ? { daysOfWeek: data.daysOfWeek } : {}),
      }
    });
  }

  async delete(id: string, tenantId: string) {
    return prisma.shift.delete({
      where: { 
        id,
        tenantId // Security: verifies the shift belongs to this tenant
      }
    });
  }
}
