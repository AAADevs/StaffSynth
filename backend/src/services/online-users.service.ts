import { prisma } from "./prisma.service";
import {
  getOnlineSinceDate,
  ONLINE_USER_THRESHOLD_MINUTES,
} from "../common/user-activity";

function displayName(user: {
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string;
}) {
  const fullName = `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim();
  return user.name?.trim() || fullName || user.email;
}

export async function getOnlineUsersSnapshot(tenantId: string) {
  const onlineSince = getOnlineSinceDate();

  const [totalActiveUsers, onlineUsers] = await Promise.all([
    prisma.user.count({
      where: { tenantId, isActive: true, deletedAt: null },
    }),
    prisma.user.findMany({
      where: {
        tenantId,
        isActive: true,
        deletedAt: null,
        lastActiveAt: { gte: onlineSince },
      },
      select: {
        id: true,
        email: true,
        name: true,
        firstName: true,
        lastName: true,
        role: true,
        employeeId: true,
        lastActiveAt: true,
        employee: {
          where: { tenantId },
          select: {
            id: true,
            employeeId: true,
            firstName: true,
            lastName: true,
            tenantId: true,
          },
        },
      },
      orderBy: [{ lastActiveAt: "desc" }, { firstName: "asc" }],
    }),
  ]);

  const onlineWithEmployeeProfile = onlineUsers.filter(
    (user) => user.employeeId && user.employee?.tenantId === tenantId,
  ).length;

  return {
    thresholdMinutes: ONLINE_USER_THRESHOLD_MINUTES,
    totalActiveUsers,
    onlineUsers: onlineUsers.length,
    onlineWithEmployeeProfile,
    users: onlineUsers.map((user) => {
      const employee =
        user.employee?.tenantId === tenantId ? user.employee : null;

      return {
        id: user.id,
        email: user.email,
        name: displayName(user),
        role: user.role,
        employeeId: employee ? user.employeeId : null,
        employeeCode: employee?.employeeId ?? null,
        employeeName: employee
          ? `${employee.firstName} ${employee.lastName}`.trim()
          : null,
        lastActiveAt: user.lastActiveAt ? user.lastActiveAt.toISOString() : null,
      };
    }),
  };
}
