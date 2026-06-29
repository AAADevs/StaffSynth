/**
 * Minimal regularization approval workflow.
 */

import { prisma } from "../services/prisma.service";
import { AttendanceStatus, Prisma } from "@prisma/client";

const REGULARIZATION_TYPES = new Set([
  "ABSENT_TO_PAID_LEAVE",
  "MISSED_PUNCH",
  "TIME_CORRECTION",
  "LATE_JUSTIFICATION",
  "EARLY_EXIT",
]);

export class OverrideRequestService {
  async createRequest(
    tenantId: string,
    attendanceRecordId: string,
    requestedBy: string,
    requestReason: string,
    requestedByRole = "admin",
    requestType?: string,
    metadata?: Record<string, unknown>,
  ) {
    const attendance = await prisma.attendance.findFirst({
      where: { id: attendanceRecordId, tenantId, employee: { deletedAt: null } },
    });
    if (!attendance) throw new Error("Attendance record not found");
    const normalizedType = String(
      requestType ||
        (attendance.status === AttendanceStatus.ABSENT
          ? "ABSENT_TO_PAID_LEAVE"
          : "TIME_CORRECTION"),
    ).toUpperCase();
    if (!REGULARIZATION_TYPES.has(normalizedType)) {
      throw new Error("Unsupported attendance regularization request type");
    }
    if (
      normalizedType === "ABSENT_TO_PAID_LEAVE" &&
      attendance.status !== AttendanceStatus.ABSENT
    ) {
      throw new Error("Only absent records can be converted to paid leave");
    }

    const pending = await prisma.attendanceOverrideRequest.findFirst({
      where: {
        attendanceRecordId,
        requestType: normalizedType,
        status: "pending",
      },
    });
    if (pending) {
      throw new Error("A pending override request already exists for this record");
    }

    return prisma.attendanceOverrideRequest.create({
      data: {
        attendanceRecordId,
        tenantId,
        employeeId: attendance.employeeId,
        fromStatus: String(attendance.status).toLowerCase(),
        toStatus:
          normalizedType === "ABSENT_TO_PAID_LEAVE"
            ? "paid_leave"
            : String(attendance.status).toLowerCase(),
        requestType: normalizedType,
        requestedBy,
        requestedByRole,
        requestReason,
        status: "pending",
        metadata: metadata as Prisma.InputJsonValue | undefined,
      },
    });
  }

  async listRequests(tenantId: string, status?: string) {
    return prisma.attendanceOverrideRequest.findMany({
      where: {
        tenantId,
        ...(status ? { status } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        attendance: {
          include: {
            employee: {
              select: {
                firstName: true,
                lastName: true,
                employeeId: true,
              },
            },
          },
        },
      },
    });
  }

  async getRequest(tenantId: string, id: string) {
    const req = await prisma.attendanceOverrideRequest.findFirst({
      where: { id, tenantId },
      include: { attendance: true },
    });
    if (!req) throw new Error("Override request not found");
    return req;
  }

  async approve(
    tenantId: string,
    id: string,
    approvedBy: string,
    approvalReason: string,
    approvedByRole = "super_admin",
  ) {
    const req = await this.getRequest(tenantId, id);
    if (req.status !== "pending") {
      throw new Error("Request is not pending");
    }

    const attendance = req.attendance;
    const isLeaveConversion = req.requestType === "ABSENT_TO_PAID_LEAVE";
    if (isLeaveConversion && attendance.status !== AttendanceStatus.ABSENT) {
      throw new Error("Attendance is no longer absent");
    }

    await prisma.$transaction([
      prisma.attendanceOverrideRequest.update({
        where: { id },
        data: {
          status: "approved",
          approvedBy,
          approvedByRole,
          approvalReason,
          approvedAt: new Date(),
        },
      }),
      prisma.attendance.update({
        where: { id: attendance.id },
        data: {
          ...(isLeaveConversion ? { status: AttendanceStatus.PAID_LEAVE } : {}),
          isManualEdit: true,
          overrideReason: approvalReason,
          statusReason: `${req.requestType} approved`,
          updatedBy: approvedBy,
        },
      }),
    ]);

    return this.getRequest(tenantId, id);
  }

  async reject(
    tenantId: string,
    id: string,
    approvedBy: string,
    approvalReason: string,
    approvedByRole = "super_admin",
  ) {
    const req = await this.getRequest(tenantId, id);
    if (req.status !== "pending") {
      throw new Error("Request is not pending");
    }

    return prisma.attendanceOverrideRequest.update({
      where: { id },
      data: {
        status: "rejected",
        approvedBy,
        approvedByRole,
        approvalReason,
        approvedAt: new Date(),
      },
    });
  }
}

export const overrideRequestService = new OverrideRequestService();
