/**
 * Punch rejection dashboard + alerts — ported from Mongo punch-rejection-dashboard.ts
 */

import { prisma } from "../services/prisma.service";
import { Prisma } from "@prisma/client";
import { subHours } from "date-fns";
import { attendanceEvents } from "./attendance-events.service";

export class PunchRejectionService {
  async getRejections(
    tenantId: string,
    hoursBack = 24,
    limit = 100,
    reason?: string,
  ) {
    const since = subHours(new Date(), hoursBack);
    const punches = await prisma.rawPunch.findMany({
      where: {
        tenantId,
        receivedAt: { gte: since },
        isValid: false,
        ...(reason ? { rejectedReason: reason } : {}),
      },
      orderBy: { receivedAt: "desc" },
      take: limit,
    });

    const employeeIds = [
      ...new Set(punches.map((p) => p.employeeId).filter(Boolean)),
    ];
    const employees = await prisma.employee.findMany({
      where: { id: { in: employeeIds } },
      select: { id: true, firstName: true, lastName: true },
    });
    const nameById = new Map(
      employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]),
    );

    return {
      rejections: punches.map((p) => ({
        id: p.id,
        deviceId: p.deviceId,
        deviceUserId: p.deviceUserId,
        punchTimeUTC: p.timestamp,
        receivedAt: p.receivedAt,
        rejectedReason: p.rejectedReason ?? "UNKNOWN",
        employeeId: p.employeeId || undefined,
        employeeName: p.employeeId
          ? nameById.get(p.employeeId)
          : undefined,
      })),
    };
  }

  async getRejectionStats(tenantId: string, hoursBack = 24) {
    const since = subHours(new Date(), hoursBack);
    const [totalPunches, rejected] = await Promise.all([
      prisma.rawPunch.count({
        where: { tenantId, receivedAt: { gte: since } },
      }),
      prisma.rawPunch.findMany({
        where: { tenantId, receivedAt: { gte: since }, isValid: false },
      }),
    ]);

    const byReason: Record<string, number> = {};
    for (const p of rejected) {
      const r = p.rejectedReason ?? "UNKNOWN";
      byReason[r] = (byReason[r] ?? 0) + 1;
    }

    const recent = await this.getRejections(tenantId, hoursBack, 20);

    return {
      totalPunches,
      rejectedCount: rejected.length,
      rejectionRate:
        totalPunches > 0
          ? Math.round((rejected.length / totalPunches) * 10000) / 100
          : 0,
      byReason,
      recentRejections: recent.rejections,
    };
  }

  async getAlerts(tenantId: string, limit = 50) {
    const alerts = await prisma.attendanceAlert.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return { alerts };
  }

  async acknowledgeAlert(alertId: string, tenantId: string) {
    const alert = await prisma.attendanceAlert.findFirst({
      where: { id: alertId, tenantId },
    });
    if (!alert) return null;
    await prisma.attendanceAlert.update({
      where: { id: alertId },
      data: { acknowledged: true, acknowledgedAt: new Date() },
    });
    return { success: true, message: "Alert acknowledged" };
  }

  async triggerAlert(
    tenantId: string,
    type: string,
    message: string,
    severity = "warning",
    data?: Record<string, unknown>,
  ) {
    const alert = await prisma.attendanceAlert.create({
      data: {
        tenantId,
        type,
        message,
        severity,
        data: (data ?? {}) as Prisma.InputJsonValue,
      },
    });
    attendanceEvents.emit({
      type: "device.sync.completed",
      tenantId,
    });
    return alert;
  }

  async runAlertChecks(tenantId: string) {
    const stats = await this.getRejectionStats(tenantId, 1);
    if (stats.rejectionRate > 5 && stats.rejectedCount >= 3) {
      await this.triggerAlert(
        tenantId,
        "HIGH_REJECTION_RATE",
        `High rejection rate: ${stats.rejectionRate}% in last hour`,
        "error",
        stats,
      );
    }

    const pending = await prisma.rawPunch.count({
      where: { tenantId, isProcessed: false, isValid: true },
    });
    if (pending > 50) {
      await this.triggerAlert(
        tenantId,
        "SYNC_DELAYED",
        `${pending} punches pending processing`,
        "warning",
        { pending },
      );
    }
  }
}

export const punchRejectionService = new PunchRejectionService();
