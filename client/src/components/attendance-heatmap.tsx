import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { format } from "date-fns";
import { apiRequest } from "@/lib/queryClient";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { useIsBelowLg } from "@/hooks/use-mobile";
import { formatInCompanyTimezone, toCompanyTimezone } from "@/lib/timezone";
import { formatNaiveDateTimeTime } from "@/lib/shift-times";
import type { EntityId } from "@/types";

function formatHeatmapDate(dateKey: string): string {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return dateKey;
  const [, year, month, day] = match;
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${monthNames[Number(month) - 1]} ${day}, ${year}`;
}

function formatHeatmapTime(value: string, timezone: string): string {
  const naive = formatNaiveDateTimeTime(value);
  if (naive) return naive;
  try {
    return formatInCompanyTimezone(value, "h:mm aa", timezone);
  } catch {
    return value;
  }
}

export interface HeatmapDataPoint {
  employeeId: EntityId;
  date: string;
  score: number;
  late: boolean;
  earlyLeave: boolean;
  overtime: boolean;
  workedHours: number;
  clockIn?: string;
  clockOut?: string;
}

export interface AttendanceHeatmapProps {
  variant?: "dashboard" | "employee";
  employeeId?: EntityId;
  cellSize?: number;
  gap?: number;
  rows?: number;
  columns?: number;
  height?: number;
  width?: number;
  days?: number;
  range?: "days" | "month";
  className?: string;
}

const getScoreColor = (score: number, workedHours: number = 0): string => {
  if (score === 0 || isNaN(score)) {
    return "bg-[rgba(142,197,255,0.4)]";
  }
  // If employee completed 8.5+ hours (full shift), use darker color
  // Using 8.5 to account for rounding and near-full shifts
  if (workedHours >= 8.5) {
    return "bg-[#1a5fff]"; // Darker blue for full 9-hour shifts
  }
  if (score >= 90) {
    return "bg-[#2b7fff]";
  }
  if (score >= 75) {
    return "bg-[#51a2ff]";
  }
  if (score >= 60) {
    return "bg-[rgba(142,197,255,0.8)]";
  }
  if (score >= 40) {
    return "bg-[rgba(43,127,255,0.6)]";
  }
  return "bg-[rgba(142,197,255,0.4)]";
};

const getScoreShadow = (score: number): string => {
  if (score >= 90) {
    return "shadow-[0px_4px_6px_-1px_rgba(43,127,255,0.5),0px_2px_4px_-2px_rgba(43,127,255,0.5)]";
  }
  if (score >= 75) {
    return "shadow-[0px_1px_3px_0px_rgba(81,162,255,0.5),0px_1px_2px_-1px_rgba(81,162,255,0.5)]";
  }
  return "";
};

export function AttendanceHeatmap({
  variant = "dashboard",
  employeeId,
  cellSize = 46,
  gap = 8,
  rows,
  columns,
  height,
  width,
  days = 30,
  range = "days",
  className = "",
}: AttendanceHeatmapProps) {
  const [, setLocation] = useLocation();
  const [hoveredCell, setHoveredCell] = useState<{ date: string; employeeId?: EntityId } | null>(null);
  const companyTimezone = useCompanyTimezone();
  const isNarrowViewport = useIsBelowLg();
  const responsiveCellSize = isNarrowViewport ? Math.min(cellSize, 32) : cellSize;
  const responsiveGap = isNarrowViewport ? Math.min(gap, 6) : gap;

  const dateRange = useMemo(() => {
    const today = toCompanyTimezone(new Date(), companyTimezone);

    if (range === "month") {
      const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
      const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return {
        startDate: formatInCompanyTimezone(monthStart, "yyyy-MM-dd", companyTimezone),
        endDate: formatInCompanyTimezone(monthEnd, "yyyy-MM-dd", companyTimezone),
      };
    }

    const startDate = new Date(today);
    startDate.setDate(startDate.getDate() - (days || 30));
    return {
      startDate: formatInCompanyTimezone(startDate, "yyyy-MM-dd", companyTimezone),
      endDate: formatInCompanyTimezone(today, "yyyy-MM-dd", companyTimezone),
    };
  }, [companyTimezone, days, range]);

  const calendarDates = useMemo(() => {
    const dates: Date[] = [];
    const today = toCompanyTimezone(new Date(), companyTimezone);

    if (range === "month") {
      const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
      const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      const daysInMonth = monthEnd.getDate();

      for (let day = 1; day <= daysInMonth; day += 1) {
        dates.push(new Date(today.getFullYear(), today.getMonth(), day));
      }
      return dates;
    }

    const timelineRows = rows ?? 5;
    const timelineColumns = columns ?? 6;
    const totalDays = timelineRows * timelineColumns;

    for (let i = totalDays - 1; i >= 0; i -= 1) {
      const targetDate = new Date(today);
      targetDate.setDate(targetDate.getDate() - i);
      dates.push(targetDate);
    }

    return dates;
  }, [companyTimezone, range, rows, columns]);

  const layoutColumns = useMemo(() => {
    if (variant === "dashboard") return columns ?? 8;
    return range === "month" ? (columns ?? 7) : (columns ?? 6);
  }, [columns, range, variant]);

  const layoutRows = useMemo(() => {
    if (variant === "dashboard") return rows ?? 5;
    if (range === "month") {
      const minRows = Math.ceil(calendarDates.length / layoutColumns);
      return rows ? Math.max(rows, minRows) : minRows;
    }
    return rows ?? 5;
  }, [calendarDates.length, layoutColumns, range, rows, variant]);

  const { data: heatmapData, isLoading } = useQuery<HeatmapDataPoint[]>({
    queryKey: ["/api/attendance/heatmap", variant, employeeId, range, days, dateRange.startDate, dateRange.endDate],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (employeeId) params.append("employeeId", employeeId.toString());
      if (range === "days" && days) params.append("days", days.toString());
      // STEP 3: Add explicit date range parameters
      params.append("startDate", dateRange.startDate);
      params.append("endDate", dateRange.endDate);
      if (variant === "dashboard") params.append("variant", "dashboard");

      const res = await apiRequest("GET", `/api/attendance/heatmap?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch heatmap data");
      const data = await res.json();
      
      // STEP 3: Normalize heatmap data - always return an array
      if (Array.isArray(data)) {
        return data;
      }
      if (data && typeof data === 'object' && 'records' in data && Array.isArray(data.records)) {
        return data.records;
      }
      return [];
    },
    // STEP 5: Only enable query if employeeId is defined (for employee variant)
    enabled: variant !== "employee" || employeeId !== undefined,
  });

  const handleCellClick = (dataPoint: HeatmapDataPoint) => {
    const dateStr = dataPoint.date.slice(0, 10);
    if (employeeId) {
      setLocation(`/attendance?employeeId=${employeeId}&date=${dateStr}`);
    } else {
      setLocation(`/attendance?employeeId=${dataPoint.employeeId}&date=${dateStr}`);
    }
  };

  const renderGrid = () => {
    // STEP 7: Show empty state ONLY IF data is loaded and empty (not while loading)
    if (isLoading) {
      return null; // Loading state handled in main render
    }
    
    // STEP 5: For employee variant, don't render if employeeId is undefined
    if (variant === "employee" && !employeeId) {
      return (
        <div className="flex items-center justify-center h-full text-[#8a90a3] text-sm" style={{ fontFamily: "'Aeonik'" }}>
          Select an employee to view heatmap
        </div>
      );
    }
    
    // STEP 3: Normalize heatmap data - always use an array
    const safeHeatmapData = Array.isArray(heatmapData) ? heatmapData : [];
    
    // Employee timeline always renders (even with empty data — shows dim cells from calendarDates)
    if (variant === "employee" && employeeId) {
      return renderEmployeeTimeline(safeHeatmapData);
    }

    // Dashboard grid: show empty state when no data
    if (safeHeatmapData.length === 0) {
      return (
        <div className="flex items-center justify-center h-full text-[#8a90a3] text-sm" style={{ fontFamily: "'Aeonik'" }}>
          No activity
        </div>
      );
    }

    return renderDashboardGrid(safeHeatmapData);
  };

  const renderEmployeeTimeline = (data: HeatmapDataPoint[]) => {
    const safeData = Array.isArray(data) ? data : [];

    const timelineColumns = layoutColumns;
    const timelineRows = layoutRows;

    // Create a map of date strings to data points
    const dataMap = new Map<string, HeatmapDataPoint>();
    safeData.forEach((point) => {
      dataMap.set(point.date, point);
    });

    const daysArray: { date: string; dataPoint?: HeatmapDataPoint }[] = calendarDates.map((date) => {
      const dateStr = formatInCompanyTimezone(date, "yyyy-MM-dd", companyTimezone);
      return {
        date: dateStr,
        dataPoint: dataMap.get(dateStr),
      };
    });

    const totalWidth = timelineColumns * responsiveCellSize + (timelineColumns - 1) * responsiveGap;
    
    return (
      <div
        className="grid"
        style={{
          gridTemplateColumns: `repeat(${timelineColumns}, ${responsiveCellSize}px)`,
          gridTemplateRows: `repeat(${timelineRows}, ${responsiveCellSize}px)`,
          gap: `${responsiveGap}px`,
          width: `${totalWidth}px`,
        }}
      >
        {daysArray.map((day, index) => {
          const dataPoint = day.dataPoint;
          const isEmpty = !dataPoint;
          // Get workedHours, defaulting to 0 if not available
          const workedHours = dataPoint?.workedHours ?? 0;

          return (
            <TooltipProvider key={`${day.date}-${index}`} delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div
                    className={`rounded-lg transition-all duration-200 ${
                      isEmpty ? "opacity-50" : "cursor-pointer"
                    } ${
                      isEmpty
                        ? "bg-[rgba(142,197,255,0.2)]"
                        : `${getScoreColor(dataPoint!.score, workedHours)} ${getScoreShadow(dataPoint!.score)}`
                    }`}
                    style={{
                      width: `${responsiveCellSize}px`,
                      height: `${responsiveCellSize}px`,
                    }}
                    onClick={() => !isEmpty && dataPoint && handleCellClick(dataPoint)}
                    onMouseEnter={() => !isEmpty && dataPoint && setHoveredCell({ date: dataPoint.date, employeeId: dataPoint.employeeId })}
                    onMouseLeave={() => setHoveredCell(null)}
                  />
                </TooltipTrigger>
                {!isEmpty && dataPoint && (
                  <TooltipContent
                    className="bg-[rgba(14,22,42,0.95)] border border-[rgba(255,255,255,0.1)] text-[#F9FAFF] p-3 rounded-lg shadow-lg"
                    side="top"
                  >
                    <div className="space-y-1.5 text-xs" style={{ fontFamily: "'Aeonik'" }}>
                      <div className="font-semibold text-sm">
                        {formatHeatmapDate(dataPoint.date)}
                      </div>
                      {dataPoint.clockIn && (
                        <div>Clock In: {formatHeatmapTime(dataPoint.clockIn, companyTimezone)}</div>
                      )}
                      {dataPoint.clockOut && (
                        <div>Clock Out: {formatHeatmapTime(dataPoint.clockOut, companyTimezone)}</div>
                      )}
                      <div>Hours: {dataPoint.workedHours.toFixed(1)}h</div>
                      <div className="flex gap-2 flex-wrap">
                        {dataPoint.late && (
                          <span className="text-[#ff7bd4]">Late</span>
                        )}
                        {dataPoint.earlyLeave && (
                          <span className="text-[#ff7bd4]">Early</span>
                        )}
                        {dataPoint.overtime && (
                          <span className="text-[#76b4ff]">Overtime</span>
                        )}
                      </div>
                      <div className="pt-1 border-t border-[rgba(255,255,255,0.1)]">
                        Score: {dataPoint.score}/100
                      </div>
                    </div>
                  </TooltipContent>
                )}
              </Tooltip>
            </TooltipProvider>
          );
        })}
      </div>
    );
  };

  const renderDashboardGrid = (data: HeatmapDataPoint[]) => {
    if (!data || data.length === 0) return null;

    const gridRows = layoutRows;
    const gridColumns = layoutColumns;
    const totalCells = gridRows * gridColumns;

    const dataMap = new Map<string, HeatmapDataPoint>();
    data.forEach((point) => {
      const key = `${point.employeeId}-${point.date}`;
      dataMap.set(key, point);
    });

    const sortedEmployees = Array.from(
      new Set(data.map((d) => d.employeeId))
    ).slice(0, gridRows);

    return (
      <div
        className="grid w-full h-full"
        style={{
          gridTemplateColumns: `repeat(${gridColumns}, ${responsiveCellSize}px)`,
          gridTemplateRows: `repeat(${gridRows}, ${responsiveCellSize}px)`,
          gap: `${responsiveGap}px`,
        }}
      >
        {Array.from({ length: gridRows }).map((_, rowIndex) =>
          Array.from({ length: gridColumns }).map((_, colIndex) => {
            const cellIndex = rowIndex * gridColumns + colIndex;
            const employeeId = sortedEmployees[rowIndex];
            const daysAgo = gridColumns - 1 - colIndex;
            const targetDate = toCompanyTimezone(new Date(), companyTimezone);
            targetDate.setDate(targetDate.getDate() - daysAgo);
            const dateStr = formatInCompanyTimezone(targetDate, "yyyy-MM-dd", companyTimezone);

            const dataPoint = employeeId
              ? dataMap.get(`${employeeId}-${dateStr}`)
              : undefined;
            const isEmpty = !dataPoint;

            return (
              <TooltipProvider key={cellIndex} delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div
                      className={`rounded-lg transition-all duration-200 cursor-pointer ${
                        isEmpty
                          ? "bg-[rgba(142,197,255,0.2)] opacity-50"
                          : `${getScoreColor(dataPoint.score, dataPoint.workedHours)} ${getScoreShadow(dataPoint.score)}`
                      }`}
                      style={{
                        width: `${cellSize}px`,
                        height: `${cellSize}px`,
                      }}
                      onClick={() => !isEmpty && handleCellClick(dataPoint)}
                      onMouseEnter={() => !isEmpty && setHoveredCell({ date: dataPoint.date, employeeId: dataPoint.employeeId })}
                      onMouseLeave={() => setHoveredCell(null)}
                    />
                  </TooltipTrigger>
                  {!isEmpty && (
                    <TooltipContent
                      className="bg-[rgba(14,22,42,0.95)] border border-[rgba(255,255,255,0.1)] text-[#F9FAFF] p-3 rounded-lg shadow-lg"
                      side="top"
                    >
                      <div className="space-y-1.5 text-xs" style={{ fontFamily: "'Aeonik'" }}>
                        <div className="font-semibold text-sm">
                          {formatHeatmapDate(dataPoint.date)}
                        </div>
                        {dataPoint.clockIn && (
                          <div>Clock In: {formatHeatmapTime(dataPoint.clockIn, companyTimezone)}</div>
                        )}
                        {dataPoint.clockOut && (
                          <div>Clock Out: {formatHeatmapTime(dataPoint.clockOut, companyTimezone)}</div>
                        )}
                        <div>Hours: {dataPoint.workedHours.toFixed(1)}h</div>
                        <div className="flex gap-2 flex-wrap">
                          {dataPoint.late && (
                            <span className="text-[#ff7bd4]">Late</span>
                          )}
                          {dataPoint.earlyLeave && (
                            <span className="text-[#ff7bd4]">Early</span>
                          )}
                          {dataPoint.overtime && (
                            <span className="text-[#76b4ff]">Overtime</span>
                          )}
                        </div>
                        <div className="pt-1 border-t border-[rgba(255,255,255,0.1)]">
                          Score: {dataPoint.score}/100
                        </div>
                      </div>
                    </TooltipContent>
                  )}
                </Tooltip>
              </TooltipProvider>
            );
          })
        )}
      </div>
    );
  };

  return (
    <div
      className={`attendance-heatmap-shell bg-[rgba(255,255,255,0.06)] border border-[rgba(255,255,255,0.1)] flex flex-col gap-4 sm:gap-5 ${className}`}
      style={{
        height: height ? `${height}px` : "auto",
        width: width ? `${width}px` : "100%",
        boxShadow: "0px 20px 25px -5px rgba(0,0,0,0.1), 0px 8px 10px -6px rgba(0,0,0,0.1)",
        borderRadius: variant === "employee" ? "0 0 28px 28px" : "28px",
      }}
    >
      <div
        className="attendance-heatmap-scroll flex-1 relative items-center justify-center"
        style={{
          minHeight: variant === "employee" ? "auto" : `${layoutRows * (responsiveCellSize + responsiveGap) - responsiveGap}px`,
        }}
      >
        {isLoading ? (
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${layoutColumns}, ${responsiveCellSize}px)` }}>
            {Array.from({ length: layoutRows * layoutColumns }).map((_, i) => (
              <Skeleton key={i} className="rounded-lg" style={{ width: `${responsiveCellSize}px`, height: `${responsiveCellSize}px` }} />
            ))}
          </div>
        ) : (
          renderGrid()
        )}
      </div>
    </div>
  );
}

