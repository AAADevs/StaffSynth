import { useMemo } from "react";
import { Activity } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AttendanceChartDay,
  barFills,
  barRadius,
  buildFullMonthAttendanceChartData,
  chartAxisProps,
  chartGlowClass,
  chartGridProps,
  chartHeight,
  chartMarginDense,
  chartPanelClass,
  chartSubtitleClass,
  chartTitleClass,
  chartTooltipProps,
  formatFullDateLabel,
  fullMonthChartXAxisProps,
} from "@/lib/attendance-chart-theme";

function ChartEmptyState({ message }: { message: string }) {
  return (
    <div className="flex h-[280px] flex-col items-center justify-center gap-2 px-6 text-center">
      <div className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.06] bg-white/[0.03]">
        <Activity className="h-4 w-4 text-[#8a90a3]/70" />
      </div>
      <p
        className="max-w-[220px] text-[12px] leading-5 text-[#8a90a3]/80"
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        {message}
      </p>
    </div>
  );
}

interface EmployeeAttendanceBarChartProps {
  records: AttendanceChartDay[];
  year: number;
  month: number;
  periodLabel: string;
  isLoading?: boolean;
}

export function EmployeeAttendanceBarChart({
  records,
  year,
  month,
  periodLabel,
  isLoading,
}: EmployeeAttendanceBarChartProps) {
  const dailyChartData = useMemo(
    () => buildFullMonthAttendanceChartData(records, year, month),
    [records, year, month],
  );

  return (
    <div className={`${chartPanelClass} p-6`}>
      <div className={chartGlowClass} />
      <div className="relative mb-5 flex flex-wrap items-start justify-between gap-4 px-1">
        <div>
          <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Daily Attendance Overview
          </h3>
          <p className={chartSubtitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
            {periodLabel} — full month with weekends
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#8a90a3]/80">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#5cff71]" />
            Present
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#ff5a8c]" />
            Absent
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#2f8cff]" />
            Off Day
          </span>
        </div>
      </div>
      <div className="px-2 pb-2 sm:px-4">
        {isLoading ? (
          <Skeleton className="h-[280px] w-full rounded-xl" />
        ) : dailyChartData.length > 0 ? (
          <ResponsiveContainer width="100%" height={chartHeight}>
            <BarChart data={dailyChartData} margin={chartMarginDense} barGap={2} barCategoryGap="16%">
              <CartesianGrid {...chartGridProps} />
              <XAxis dataKey="name" {...chartAxisProps} {...fullMonthChartXAxisProps()} />
              <YAxis
                {...chartAxisProps}
                width={28}
                domain={[0, 1]}
                allowDecimals={false}
                ticks={[0, 1]}
              />
              <Tooltip
                {...chartTooltipProps}
                labelFormatter={(_, items) => {
                  const workDate = items?.[0]?.payload?.workDate as string | undefined;
                  return workDate ? formatFullDateLabel(workDate) : "";
                }}
              />
              <Bar
                dataKey="present"
                fill={barFills.present}
                name="Present"
                radius={barRadius}
                maxBarSize={6}
              />
              <Bar
                dataKey="absent"
                fill={barFills.absent}
                name="Absent"
                radius={barRadius}
                maxBarSize={6}
              />
              <Bar
                dataKey="off"
                fill={barFills.off}
                name="Off Day"
                radius={barRadius}
                maxBarSize={6}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <ChartEmptyState message="No attendance data available for this period" />
        )}
      </div>
    </div>
  );
}
