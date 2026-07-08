import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TeamMemberTodayCard } from "@/components/ess/team-member-today-card";
import { ESS_CARD_CLASS } from "@/components/ess/ess-page-shell";
import { getMyTeamTodayStatus } from "@/lib/reporting-hierarchy";

export function ManagerTeamTodayPanel({ className = "" }: { className?: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["/api/my/team/today-status"],
    queryFn: getMyTeamTodayStatus,
    refetchInterval: 60_000,
  });

  const members = data?.members ?? [];

  if (isLoading) {
    return (
      <Card className={`rounded-[16px] ${ESS_CARD_CLASS} ${className}`}>
        <CardContent className="py-10 text-center text-[#c3c8d9]">Loading your team...</CardContent>
      </Card>
    );
  }

  if (members.length === 0) {
    return null;
  }

  return (
    <Card className={`rounded-[16px] ${ESS_CARD_CLASS} ${className}`}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[#f9faff]">
          <Users className="h-5 w-5 text-[#8fc4ff]" />
          My Team Today
        </CardTitle>
        <p className="text-sm text-[#8a90a3]">
          Present or absent status for employees assigned to you.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {members.map((member) => (
          <TeamMemberTodayCard key={member.id} member={member} compact />
        ))}
      </CardContent>
    </Card>
  );
}
