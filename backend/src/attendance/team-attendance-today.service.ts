import { AttendanceStatus } from "@prisma/client";
import { prisma } from "../services/prisma.service";
import { getCompanyTimezone, companyTodayKey } from "../common/company-time";
import { activeEmployeeFilter } from "../../modules/employee/employee.filters";

export type TeamMemberTodayStatus = "present" | "absent" | "on_leave" | "holiday";

const PRESENT_STATUSES = new Set<AttendanceStatus>([
  AttendanceStatus.PRESENT,
  AttendanceStatus.LATE,
  AttendanceStatus.HALF_DAY,
]);

export interface TeamMemberTodayAttendance {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  position: string | null;
  photoUrl: string | null;
  department: { id: string; name: string } | null;
  workDate: string;
  attendanceStatus: TeamMemberTodayStatus;
  rawStatus: AttendanceStatus | null;
  clockIn: string | null;
  clockOut: string | null;
  isClockedIn: boolean;
}

function resolveTodayStatus(
  status: AttendanceStatus | undefined,
  checkIn: string | null | undefined,
): TeamMemberTodayStatus {
  if (!status) return "absent";

  if (status === AttendanceStatus.HOLIDAY) return "holiday";
  if (status === AttendanceStatus.LEAVE || status === AttendanceStatus.PAID_LEAVE) {
    return "on_leave";
  }
  if (
    PRESENT_STATUSES.has(status) ||
    (checkIn && status !== AttendanceStatus.ABSENT)
  ) {
    return "present";
  }

  return "absent";
}

export async function getTeamAttendanceToday(
  tenantId: string,
  managerEmployeeId: string,
) {
  const timezone = await getCompanyTimezone(tenantId);
  const todayKey = companyTodayKey(timezone);

  const directReports = await prisma.employee.findMany({
    where: {
      tenantId,
      reportingManagerId: managerEmployeeId,
      status: "active",
      ...activeEmployeeFilter,
    },
    select: {
      id: true,
      employeeId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      position: true,
      photoUrl: true,
      department: { select: { id: true, name: true } },
    },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });

  if (directReports.length === 0) {
    return { date: todayKey, members: [] as TeamMemberTodayAttendance[] };
  }

  const reportIds = directReports.map((employee) => employee.id);
  const records = await prisma.attendance.findMany({
    where: {
      tenantId,
      workDate: todayKey,
      employeeId: { in: reportIds },
      employee: { deletedAt: null },
    },
    select: {
      employeeId: true,
      status: true,
      checkIn: true,
      checkOut: true,
    },
  });

  const recordByEmployee = new Map(records.map((record) => [record.employeeId, record]));

  const members = directReports.map((employee) => {
    const record = recordByEmployee.get(employee.id);

    return {
      id: employee.id,
      employeeId: employee.employeeId,
      firstName: employee.firstName,
      lastName: employee.lastName,
      email: employee.email,
      phone: employee.phone,
      position: employee.position,
      photoUrl: employee.photoUrl,
      department: employee.department,
      workDate: todayKey,
      attendanceStatus: resolveTodayStatus(record?.status, record?.checkIn),
      rawStatus: record?.status ?? null,
      clockIn: record?.checkIn ?? null,
      clockOut: record?.checkOut ?? null,
      isClockedIn: Boolean(record?.checkIn && !record?.checkOut),
    };
  });

  return { date: todayKey, members };
}
