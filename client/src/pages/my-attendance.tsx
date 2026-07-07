/**
 * Attendance Page (employee self-service)
 *
 * Employee self-service attendance log matching HR Attendance Records theme.
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { EssPageShell } from "@/components/ess/ess-page-shell";
import { MyAttendanceAnalytics } from "@/components/attendance/MyAttendanceAnalytics";
import { MyAttendanceTable, type MyAttendanceRow } from "@/components/attendance/MyAttendanceTable";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export default function MyAttendance() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const yearOptions = Array.from({ length: 7 }, (_, index) => now.getFullYear() - 3 + index);

  const { data: attendance = [], isLoading } = useQuery<MyAttendanceRow[]>({
    queryKey: ["/api/my/attendance", { month, year }],
    queryFn: async () => {
      const res = await fetch(`/api/my/attendance?month=${month}&year=${year}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch attendance");
      return res.json();
    },
  });

  const goToPreviousMonth = () => {
    if (month === 1) {
      setMonth(12);
      setYear(year - 1);
    } else {
      setMonth(month - 1);
    }
  };

  const goToNextMonth = () => {
    if (month === 12) {
      setMonth(1);
      setYear(year + 1);
    } else {
      setMonth(month + 1);
    }
  };

  return (
    <EssPageShell variant="flush" className="flex h-full min-h-0 w-full flex-col">
      <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden rounded-[20px] border border-[rgba(38,52,83,0.6)] bg-[rgba(8,13,31,0.7)] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
        <div className="pointer-events-none absolute left-0 top-[116px] h-[256px] w-[256px] rounded-full bg-[rgba(178,76,255,0.1)] blur-[100px]" />

        <div className="relative flex h-full min-h-0 w-full flex-col gap-3 sm:gap-4 overflow-y-auto px-3 sm:px-5 pb-4 pt-4 sm:pt-[18px]">
          <div className="flex flex-shrink-0 flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] leading-6 text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Attendance Log
              </h2>
              <p className="mt-0.5 text-[12px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Your attendance insights and daily records
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <Select value={String(month)} onValueChange={(value) => setMonth(Number(value))}>
                <SelectTrigger
                  className="h-10 w-full min-w-[8.5rem] sm:w-[9.25rem] rounded-[14px] border-[rgba(38,52,83,0.6)] bg-[rgba(14,22,42,0.8)] text-[#f9faff]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.95)] text-[#f9faff]">
                  {MONTHS.map((monthName, index) => (
                    <SelectItem key={monthName} value={String(index + 1)} className="text-[#f9faff]">
                      {monthName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={String(year)} onValueChange={(value) => setYear(Number(value))}>
                <SelectTrigger
                  className="h-10 w-full min-w-[5.5rem] sm:w-[6.25rem] rounded-[14px] border-[rgba(38,52,83,0.6)] bg-[rgba(14,22,42,0.8)] text-[#f9faff]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.95)] text-[#f9faff]">
                  {yearOptions.map((option) => (
                    <SelectItem key={option} value={String(option)} className="text-[#f9faff]">
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                variant="outline"
                size="icon"
                onClick={goToPreviousMonth}
                className="h-10 w-10 rounded-[14px] border-[rgba(38,52,83,0.6)] bg-[rgba(14,22,42,0.8)] text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.95)] hover:text-[#f9faff]"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={goToNextMonth}
                className="h-10 w-10 rounded-[14px] border-[rgba(38,52,83,0.6)] bg-[rgba(14,22,42,0.8)] text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.95)] hover:text-[#f9faff]"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <MyAttendanceAnalytics
            records={attendance}
            month={month}
            year={year}
            monthLabel={`${MONTHS[month - 1]} ${year}`}
            isLoading={isLoading}
          />

          <div className="min-h-[16rem] sm:min-h-[280px] flex-shrink-0 overflow-hidden rounded-[14px] border border-[rgba(38,52,83,0.45)]">
            <MyAttendanceTable records={attendance} isLoading={isLoading} />
          </div>

          <p className="flex-shrink-0 text-xs text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            {attendance.length} record{attendance.length === 1 ? "" : "s"} for {MONTHS[month - 1]} {year}
          </p>
        </div>
      </div>
    </EssPageShell>
  );
}
