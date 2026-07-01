/**
 * My Attendance Page
 * 
 * Employee self-service page showing:
 * - Monthly attendance calendar view
 * - Attendance details (clock in/out times, work hours)
 * - Monthly summary statistics
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Loader2, Timer } from "lucide-react";
import { formatInCompanyTimezone } from "@/lib/timezone";
import { formatNaiveDateTimeTime } from "@/lib/shift-times";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";

interface AttendanceDay {
  workDate: string;
  status: string;
  firstIn?: string;
  lastOut?: string;
  clockIn?: string;
  clockOut?: string;
  workHours?: number;
  overtimeHours?: number;
  breakMinutes?: number;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
});

function parseDate(value?: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value?: string) {
  const date = parseDate(value);
  return date ? dateFormatter.format(date) : "-";
}

function formatAttendanceTime(value?: string, timezone = "Asia/Karachi") {
  if (!value) return "-";
  const naiveTime = formatNaiveDateTimeTime(value);
  if (naiveTime) return naiveTime;
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "-";
    return formatInCompanyTimezone(date, "hh:mm a", timezone);
  } catch {
    return "-";
  }
}

function formatStatus(status: string) {
  return status.replace(/_/g, " ");
}

export default function MyAttendance() {
  const companyTimezone = useCompanyTimezone();
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 6;
  const yearOptions = Array.from({ length: 7 }, (_, index) => now.getFullYear() - 3 + index);

  const { data: attendance = [], isLoading } = useQuery<AttendanceDay[]>({
    queryKey: ["/api/my/attendance", { month, year }],
    queryFn: async () => {
      const res = await fetch(`/api/my/attendance?month=${month}&year=${year}`);
      if (!res.ok) throw new Error("Failed to fetch attendance");
      return res.json();
    },
  });

  const goToPreviousMonth = () => {
    setCurrentPage(1);
    if (month === 1) {
      setMonth(12);
      setYear(year - 1);
    } else {
      setMonth(month - 1);
    }
  };

  const goToNextMonth = () => {
    setCurrentPage(1);
    if (month === 12) {
      setMonth(1);
      setYear(year + 1);
    } else {
      setMonth(month + 1);
    }
  };

  const handleMonthChange = (value: string) => {
    setCurrentPage(1);
    setMonth(Number(value));
  };

  const handleYearChange = (value: string) => {
    setCurrentPage(1);
    setYear(Number(value));
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'present': return 'bg-[rgba(34,197,94,0.16)] text-[#22c55e] border-[rgba(34,197,94,0.3)]';
      case 'absent': return 'bg-[rgba(255,62,122,0.16)] text-[#ff3e7a] border-[rgba(255,62,122,0.3)]';
      case 'paid_leave': return 'bg-[rgba(47,140,255,0.16)] text-[#76b4ff] border-[rgba(47,140,255,0.3)]';
      case 'half_day': return 'bg-[rgba(250,204,21,0.14)] text-[#facc15] border-[rgba(250,204,21,0.28)]';
      case 'holiday': return 'bg-[rgba(178,76,255,0.16)] text-[#c084fc] border-[rgba(178,76,255,0.3)]';
      case 'weekend': return 'bg-[rgba(156,163,175,0.12)] text-[#c3c8d9] border-[rgba(156,163,175,0.22)]';
      default: return 'bg-[rgba(156,163,175,0.12)] text-[#c3c8d9] border-[rgba(156,163,175,0.22)]';
    }
  };

  // Summary stats
  const presentDays = attendance.filter(a => a.status === 'present').length;
  const absentDays = attendance.filter(a => a.status === 'absent').length;
  const leaveDays = attendance.filter(a => a.status === 'paid_leave').length;
  const halfDays = attendance.filter(a => a.status === 'half_day').length;
  const totalWorkHours = attendance.reduce((sum, a) => sum + (a.workHours || 0), 0);
  const totalOvertimeHours = attendance.reduce((sum, a) => sum + (a.overtimeHours || 0), 0);
  const totalPages = Math.max(1, Math.ceil(attendance.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedAttendance = attendance.slice(
    (safeCurrentPage - 1) * pageSize,
    safeCurrentPage * pageSize,
  );
  const firstVisibleRecord = attendance.length ? (safeCurrentPage - 1) * pageSize + 1 : 0;
  const lastVisibleRecord = Math.min(safeCurrentPage * pageSize, attendance.length);
  const stats = [
    { label: "Present", value: presentDays, accent: "text-[#22c55e]" },
    { label: "Absent", value: absentDays, accent: "text-[#ff3e7a]" },
    { label: "Leave", value: leaveDays, accent: "text-[#76b4ff]" },
    { label: "Half Day", value: halfDays, accent: "text-[#facc15]" },
    { label: "Work Hours", value: totalWorkHours.toFixed(1), accent: "text-[#f9faff]" },
    { label: "Overtime", value: totalOvertimeHours.toFixed(1), accent: "text-[#b24cff]" },
  ];

  return (
    <div className="relative flex h-full w-full flex-col gap-3" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <div className="pointer-events-none absolute right-[-120px] top-[-120px] h-[260px] w-[260px] rounded-full bg-[rgba(47,140,255,0.12)] blur-[100px]" />
      <div className="pointer-events-none absolute left-[-160px] top-[120px] h-[320px] w-[320px] rounded-full bg-[rgba(178,76,255,0.1)] blur-[110px]" />

      <div className="relative overflow-hidden rounded-[16px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.56)] p-3 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.18)]">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(47,140,255,0.65)] to-transparent" />
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.72)]">
              <CalendarDays className="h-4 w-4 text-[#76b4ff]" />
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.12em] text-[#8a90a3]">Selected Month</p>
              <div className="mt-1 flex items-center gap-2">
                <Select value={String(month)} onValueChange={handleMonthChange}>
                  <SelectTrigger className="h-8 w-[132px] rounded-[10px] border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] text-xs text-[#f9faff]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.96)] text-[#f9faff]">
                    {MONTHS.map((monthName, index) => (
                      <SelectItem key={monthName} value={String(index + 1)}>
                        {monthName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={String(year)} onValueChange={handleYearChange}>
                  <SelectTrigger className="h-8 w-[92px] rounded-[10px] border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] text-xs text-[#f9faff]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.96)] text-[#f9faff]">
                    {yearOptions.map((option) => (
                      <SelectItem key={option} value={String(option)}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={goToPreviousMonth}
              className="h-8 w-8 rounded-[10px] border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.85)] hover:text-[#f9faff]"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={goToNextMonth}
              className="h-8 w-8 rounded-[10px] border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.85)] hover:text-[#f9faff]"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      <div className="relative grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {stats.map((stat) => (
          <Card key={stat.label} className="overflow-hidden rounded-[14px] border-[rgba(38,52,83,0.45)] bg-[rgba(14,22,42,0.58)] shadow-none">
            <CardContent className="p-3">
              <p className={`text-xl font-semibold leading-none ${stat.accent}`}>{stat.value}</p>
              <p className="mt-1.5 text-[11px] text-[#8a90a3]">{stat.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="relative flex min-h-0 flex-1 overflow-hidden rounded-[16px] border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.56)] shadow-none">
        <CardContent className="flex h-full min-h-0 w-full flex-col p-0">
          <div className="flex items-center justify-between border-b border-[rgba(38,52,83,0.45)] px-4 py-3">
            <div>
              <h3 className="text-sm font-medium text-[#f9faff]">Daily Records</h3>
              <p className="mt-0.5 text-[11px] text-[#8a90a3]">Clock activity and daily totals</p>
            </div>
            <div className="hidden h-8 items-center gap-2 rounded-[10px] border border-[rgba(38,52,83,0.45)] bg-[rgba(14,22,42,0.58)] px-3 text-[11px] text-[#c3c8d9] sm:flex">
              <Timer className="h-3.5 w-3.5 text-[#76b4ff]" />
              {attendance.length} records
            </div>
          </div>

          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#76b4ff]" />
              <p className="text-sm text-[#c3c8d9]">Loading attendance...</p>
            </div>
          ) : attendance.length > 0 ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr className="border-b border-[rgba(38,52,83,0.45)] bg-[rgba(14,22,42,0.35)]">
                    <th className="px-4 py-2.5 text-left text-[10px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]">Date</th>
                    <th className="px-4 py-2.5 text-left text-[10px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]">Clock In</th>
                    <th className="px-4 py-2.5 text-left text-[10px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]">Clock Out</th>
                    <th className="px-4 py-2.5 text-left text-[10px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]">Status</th>
                    <th className="px-4 py-2.5 text-right text-[10px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]">Hours</th>
                    <th className="px-4 py-2.5 text-right text-[10px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]">Overtime</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedAttendance.map((day, i) => (
                    <tr key={`${day.workDate}-${i}`} className="border-b border-[rgba(38,52,83,0.22)] transition-colors last:border-b-0 hover:bg-[rgba(14,22,42,0.55)]">
                      <td className="px-4 py-2.5 text-xs text-[#f9faff]">
                        {formatDate(day.workDate)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#c3c8d9]">
                        {formatAttendanceTime(day.clockIn ?? day.firstIn, companyTimezone)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#c3c8d9]">
                        {formatAttendanceTime(day.clockOut ?? day.lastOut, companyTimezone)}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge className={`h-5 rounded-md border px-2 text-[10px] font-medium capitalize ${getStatusColor(day.status)}`}>
                          {formatStatus(day.status)}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs font-medium text-[#f9faff]">
                        {day.workHours ? `${day.workHours.toFixed(1)}h` : '-'}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs font-medium text-[#b24cff]">
                        {day.overtimeHours ? `${day.overtimeHours.toFixed(1)}h` : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <div className="flex flex-col gap-2 border-t border-[rgba(38,52,83,0.45)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-[#8a90a3]">
                  Showing {firstVisibleRecord}-{lastVisibleRecord} of {attendance.length} records
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                    disabled={safeCurrentPage === 1}
                    className="h-7 rounded-[10px] border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] px-3 text-xs text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.85)] hover:text-[#f9faff] disabled:opacity-45"
                  >
                    Previous
                  </Button>
                  <span className="min-w-[74px] text-center text-xs text-[#c3c8d9]">
                    Page {safeCurrentPage} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                    disabled={safeCurrentPage === totalPages}
                    className="h-7 rounded-[10px] border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] px-3 text-xs text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.85)] hover:text-[#f9faff] disabled:opacity-45"
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Clock className="mb-3 h-8 w-8 text-[#8a90a3]" />
              <p className="text-sm text-[#c3c8d9]">No attendance records for this month</p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
