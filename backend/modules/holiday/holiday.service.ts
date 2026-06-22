import { prisma } from "../../src/services/prisma.service";
import { AttendanceService } from "../attendance/attendance.service";
import { attendanceEvents } from "../../src/attendance/attendance-events.service";

const attendanceService = new AttendanceService();

export class HolidayService {
  async create(tenantId: string, data: any) {
    const start = new Date(data.startDate);
    const end = data.endDate ? new Date(data.endDate) : new Date(data.startDate);

    if (isNaN(start.getTime())) {
      throw new Error("Invalid startDate provided. Expected YYYY-MM-DD format.");
    }

    if (isNaN(end.getTime())) {
      throw new Error("Invalid endDate provided. Expected YYYY-MM-DD format.");
    }

    const holiday = await prisma.holiday.create({
      data: {
        name: data.name,
        startDate: start,
        endDate: end,
        isRecurring: data.isRecurring || false,
        tenantId,
      },
    });

    attendanceEvents.emit({ type: "attendance.updated", tenantId });

    return holiday;
  }

  async getAll(tenantId: string) {
    return prisma.holiday.findMany({
      where: { tenantId },
      orderBy: { startDate: "asc" },
    });
  }

  async update(tenantId: string, id: string, data: { name?: string; date?: string; isRecurring?: boolean }) {
    const existing = await prisma.holiday.findFirst({ where: { id, tenantId } });
    if (!existing) throw new Error("Holiday not found");

    const updateData: { name?: string; startDate?: Date; endDate?: Date; isRecurring?: boolean } = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.isRecurring !== undefined) updateData.isRecurring = data.isRecurring;
    if (data.date !== undefined) {
      const d = new Date(data.date);
      if (isNaN(d.getTime())) throw new Error("Invalid date format");
      updateData.startDate = d;
      updateData.endDate = d;
    }

    return prisma.holiday.update({ where: { id }, data: updateData });
  }

  async delete(tenantId: string, id: string) {
    const existing = await prisma.holiday.findFirst({ where: { id, tenantId } });
    if (!existing) throw new Error("Holiday not found");

    const startDate = existing.startDate;
    const endDate = existing.endDate ?? existing.startDate;

    await prisma.holiday.delete({ where: { id } });

    const settings = await prisma.tenantSetting.findUnique({ where: { tenantId } });
    await attendanceService.revertHolidayAttendance(
      tenantId,
      startDate,
      endDate,
      settings,
    );

    return { success: true };
  }

  async isHoliday(tenantId: string, workDate: string) {
    const checkDate = new Date(workDate);
    const holiday = await prisma.holiday.findFirst({
      where: {
        tenantId,
        startDate: { lte: checkDate },
        endDate: { gte: checkDate },
      },
    });
    return !!holiday;
  }
}
