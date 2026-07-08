import { apiRequest } from "@/lib/queryClient";

export interface ReportingEmployee {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  position?: string | null;
  status?: string;
  photoUrl?: string | null;
  reportingManagerId?: string | null;
  reportingManager?: ReportingEmployee | null;
  department?: {
    id: string;
    name: string;
  } | null;
  shift?: {
    id: string;
    name: string;
  } | null;
}

export interface ReportingTreeNode extends ReportingEmployee {
  directReports: ReportingTreeNode[];
}

export async function assignReportingManager(
  employeeId: string,
  reportingManagerId: string | null,
) {
  const res = await apiRequest("PATCH", `/api/employees/${employeeId}/reporting-manager`, {
    reportingManagerId,
  });
  return (await res.json()) as ReportingEmployee;
}

export async function getMyDirectReports() {
  const res = await apiRequest("GET", "/api/employees/me/direct-reports");
  return (await res.json()) as ReportingEmployee[];
}

export async function getMyReportingManager() {
  const res = await apiRequest("GET", "/api/employees/me/reporting-manager");
  return (await res.json()) as ReportingEmployee | null;
}

export async function getOrgTree() {
  const res = await apiRequest("GET", "/api/employees/org-tree");
  return (await res.json()) as ReportingTreeNode[];
}

export type TeamMemberTodayStatus = "present" | "absent" | "on_leave" | "holiday";

export interface TeamMemberTodayAttendance {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  position?: string | null;
  photoUrl?: string | null;
  department?: { id: string; name: string } | null;
  workDate: string;
  attendanceStatus: TeamMemberTodayStatus;
  rawStatus: string | null;
  clockIn: string | null;
  clockOut: string | null;
  isClockedIn: boolean;
}

export async function getMyTeamTodayStatus() {
  const res = await apiRequest("GET", "/api/my/team/today-status");
  return (await res.json()) as { date: string; members: TeamMemberTodayAttendance[] };
}

export function employeeDisplayName(employee?: Pick<ReportingEmployee, "firstName" | "lastName"> | null) {
  if (!employee) return "Unassigned";
  return `${employee.firstName ?? ""} ${employee.lastName ?? ""}`.trim() || "Unnamed employee";
}
