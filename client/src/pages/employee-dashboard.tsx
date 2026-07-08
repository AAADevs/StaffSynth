/**
 * Employee Dashboard Page
 *
 * Landing page for employees showing:
 * - Welcome message
 * - Quick stats (present, absent, leave balance, upcoming event)
 * - Attendance bar chart
 */

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { asApiArray } from "@/lib/api-normalize";
import { EmployeeAttendanceBarChart } from "@/components/attendance/EmployeeAttendanceBarChart";
import { ManagerTeamTodayPanel } from "@/components/ess/manager-team-today-panel";
import { StatCard, type StatCardTitle } from "@/components/stat-card";
import { EssPageShell } from "@/components/ess/ess-page-shell";
import { usePermissions } from "@/hooks/usePermissions";

const imgIcon12 = "https://www.figma.com/api/mcp/asset/2dfe5404-014f-437d-971c-fe28f5321a80";
const imgIcon13 = "https://www.figma.com/api/mcp/asset/5d114014-39be-4fd0-afdc-b8c6178a0621";
const imgIcon14 = "https://www.figma.com/api/mcp/asset/753e7c3a-9197-422a-9ded-05bed1fde08d";
const imgIcon15 = "https://www.figma.com/api/mcp/asset/5c34fc2c-fee7-4521-958a-fcf2bf6a305c";

interface LeaveBalanceSummary {
  leaveTypeId: number;
  leaveTypeName: string;
  total: number;
  used: number;
  remaining: number;
}

interface AttendanceDay {
  workDate: string;
  status: string;
  firstIn?: string;
  lastOut?: string;
  workHours?: number;
}

interface Holiday {
  id: string;
  name: string;
  startDate: string;
  endDate: string | null;
  isRecurring: boolean;
}

function getNextHoliday(holidays: Holiday[]) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const upcoming = holidays
    .map((holiday) => {
      const start = new Date(holiday.startDate);
      start.setHours(0, 0, 0, 0);
      return { ...holiday, start };
    })
    .filter((holiday) => holiday.start >= today)
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  return upcoming[0] ?? null;
}

export default function EmployeeDashboard() {
  const [, setLocation] = useLocation();
  const { canViewHrDashboard } = usePermissions();
  const currentYear = new Date().getFullYear();

  const { data: profile } = useQuery<any>({
    queryKey: ["/api/employee/profile"],
  });

  const { data: leaveBalance = [], isLoading: leaveBalanceLoading } = useQuery<LeaveBalanceSummary[]>({
    queryKey: ["/api/my/leave-balance"],
    queryFn: async () => {
      const res = await fetch("/api/my/leave-balance", { credentials: "include" });
      if (!res.ok) return [];
      return asApiArray<LeaveBalanceSummary>(await res.json());
    },
  });

  const { data: attendance = [], isLoading: attendanceLoading } = useQuery<AttendanceDay[]>({
    queryKey: ["/api/my/attendance"],
    queryFn: async () => {
      const res = await fetch("/api/my/attendance", { credentials: "include" });
      if (!res.ok) return [];
      return asApiArray<AttendanceDay>(await res.json());
    },
  });

  const { data: holidays = [], isLoading: holidaysLoading } = useQuery<Holiday[]>({
    queryKey: ["/api/my/holidays", { upcoming: true, year: currentYear }],
    queryFn: async () => {
      const res = await fetch(`/api/my/holidays?upcoming=true&year=${currentYear}`, {
        credentials: "include",
      });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const presentDays = attendance.filter(
    (day) => day.status === "present" || day.status === "half_day",
  ).length;
  const absentDays = attendance.filter((day) => day.status === "absent").length;
  const totalLeaveRemaining = leaveBalance.reduce((sum, balance) => sum + balance.remaining, 0);

  const nextHoliday = useMemo(() => getNextHoliday(holidays), [holidays]);
  const daysUntilHoliday = useMemo(() => {
    if (!nextHoliday) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.ceil((nextHoliday.start.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  }, [nextHoliday]);

  const statsCards: Array<{
    title: StatCardTitle;
    value: number | string;
    icon: string;
    customTrendText?: string;
    gradientFrom: string;
    gradientTo: string;
    bgBlur1: string;
    bgBlur2: string;
    onClick?: () => void;
  }> = [
    {
      title: "present days",
      value: presentDays,
      icon: imgIcon15,
      customTrendText: "Marked present this month",
      gradientFrom: "from-[#b24cff]",
      gradientTo: "to-[#d08cff]",
      bgBlur1: "bg-[rgba(178,76,255,0.4)]",
      bgBlur2: "bg-[rgba(47,140,255,0.4)]",
      onClick: () => setLocation("/my-attendance"),
    },
    {
      title: "absent days",
      value: absentDays,
      icon: imgIcon13,
      customTrendText: "Marked absent this month",
      gradientFrom: "from-[#ff3fbf]",
      gradientTo: "to-[#ff7bd4]",
      bgBlur1: "bg-[rgba(47,140,255,0.4)]",
      bgBlur2: "bg-[rgba(47,140,255,0.4)]",
      onClick: () => setLocation("/my-attendance"),
    },
    {
      title: "leave balance",
      value: totalLeaveRemaining % 1 === 0 ? totalLeaveRemaining : totalLeaveRemaining.toFixed(1),
      icon: imgIcon12,
      customTrendText: "Days remaining across all types",
      gradientFrom: "from-[#2f8cff]",
      gradientTo: "to-[#76b4ff]",
      bgBlur1: "bg-[rgba(178,76,255,0.4)]",
      bgBlur2: "bg-[rgba(47,140,255,0.4)]",
      onClick: () => setLocation("/my-leaves"),
    },
    {
      title: "upcoming event",
      value: nextHoliday ? (daysUntilHoliday ?? 0) : "—",
      icon: imgIcon14,
      customTrendText: nextHoliday
        ? `${nextHoliday.name} · ${nextHoliday.start.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })}`
        : "No upcoming holidays",
      gradientFrom: "from-[#8e31d9]",
      gradientTo: "to-[#b24cff]",
      bgBlur1: "bg-[rgba(178,76,255,0.4)]",
      bgBlur2: "bg-[rgba(47,140,255,0.4)]",
      onClick: () => setLocation("/holidays"),
    },
  ];

  const statsLoading = attendanceLoading || leaveBalanceLoading || holidaysLoading;

  const now = new Date();
  const chartYear = now.getFullYear();
  const chartMonth = now.getMonth() + 1;
  const currentMonthLabel = now.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  return (
    <EssPageShell>
      <div className="flex flex-col gap-6">
        <div className="bg-gradient-to-r from-[rgba(47,140,255,0.1)] to-[rgba(178,76,255,0.1)] rounded-xl p-6 border border-[rgba(38,52,83,0.3)]">
          <h2 className="text-2xl font-semibold text-[#f9faff]">
            Welcome back, {profile?.firstName || "Employee"}!
          </h2>
          <p className="text-[#c3c8d9] mt-1">Real-time overview of your attendance and leave.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {statsCards.map((stat) => (
            <button
              key={stat.title}
              type="button"
              onClick={stat.onClick}
              className="w-full text-left cursor-pointer rounded-2xl transition-transform hover:scale-[1.01] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2f8cff]/50"
            >
              <StatCard
                title={stat.title}
                value={stat.value}
                icon={stat.icon}
                isLoading={statsLoading}
                customTrendText={stat.customTrendText}
                gradientFrom={stat.gradientFrom}
                gradientTo={stat.gradientTo}
                bgBlur1={stat.bgBlur1}
                bgBlur2={stat.bgBlur2}
              />
            </button>
          ))}
        </div>

        {!canViewHrDashboard && <ManagerTeamTodayPanel />}

        <EmployeeAttendanceBarChart
          records={attendance}
          year={chartYear}
          month={chartMonth}
          periodLabel={currentMonthLabel}
          isLoading={attendanceLoading}
        />
      </div>
    </EssPageShell>
  );
}
