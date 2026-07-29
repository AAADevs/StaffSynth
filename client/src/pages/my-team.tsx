import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, Clock, Mail, Phone, UserRound, Users, X } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { EssPageShell, ESS_CARD_CLASS } from "@/components/ess/ess-page-shell";
import {
  employeeDisplayName,
  getMyDirectReports,
  getMyReportingManager,
  getMyTeamTodayStatus,
  type ReportingEmployee,
} from "@/lib/reporting-hierarchy";
import { TeamMemberTodayCard } from "@/components/ess/team-member-today-card";

interface TeamLeaveRequest {
  id: string;
  employeeId: string;
  employeeName?: string;
  leaveTypeId?: string;
  startDate: string;
  endDate: string;
  totalDays?: number;
  status: string;
  notes?: string | null;
  assignedApproverName?: string | null;
}

export default function MyTeam() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: directReports = [], isLoading: reportsLoading } = useQuery<ReportingEmployee[]>({
    queryKey: ["/api/employees/me/direct-reports"],
    queryFn: getMyDirectReports,
  });

  const { data: teamTodayStatus, isLoading: teamTodayLoading } = useQuery({
    queryKey: ["/api/my/team/today-status"],
    queryFn: getMyTeamTodayStatus,
    refetchInterval: 60_000,
  });

  const { data: reportingManager, isLoading: managerLoading } = useQuery<ReportingEmployee | null>({
    queryKey: ["/api/employees/me/reporting-manager"],
    queryFn: getMyReportingManager,
  });

  const { data: teamLeaveRequests = [], isLoading: leaveLoading } = useQuery<TeamLeaveRequest[]>({
    queryKey: ["/api/my/team/leave-requests", { status: "pending" }],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/my/team/leave-requests?status=pending");
      return res.json();
    },
  });

  const leaveStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "approved" | "rejected" }) => {
      const res = await apiRequest("PATCH", `/api/my/team/leave-requests/${id}/status`, {
        status,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/my/team/leave-requests"] });
      toast({ title: "Leave request updated" });
    },
    onError: (error: Error) => {
      toast({
        title: "Unable to update leave request",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const isLoading = reportsLoading || managerLoading || teamTodayLoading;
  const teamMembers = teamTodayStatus?.members ?? [];

  return (
    <EssPageShell className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className={`rounded-[16px] ${ESS_CARD_CLASS} lg:col-span-2`}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-[#f9faff]">
              <Users className="h-5 w-5 text-[#8fc4ff]" />
              Direct Reports
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold text-[#f9faff]">{directReports.length}</p>
            <p className="mt-1 text-sm text-[#c3c8d9]">
              Active employees currently assigned to you as their reporting manager.
            </p>
          </CardContent>
        </Card>

        <Card className={`rounded-[16px] ${ESS_CARD_CLASS}`}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-[#f9faff]">
              <UserRound className="h-5 w-5 text-[#b24cff]" />
              Manager
            </CardTitle>
          </CardHeader>
          <CardContent>
            {reportingManager ? (
              <EmployeeCard employee={reportingManager} compact />
            ) : (
              <p className="text-sm text-[#c3c8d9]">No reporting manager assigned.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className={`rounded-[16px] ${ESS_CARD_CLASS}`}>
        <CardHeader>
          <CardTitle className="text-[#f9faff]">Team Members</CardTitle>
          {teamTodayStatus?.date && (
            <p className="text-sm text-[#8a90a3]">
              Today&apos;s attendance · {teamTodayStatus.date}
            </p>
          )}
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="py-10 text-center text-[#c3c8d9]">Loading your team...</p>
          ) : teamMembers.length === 0 ? (
            <div className="py-12 text-center">
              <Users className="mx-auto mb-3 h-10 w-10 text-[#8fc4ff]" />
              <p className="text-[#f9faff]">No direct reports yet</p>
              <p className="mt-1 text-sm text-[#8a90a3]">
                Employees assigned to you will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {teamMembers.map((member) => (
                <TeamMemberTodayCard key={member.id} member={member} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className={`rounded-[16px] ${ESS_CARD_CLASS}`}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-[#f9faff]">
            <Clock className="h-5 w-5 text-[#facc15]" />
            Team Leave Requests
          </CardTitle>
        </CardHeader>
        <CardContent>
          {leaveLoading ? (
            <p className="py-8 text-center text-[#c3c8d9]">Loading team leave requests...</p>
          ) : teamLeaveRequests.length === 0 ? (
            <p className="py-8 text-center text-[#c3c8d9]">No pending team leave requests.</p>
          ) : (
            <div className="space-y-3">
              {teamLeaveRequests.map((request) => (
                <div
                  key={request.id}
                  className="flex flex-col gap-3 rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.58)] p-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium text-[#f9faff]">
                        {request.employeeName || `Employee ${request.employeeId}`}
                      </h3>
                      <Badge className="border border-yellow-500/30 bg-yellow-500/15 text-yellow-300">
                        {request.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-[#c3c8d9]">
                      {new Date(request.startDate).toLocaleDateString()} -{" "}
                      {new Date(request.endDate).toLocaleDateString()} ·{" "}
                      {request.totalDays ?? "-"} days
                    </p>
                    {request.notes && (
                      <p className="mt-1 max-w-2xl text-sm text-[#8a90a3]">{request.notes}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={leaveStatusMutation.isPending}
                      onClick={() => leaveStatusMutation.mutate({ id: request.id, status: "approved" })}
                      className="text-green-400 hover:bg-green-500/10 hover:text-green-300"
                    >
                      <Check className="mr-1 h-4 w-4" />
                      Approve
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={leaveStatusMutation.isPending}
                      onClick={() => leaveStatusMutation.mutate({ id: request.id, status: "rejected" })}
                      className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
                    >
                      <X className="mr-1 h-4 w-4" />
                      Reject
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </EssPageShell>
  );
}

function EmployeeCard({ employee, compact = false }: { employee: ReportingEmployee; compact?: boolean }) {
  const fullName = employeeDisplayName(employee);
  const initials = `${employee.firstName?.[0] ?? ""}${employee.lastName?.[0] ?? ""}`.toUpperCase() || "SS";

  return (
    <div className="rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.58)] p-4">
      <div className="flex items-start gap-3">
        <Avatar className="h-12 w-12 border border-[rgba(91,112,151,0.35)]">
          <AvatarImage src={employee.photoUrl || undefined} alt={fullName} />
          <AvatarFallback className="bg-[rgba(47,140,255,0.22)] text-[#f9faff]">
            {initials}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-medium text-[#f9faff]">{fullName}</h3>
          <p className="truncate text-sm text-[#c3c8d9]">{employee.position || "Employee"}</p>
          <p className="truncate text-xs text-[#8a90a3]">
            {employee.department?.name || "No department"} · {employee.employeeId}
          </p>
        </div>
        {employee.status && (
          <Badge className="border border-green-500/30 bg-green-500/15 text-green-300">
            {employee.status}
          </Badge>
        )}
      </div>

      {!compact && (
        <div className="mt-4 space-y-2 text-sm text-[#c3c8d9]">
          {employee.email && (
            <p className="flex items-center gap-2 truncate">
              <Mail className="h-4 w-4 shrink-0 text-[#8fc4ff]" />
              {employee.email}
            </p>
          )}
          {employee.phone && (
            <p className="flex items-center gap-2 truncate">
              <Phone className="h-4 w-4 shrink-0 text-[#8fc4ff]" />
              {employee.phone}
            </p>
          )}
          <p className="flex items-center gap-2 truncate">
            <Building2 className="h-4 w-4 shrink-0 text-[#8fc4ff]" />
            {employee.department?.name || "No department assigned"}
          </p>
        </div>
      )}
    </div>
  );
}
