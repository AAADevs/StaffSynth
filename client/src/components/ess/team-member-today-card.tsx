import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Building2, Mail, Phone } from "lucide-react";
import {
  employeeDisplayName,
  type TeamMemberTodayAttendance,
  type TeamMemberTodayStatus,
} from "@/lib/reporting-hierarchy";

function attendanceBadgeClass(status: TeamMemberTodayStatus): string {
  switch (status) {
    case "present":
      return "border border-green-500/30 bg-green-500/15 text-green-300";
    case "absent":
      return "border border-red-500/30 bg-red-500/15 text-red-300";
    case "on_leave":
      return "border border-yellow-500/30 bg-yellow-500/15 text-yellow-300";
    case "holiday":
      return "border border-purple-500/30 bg-purple-500/15 text-purple-300";
    default:
      return "border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.6)] text-[#c3c8d9]";
  }
}

function attendanceBadgeLabel(member: TeamMemberTodayAttendance): string {
  if (member.attendanceStatus === "present" && member.isClockedIn) {
    return "Clocked In";
  }

  switch (member.attendanceStatus) {
    case "present":
      return "Present";
    case "absent":
      return "Absent";
    case "on_leave":
      return "On Leave";
    case "holiday":
      return "Holiday";
    default:
      return "Absent";
  }
}

export function TeamMemberTodayCard({
  member,
  compact = false,
}: {
  member: TeamMemberTodayAttendance;
  compact?: boolean;
}) {
  const fullName = employeeDisplayName(member);
  const initials =
    `${member.firstName?.[0] ?? ""}${member.lastName?.[0] ?? ""}`.toUpperCase() || "SS";

  return (
    <div className="rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.58)] p-4">
      <div className="flex items-center gap-3">
        <Avatar className="h-11 w-11 shrink-0 border border-[rgba(91,112,151,0.35)]">
          <AvatarImage src={member.photoUrl || undefined} alt={fullName} />
          <AvatarFallback className="bg-[rgba(47,140,255,0.22)] text-[#f9faff]">
            {initials}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-medium text-[#f9faff]">{fullName}</h3>
          <p className="truncate text-sm text-[#c3c8d9]">{member.position || "Employee"}</p>
          <p className="truncate text-xs text-[#8a90a3]">
            {member.department?.name || "No department"} · {member.employeeId}
          </p>
        </div>
        <Badge className={`shrink-0 ${attendanceBadgeClass(member.attendanceStatus)}`}>
          {attendanceBadgeLabel(member)}
        </Badge>
      </div>

      {!compact && (
        <div className="mt-4 space-y-2 text-sm text-[#c3c8d9]">
          {member.email && (
            <p className="flex items-center gap-2 truncate">
              <Mail className="h-4 w-4 shrink-0 text-[#8fc4ff]" />
              {member.email}
            </p>
          )}
          {member.phone && (
            <p className="flex items-center gap-2 truncate">
              <Phone className="h-4 w-4 shrink-0 text-[#8fc4ff]" />
              {member.phone}
            </p>
          )}
          <p className="flex items-center gap-2 truncate">
            <Building2 className="h-4 w-4 shrink-0 text-[#8fc4ff]" />
            {member.department?.name || "No department assigned"}
          </p>
        </div>
      )}
    </div>
  );
}
