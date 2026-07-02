import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import type { MyAttendanceRow } from "@/components/attendance/MyAttendanceTable";
import {
  barFills,
  barMaxSize,
  barRadius,
  buildFullMonthAttendanceChartData,
  buildWeekWorkingDayChartData,
  chartAxisProps,
  chartGlowClass,
  chartGridProps,
  chartHeight,
  chartMargin,
  chartMarginDense,
  chartPanelClass,
  chartSubtitleClass,
  chartTitleClass,
  chartTooltipProps,
  chartYAxisTickFormatter,
  countsAsPresent,
  filterWorkingDayRecords,
  formatFullDateLabel,
  fullMonthChartXAxisProps,
  isAbsent,
  workingDayChartXAxisProps,
} from "@/lib/attendance-chart-theme";

type ChartPeriod = "week" | "month";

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

function MetricCard({
  label,
  value,
  subtitle,
  isLoading,
}: {
  label: string;
  value: string | number;
  subtitle: string;
  isLoading?: boolean;
}) {
  return (
    <div className="relative rounded-[16px] border border-white/[0.05] bg-[rgba(10,16,34,0.42)] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.12)]">
      <h4
        className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]/80"
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        {label}
      </h4>
      {isLoading ? (
        <Skeleton className="mb-2 h-8 w-16" />
      ) : (
        <div
          className="text-[26px] font-semibold leading-none text-[#f9faff]"
          style={{ fontFamily: "'Aeonik', sans-serif" }}
        >
          {value}
        </div>
      )}
      <p className="mt-2 text-[11px] text-[#8a90a3]/70" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        {subtitle}
      </p>
    </div>
  );
}

interface MyAttendanceAnalyticsProps {
  records: MyAttendanceRow[];
  month: number;
  year: number;
  monthLabel: string;
  isLoading?: boolean;
}

export function MyAttendanceAnalytics({
  records,
  month,
  year,
  monthLabel,
  isLoading,
}: MyAttendanceAnalyticsProps) {
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>("week");

  const analytics = useMemo(() => {
    const workingRecords = filterWorkingDayRecords(records);
    const presentDays = workingRecords.filter(countsAsPresent).length;
    const absentDays = workingRecords.filter(isAbsent).length;
    const totalWorkingDays = workingRecords.length;
    const attendancePercentage =
      totalWorkingDays > 0 ? Math.round((presentDays / totalWorkingDays) * 100) : 0;

    const weekChart = buildWeekWorkingDayChartData(records, year, month);
    const monthChart = buildFullMonthAttendanceChartData(records, year, month);
    const periodChart = chartPeriod === "week" ? weekChart : monthChart;

    const summaryComparison = [
      { name: "Present", value: presentDays },
      { name: "Absent", value: absentDays },
    ];

    return {
      totalWorkingDays,
      presentDays,
      absentDays,
      attendancePercentage,
      periodChart,
      summaryComparison,
    };
  }, [records, year, month, chartPeriod]);

  const periodSubtitle =
    chartPeriod === "week"
      ? `This week's working days — ${monthLabel}`
      : `Full month with weekends — ${monthLabel}`;

  return (
    <div className="flex flex-shrink-0 flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Total Working Days"
          value={analytics.totalWorkingDays}
          subtitle={`Working days in ${monthLabel}`}
          isLoading={isLoading}
        />
        <MetricCard
          label="Present Days"
          value={analytics.presentDays}
          subtitle="Days marked present"
          isLoading={isLoading}
        />
        <MetricCard
          label="Absent Days"
          value={analytics.absentDays}
          subtitle="Days marked absent"
          isLoading={isLoading}
        />
        <MetricCard
          label="Attendance Percentage"
          value={`${analytics.attendancePercentage}%`}
          subtitle={`${analytics.presentDays} / ${analytics.totalWorkingDays} days`}
          isLoading={isLoading}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className={`${chartPanelClass} p-6`}>
          <div className={chartGlowClass} />
          <div className="relative mb-5 flex flex-wrap items-start justify-between gap-4 px-1">
            <div>
              <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Attendance Trend
              </h3>
              <p className={chartSubtitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                {periodSubtitle}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setChartPeriod("week")}
                className={`h-8 border-[rgba(38,52,83,0.5)] px-3 text-xs ${
                  chartPeriod === "week"
                    ? "bg-[rgba(178,76,255,0.2)] text-[#f9faff]"
                    : "bg-[rgba(8,13,31,0.6)] text-[#c3c8d9]"
                }`}
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Week
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setChartPeriod("month")}
                className={`h-8 border-[rgba(38,52,83,0.5)] px-3 text-xs ${
                  chartPeriod === "month"
                    ? "bg-[rgba(178,76,255,0.2)] text-[#f9faff]"
                    : "bg-[rgba(8,13,31,0.6)] text-[#c3c8d9]"
                }`}
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Month
              </Button>
              </div>
              {chartPeriod === "month" ? (
                <div className="flex items-center gap-3 text-[10px] text-[#8a90a3]/80">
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
              ) : null}
            </div>
          </div>
          <div className="px-2 pb-2 sm:px-4">
            {isLoading ? (
              <Skeleton className="h-[280px] w-full rounded-xl" />
            ) : analytics.periodChart.length > 0 ? (
              <ResponsiveContainer width="100%" height={chartHeight}>
                <BarChart
                  data={analytics.periodChart}
                  margin={chartMarginDense}
                  barGap={chartPeriod === "week" ? 4 : 2}
                  barCategoryGap={chartPeriod === "week" ? "42%" : "16%"}
                >
                  <CartesianGrid {...chartGridProps} />
                  <XAxis
                    dataKey="name"
                    {...chartAxisProps}
                    {...(chartPeriod === "week"
                      ? workingDayChartXAxisProps(analytics.periodChart.length)
                      : fullMonthChartXAxisProps())}
                  />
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
                    maxBarSize={chartPeriod === "week" ? barMaxSize : 6}
                  />
                  <Bar
                    dataKey="absent"
                    fill={barFills.absent}
                    name="Absent"
                    radius={barRadius}
                    maxBarSize={chartPeriod === "week" ? barMaxSize : 6}
                  />
                  {chartPeriod === "month" ? (
                    <Bar
                      dataKey="off"
                      fill={barFills.off}
                      name="Off Day"
                      radius={barRadius}
                      maxBarSize={6}
                    />
                  ) : null}
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <ChartEmptyState message="No attendance data available for this period" />
            )}
          </div>
        </div>

        <div className={`${chartPanelClass} p-6`}>
          <div className={chartGlowClass} />
          <div className="relative mb-5 flex items-start justify-between gap-4 px-1">
            <div>
              <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Present vs Absent
              </h3>
              <p className={chartSubtitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Attendance breakdown for {monthLabel}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-[#8a90a3]/80">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-[#5cff71]" />
                Present
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-[#ff5a8c]" />
                Absent
              </span>
            </div>
          </div>
          <div className="px-2 pb-2 sm:px-4">
            {isLoading ? (
              <Skeleton className="h-[280px] w-full rounded-xl" />
            ) : analytics.summaryComparison.some((item) => item.value > 0) ? (
              <ResponsiveContainer width="100%" height={chartHeight}>
                <BarChart data={analytics.summaryComparison} margin={chartMargin} barCategoryGap="56%">
                  <CartesianGrid {...chartGridProps} />
                  <XAxis dataKey="name" {...chartAxisProps} />
                  <YAxis {...chartAxisProps} tickFormatter={chartYAxisTickFormatter} width={28} />
                  <Tooltip {...chartTooltipProps} />
                  <Bar dataKey="value" radius={barRadius} maxBarSize={barMaxSize} name="Days">
                    {analytics.summaryComparison.map((item) => (
                      <Cell
                        key={item.name}
                        fill={item.name === "Present" ? barFills.present : barFills.absent}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <ChartEmptyState message="No attendance summary available for this period" />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
