/**
 * Override approval workflow — ABSENT → PAID_LEAVE requests
 */

import { prisma } from "../services/prisma.service";
import { AttendanceStatus } from "@prisma/client";

export class OverrideRequestService {
  async createRequest(
    tenantId: string,
    attendanceRecordId: string,
    requestedBy: string,
    requestReason: string,
    requestedByRole = "admin",
  ) {
    const attendance = await prisma.attendance.findFirst({
      where: { id: attendanceRecordId, tenantId, employee: { deletedAt: null } },
    });
    if (!attendance) throw new Error("Attendance record not found");
    if (attendance.status !== AttendanceStatus.ABSENT) {
      throw new Error("Only absent records can be converted via override request");
    }

    const pending = await prisma.attendanceOverrideRequest.findFirst({
      where: {
        attendanceRecordId,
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
        fromStatus: "absent",
        toStatus: "paid_leave",
        requestedBy,
        requestedByRole,
        requestReason,
        status: "pending",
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
    if (attendance.status !== AttendanceStatus.ABSENT) {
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
          status: AttendanceStatus.PAID_LEAVE,
          isManualEdit: true,
          overrideReason: approvalReason,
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
