import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { 
  FileText, 
  Download, 
  Calendar, 
  TrendingUp, 
  Users, 
  Clock, 
  Target,
  CheckCircle,
  AlertCircle,
  BarChart3,
  Activity
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  LineChart, 
  Line,
  PieChart,
  Pie,
  Cell,
  Legend
} from "recharts";
import { apiRequest } from "@/lib/queryClient";
import type { Employee } from "@shared/schema";

// Dashboard icon assets
const imgIcon12 = "https://www.figma.com/api/mcp/asset/2dfe5404-014f-437d-971c-fe28f5321a80";
const imgIcon13 = "https://www.figma.com/api/mcp/asset/5d114014-39be-4fd0-afdc-b8c6178a0621";
const imgIcon14 = "https://www.figma.com/api/mcp/asset/753e7c3a-9197-422a-9ded-05bed1fde08d";
const imgIcon15 = "https://www.figma.com/api/mcp/asset/5c34fc2c-fee7-4521-958a-fcf2bf6a305c";

const COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6'];

export default function Reports() {
  const [reportPeriod, setReportPeriod] = useState("month");
  const [selectedEmployee, setSelectedEmployee] = useState<string>("all");
  const [customDateRange, setCustomDateRange] = useState<{
    from: Date | undefined;
    to: Date | undefined;
  }>({
    from: undefined,
    to: undefined,
  });
  const [tempDateRange, setTempDateRange] = useState<{
    from: Date | undefined;
    to: Date | undefined;
  }>({
    from: undefined,
    to: undefined,
  });
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  // Fetch employees for selector
  const { data: employees = [], isLoading: employeesLoading } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  // Fetch overall stats (same as dashboard)
  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ["/api/stats"],
    refetchInterval: 30000,
  });

  // Fetch report data - overall or employee-specific
  const { data: reportData, isLoading: reportLoading } = useQuery({
    queryKey: ["/api/reports", reportPeriod, selectedEmployee, customDateRange.from, customDateRange.to],
    queryFn: async () => {
      let url = selectedEmployee === "all" 
        ? `/api/reports?period=${reportPeriod}`
        : `/api/reports/employee/${selectedEmployee}?period=${reportPeriod}`;
      
      // Add custom date range if period is "custom"
      if (reportPeriod === "custom" && customDateRange.from && customDateRange.to) {
        const params = new URLSearchParams();
        params.append("period", "custom");
        params.append("startDate", customDateRange.from.toISOString());
        params.append("endDate", customDateRange.to.toISOString());
        url = selectedEmployee === "all"
          ? `/api/reports?${params.toString()}`
          : `/api/reports/employee/${selectedEmployee}?${params.toString()}`;
      }
      
      const res = await apiRequest("GET", url);
      return await res.json();
    },
    refetchInterval: 30000,
    enabled: reportPeriod !== "custom" || (customDateRange.from !== undefined && customDateRange.to !== undefined),
  });

  const isEmployeeView = selectedEmployee !== "all";
  const employeeData = isEmployeeView ? reportData : null;
  const overallData = !isEmployeeView ? reportData : null;

  return (
    <div className="relative w-full -mx-[44px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Main Container */}
      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px] py-[25px]">
        {/* Background blur effects */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[-179px] rounded-full w-[461px] h-[461px] top-[116px]" />
        
        {/* Header Section */}
        <div className="relative mb-6">
          <h2 className="text-[16px] leading-[24px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Reports & Analytics
          </h2>
        </div>

      <div className="space-y-6 relative">
      <div className="flex items-center justify-end">
        <div className="flex items-center gap-3">
          {reportPeriod === "custom" ? (
            <Popover 
              open={isCalendarOpen} 
              onOpenChange={(open) => {
                setIsCalendarOpen(open);
                if (open) {
                  // Initialize temp range with current applied range when opening
                  setTempDateRange({
                    from: customDateRange.from,
                    to: customDateRange.to,
                  });
                } else {
                  // Reset temp range when closing without applying
                  setTempDateRange({
                    from: customDateRange.from,
                    to: customDateRange.to,
                  });
                }
              }}
            >
              <PopoverTrigger asChild>
                <Button variant="outline" className="w-64 justify-start text-left font-normal bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  <Calendar className="mr-2 h-4 w-4" />
                  {customDateRange.from && customDateRange.to ? (
                    <>
                      {format(customDateRange.from, "MMM dd, yyyy")} - {format(customDateRange.to, "MMM dd, yyyy")}
                    </>
                  ) : (
                    <span>Select date range</span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]" align="start">
                <div>
                  <CalendarComponent
                    initialFocus
                    mode="range"
                    defaultMonth={tempDateRange.from || customDateRange.from || new Date()}
                    selected={{
                      from: tempDateRange.from,
                      to: tempDateRange.to,
                    }}
                    onSelect={(range) => {
                      setTempDateRange({
                        from: range?.from,
                        to: range?.to,
                      });
                    }}
                    numberOfMonths={2}
                  />
                  <div className="flex items-center justify-end gap-2 p-3 border-t border-[rgba(38,52,83,0.5)]">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setTempDateRange({ from: undefined, to: undefined });
                        setIsCalendarOpen(false);
                      }}
                      className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Cancel
                    </Button>
                    <PurpleLiquidButton
                      size="sm"
                      onClick={() => {
                        if (tempDateRange.from && tempDateRange.to) {
                          setCustomDateRange({
                            from: tempDateRange.from,
                            to: tempDateRange.to,
                          });
                          setIsCalendarOpen(false);
                        }
                      }}
                      disabled={!tempDateRange.from || !tempDateRange.to}
                    >
                      Apply
                    </PurpleLiquidButton>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          ) : (
            <Select value={reportPeriod} onValueChange={(value) => {
              setReportPeriod(value);
              if (value !== "custom") {
                setCustomDateRange({ from: undefined, to: undefined });
                setTempDateRange({ from: undefined, to: undefined });
              }
            }}>
            <SelectTrigger className="w-40 bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" data-testid="select-report-period" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              <Calendar className="w-4 h-4 mr-2" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
              <SelectItem value="week" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>This Week</SelectItem>
              <SelectItem value="month" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>This Month</SelectItem>
              <SelectItem value="quarter" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>This Quarter</SelectItem>
              <SelectItem value="year" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>This Year</SelectItem>
                <SelectItem value="custom" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Custom Range</SelectItem>
            </SelectContent>
          </Select>
          )}
          {reportPeriod === "custom" && customDateRange.from && customDateRange.to && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setReportPeriod("month");
                setCustomDateRange({ from: undefined, to: undefined });
                setTempDateRange({ from: undefined, to: undefined });
              }}
              className="text-[#c3c8d9] hover:text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Clear
            </Button>
          )}
          <PurpleLiquidButton data-testid="button-download-report">
            <Download className="w-4 h-4 mr-2" />
            Export
          </PurpleLiquidButton>
        </div>
      </div>

      {/* Employee Selector */}
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="relative">
          <h3 className="text-[14px] leading-[20px] text-[#f9faff] mb-2" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            View Analytics
          </h3>
          <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Select to view overall staff statistics or individual employee performance
          </p>
          <Select value={selectedEmployee} onValueChange={setSelectedEmployee}>
            <SelectTrigger className="w-full max-w-md bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              <Users className="w-4 h-4 mr-2" />
              <SelectValue placeholder="Select employee or view all staff" />
            </SelectTrigger>
            <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
              <SelectItem value="all" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4" />
                  <span>All Staff - Overall Statistics</span>
                </div>
              </SelectItem>
              {employeesLoading ? (
                <SelectItem value="loading" disabled className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loading employees...</SelectItem>
              ) : (
                employees.map((employee) => (
                  <SelectItem key={employee.id} value={employee.id.toString()} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {employee.firstName} {employee.lastName} {employee.position ? `- ${employee.position}` : ''}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>
      </div>

      {isEmployeeView ? (
        // Employee-Specific Analytics
        employeeData ? (
          <div className="space-y-6">
            {/* Employee Header */}
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-2xl text-[#f9faff] mb-1" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 600 }}>
                    {employeeData.employee?.firstName} {employeeData.employee?.lastName}
                  </h3>
                  <p className="text-[14px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {employeeData.employee?.position || "Employee"} • Performance Analytics
                  </p>
                </div>
                <div className="relative h-[40px] overflow-hidden rounded-full bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
                  <div 
                    className="absolute inset-0 rounded-full"
                    style={{
                      padding: '1px',
                      background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                      WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                      WebkitMaskComposite: 'xor',
                      mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                      maskComposite: 'exclude',
                      pointerEvents: 'none'
                    }}
                  />
                  <div className="relative bg-[rgba(178,76,255,0.2)] flex items-center justify-center px-4 h-full rounded-full whitespace-nowrap z-10">
                    <p className="text-lg text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Score: {employeeData.summary?.performanceScore || 0}/100
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Key Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 hover:opacity-90 transition-opacity">
                <div className="flex flex-row items-center justify-between mb-4">
                  <h4 className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Total Hours
                  </h4>
                  <Clock className="h-5 w-5 text-[#b24cff]" />
                </div>
                <div className="text-3xl font-semibold text-[#f9faff] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employeeData.summary?.totalHours || 0}
                </div>
                <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Expected: {employeeData.expectedHours || 0} hrs
                </p>
              </div>

              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 hover:opacity-90 transition-opacity">
                <div className="flex flex-row items-center justify-between mb-4">
                  <h4 className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Attendance Rate
                  </h4>
                  <CheckCircle className="h-5 w-5 text-green-600" />
                </div>
                <div className="text-3xl font-semibold text-[#f9faff] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employeeData.summary?.attendanceRate || 0}%
                </div>
                <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employeeData.summary?.totalDays || 0} days present
                </p>
              </div>

              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 hover:opacity-90 transition-opacity">
                <div className="flex flex-row items-center justify-between mb-4">
                  <h4 className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Avg Hours/Day
                  </h4>
                  <Target className="h-5 w-5 text-blue-600" />
                </div>
                <div className="text-3xl font-semibold text-[#f9faff] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employeeData.summary?.averageHoursPerDay?.toFixed(1) || 0}
                </div>
                <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Target: 8.0 hrs/day
                </p>
              </div>

              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 hover:opacity-90 transition-opacity">
                <div className="flex flex-row items-center justify-between mb-4">
                  <h4 className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Performance Score
                  </h4>
                  <Activity className="h-5 w-5 text-purple-600" />
                </div>
                <div className="text-3xl font-semibold text-[#f9faff] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employeeData.summary?.performanceScore || 0}
                </div>
                <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Hours: {employeeData.summary?.hoursScore || 0}% • Punctuality: {employeeData.summary?.punctualityScore || 0}%
                </p>
              </div>
            </div>

            {/* Attendance Breakdown */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                <h3 className="text-lg text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 600 }}>
                  Attendance Breakdown
                </h3>
                <div>
                  <ResponsiveContainer width="100%" height={250}>
                    <PieChart>
                      <Pie
                        data={[
                          { name: "On Time", value: employeeData.attendance?.onTimeArrivals || 0 },
                          { name: "Late", value: employeeData.attendance?.lateArrivals || 0 },
                          { name: "Early Departure", value: employeeData.attendance?.earlyDepartures || 0 },
                        ]}
                        cx="50%"
                        cy="50%"
                        labelLine={false}
                        label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                        outerRadius={80}
                        fill="#8884d8"
                        dataKey="value"
                      >
                        {[0, 1, 2].map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                <h3 className="text-lg text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 600 }}>
                  Daily Hours Trend
                </h3>
                <div>
                  {reportLoading ? (
                    <Skeleton className="h-[250px] w-full" />
                  ) : employeeData.charts?.dailyHours?.length > 0 ? (
                    <ResponsiveContainer width="100%" height={250}>
                      <BarChart data={employeeData.charts.dailyHours}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis 
                          dataKey="name" 
                          stroke="hsl(var(--muted-foreground))" 
                          fontSize={10}
                          angle={-45}
                          textAnchor="end"
                          height={60}
                        />
                        <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "hsl(var(--popover))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: "6px",
                          }}
                        />
                        <Bar dataKey="hours" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="expected" fill="hsl(var(--muted))" radius={[4, 4, 0, 0]} opacity={0.3} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex items-center justify-center h-[250px] text-muted-foreground">
                      <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No data available</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                <h3 className="text-lg text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 600 }}>
                  Weekly Summary
                </h3>
                <div>
                  {reportLoading ? (
                    <Skeleton className="h-[250px] w-full" />
                  ) : employeeData.charts?.weeklyHours?.length > 0 ? (
                    <ResponsiveContainer width="100%" height={250}>
                      <LineChart data={employeeData.charts.weeklyHours}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis 
                          dataKey="week" 
                          stroke="hsl(var(--muted-foreground))" 
                          fontSize={10}
                          angle={-45}
                          textAnchor="end"
                          height={60}
                        />
                        <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "hsl(var(--popover))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: "6px",
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="hours"
                          stroke="hsl(var(--primary))"
                          strokeWidth={2}
                          dot={{ fill: "hsl(var(--primary))" }}
                        />
                        <Line
                          type="monotone"
                          dataKey="expected"
                          stroke="hsl(var(--muted))"
                          strokeWidth={2}
                          strokeDasharray="5 5"
                          dot={{ fill: "hsl(var(--muted))" }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex items-center justify-center h-[250px] text-muted-foreground">
                      <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No data available</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {[...Array(4)].map((_, i) => (
              <Skeleton key={i} className="h-32 w-full" />
            ))}
          </div>
        )
      ) : (
        // Overall Staff Analytics
        <div className="space-y-6">
          {/* Dashboard Stats Cards (Same as Dashboard) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Total Employees */}
            <div
              className="relative h-[185px] w-full rounded-2xl overflow-hidden bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
            >
              {/* -45 degree static light sweep on border only */}
              <div
                className="absolute inset-0 rounded-2xl"
                style={{
                  padding: '1px',
                  background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  WebkitMaskComposite: 'xor',
                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  maskComposite: 'exclude',
                  pointerEvents: 'none',
                  zIndex: 1
                }}
              />
              <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)] z-0" />
              <div className="absolute inset-0">
                <div className="absolute bg-[rgba(178,76,255,0.4)] blur-[100px] w-[137px] h-[137px] rounded-lg right-0 -top-3" />
                <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] w-[93px] h-[93px] rounded-lg -left-2 bottom-0" />
              </div>
              <div className="relative p-6 flex flex-col gap-2 z-10">
                {/* Icon */}
                <div className="relative w-12 h-12 rounded-[14px] flex items-center justify-center">
                  <img src={imgIcon12} alt="" className="w-12 h-12" />
                  <div className="absolute inset-0 bg-gradient-to-b from-[#2f8cff] to-[#76b4ff] blur-md opacity-40 rounded-[14px] -z-10" />
                </div>
                {/* Label */}
                <p className="text-xs text-[rgba(118,180,255,0.7)] uppercase tracking-[0.6px]" style={{ fontFamily: "'Aeonik'" }}>
                  total employees
                </p>
                {/* Value */}
                {statsLoading ? (
                  <Skeleton className="h-10 w-16" style={{ fontFamily: "'Aeonik'" }} />
                ) : (
                  <p 
                    className="text-4xl font-bold text-[#f9faff]" 
                    style={{ 
                      fontFamily: "'Aeonik'",
                      fontFeatureSettings: 'normal',
                      fontVariantNumeric: 'normal'
                    }}
                  >
                    {stats?.totalEmployees ?? 0}
                  </p>
                )}
                {/* Trend */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
                    Active employees
                  </span>
                </div>
              </div>
            </div>

            {/* Present Today */}
            <div
              className="relative h-[185px] w-full rounded-2xl overflow-hidden bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
            >
              {/* -45 degree static light sweep on border only */}
              <div
                className="absolute inset-0 rounded-2xl"
                style={{
                  padding: '1px',
                  background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  WebkitMaskComposite: 'xor',
                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  maskComposite: 'exclude',
                  pointerEvents: 'none',
                  zIndex: 1
                }}
              />
              <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)] z-0" />
              <div className="absolute inset-0">
                <div className="absolute bg-[rgba(178,76,255,0.4)] blur-[100px] w-[137px] h-[137px] rounded-lg right-0 -top-3" />
                <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] w-[93px] h-[93px] rounded-lg -left-2 bottom-0" />
              </div>
              <div className="relative p-6 flex flex-col gap-2 z-10">
                {/* Icon */}
                <div className="relative w-12 h-12 rounded-[14px] flex items-center justify-center">
                  <img src={imgIcon15} alt="" className="w-12 h-12" />
                  <div className="absolute inset-0 bg-gradient-to-b from-[#b24cff] to-[#d08cff] blur-md opacity-40 rounded-[14px] -z-10" />
                </div>
                {/* Label */}
                <p className="text-xs text-[rgba(118,180,255,0.7)] uppercase tracking-[0.6px]" style={{ fontFamily: "'Aeonik'" }}>
                  present today
                </p>
                {/* Value */}
                {statsLoading ? (
                  <Skeleton className="h-10 w-16" style={{ fontFamily: "'Aeonik'" }} />
                ) : (
                  <p 
                    className="text-4xl font-bold text-[#f9faff]" 
                    style={{ 
                      fontFamily: "'Aeonik'",
                      fontFeatureSettings: 'normal',
                      fontVariantNumeric: 'normal'
                    }}
                  >
                    {stats?.presentToday ?? 0}
                  </p>
                )}
                {/* Trend */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
                    {stats?.totalEmployees ? Math.round((stats.presentToday / stats.totalEmployees) * 100) : 0}% attendance rate
                  </span>
                </div>
              </div>
            </div>

            {/* Absent Today */}
            <div
              className="relative h-[185px] w-full rounded-2xl overflow-hidden bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
            >
              {/* -45 degree static light sweep on border only */}
              <div
                className="absolute inset-0 rounded-2xl"
                style={{
                  padding: '1px',
                  background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  WebkitMaskComposite: 'xor',
                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  maskComposite: 'exclude',
                  pointerEvents: 'none',
                  zIndex: 1
                }}
              />
              <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)] z-0" />
              <div className="absolute inset-0">
                <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] w-[137px] h-[137px] rounded-lg right-0 -top-3" />
                <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] w-[93px] h-[93px] rounded-lg -left-2 bottom-0" />
              </div>
              <div className="relative p-6 flex flex-col gap-2 z-10">
                {/* Icon */}
                <div className="relative w-12 h-12 rounded-[14px] flex items-center justify-center">
                  <img src={imgIcon13} alt="" className="w-12 h-12" />
                  <div className="absolute inset-0 bg-gradient-to-b from-[#ff3fbf] to-[#ff7bd4] blur-md opacity-40 rounded-[14px] -z-10" />
                </div>
                {/* Label */}
                <p className="text-xs text-[rgba(118,180,255,0.7)] uppercase tracking-[0.6px]" style={{ fontFamily: "'Aeonik'" }}>
                  absent today
                </p>
                {/* Value */}
                {statsLoading ? (
                  <Skeleton className="h-10 w-16" style={{ fontFamily: "'Aeonik'" }} />
                ) : (
                  <p 
                    className="text-4xl font-bold text-[#f9faff]" 
                    style={{ 
                      fontFamily: "'Aeonik'",
                      fontFeatureSettings: 'normal',
                      fontVariantNumeric: 'normal'
                    }}
                  >
                    {stats?.absentToday ?? 0}
                  </p>
                )}
                {/* Trend */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
                    {stats?.totalEmployees ? Math.round((stats.absentToday / stats.totalEmployees) * 100) : 0}% absence rate
                  </span>
                </div>
              </div>
            </div>

            {/* Active Sessions */}
            <div
              className="relative h-[185px] w-full rounded-2xl overflow-hidden bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
            >
              {/* -45 degree static light sweep on border only */}
              <div
                className="absolute inset-0 rounded-2xl"
                style={{
                  padding: '1px',
                  background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  WebkitMaskComposite: 'xor',
                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  maskComposite: 'exclude',
                  pointerEvents: 'none',
                  zIndex: 1
                }}
              />
              <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)] z-0" />
              <div className="absolute inset-0">
                <div className="absolute bg-[rgba(178,76,255,0.4)] blur-[100px] w-[137px] h-[137px] rounded-lg right-0 -top-3" />
                <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] w-[93px] h-[93px] rounded-lg -left-2 bottom-0" />
              </div>
              <div className="relative p-6 flex flex-col gap-2 z-10">
                {/* Icon */}
                <div className="relative w-12 h-12 rounded-[14px] flex items-center justify-center">
                  <img src={imgIcon14} alt="" className="w-12 h-12" />
                  <div className="absolute inset-0 bg-gradient-to-b from-[#8e31d9] to-[#b24cff] blur-md opacity-40 rounded-[14px] -z-10" />
                </div>
                {/* Label */}
                <p className="text-xs text-[rgba(118,180,255,0.7)] uppercase tracking-[0.6px]" style={{ fontFamily: "'Aeonik'" }}>
                  active sessions
                </p>
                {/* Value */}
                {statsLoading ? (
                  <Skeleton className="h-10 w-16" style={{ fontFamily: "'Aeonik'" }} />
                ) : (
                  <p 
                    className="text-4xl font-bold text-[#f9faff]" 
                    style={{ 
                      fontFamily: "'Aeonik'",
                      fontFeatureSettings: 'normal',
                      fontVariantNumeric: 'normal'
                    }}
                  >
                    {stats?.activeSessions ?? 0}
                  </p>
                )}
                {/* Trend */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
                    Currently clocked in
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Overall Analytics */}
          {overallData ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                <h3 className="text-lg font-semibold text-[#f9faff] mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Daily Attendance Overview
                </h3>
                <p className="text-sm text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Present vs Absent employees over time
                </p>
                <div>
                  {reportLoading ? (
                    <Skeleton className="h-80 w-full" />
                  ) : overallData.attendanceChartData?.length > 0 ? (
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={overallData.attendanceChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" fontSize={12} />
                        <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "hsl(var(--popover))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: "6px",
                          }}
                        />
                        <Legend />
                        <Bar dataKey="present" fill="#10b981" name="Present" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="absent" fill="#ef4444" name="Absent" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex items-center justify-center h-[300px]">
                      <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No attendance data available for this period</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                <h3 className="text-lg font-semibold text-[#f9faff] mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Work Hours Trend
                </h3>
                <p className="text-sm text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Monthly total hours worked
                </p>
                <div>
                  {reportLoading ? (
                    <Skeleton className="h-80 w-full" />
                  ) : overallData.trendData?.length > 0 ? (
                    <ResponsiveContainer width="100%" height={300}>
                      <LineChart data={overallData.trendData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" fontSize={12} />
                        <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "hsl(var(--popover))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: "6px",
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="hours"
                          stroke="hsl(var(--primary))"
                          strokeWidth={2}
                          dot={{ fill: "hsl(var(--primary))" }}
                          name="Total Hours"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex items-center justify-center h-[300px]">
                      <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No trend data available for this period</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {[...Array(2)].map((_, i) => (
                <Skeleton key={i} className="h-80 w-full bg-[rgba(8,13,31,0.6)]" />
              ))}
            </div>
          )}

          {/* Summary Stats */}
          {reportLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                  <Skeleton className="h-4 w-24 mb-3 bg-[rgba(8,13,31,0.6)]" />
                  <Skeleton className="h-8 w-16 mb-2 bg-[rgba(8,13,31,0.6)]" />
                  <Skeleton className="h-3 w-20 bg-[rgba(8,13,31,0.6)]" />
                </div>
              ))}
            </div>
          ) : overallData ? (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                <h4 className="text-sm text-[#c3c8d9] mb-3" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Total Hours
                </h4>
                <div className="text-2xl font-semibold text-[#f9faff] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {typeof overallData.totalHours === 'number' ? overallData.totalHours.toLocaleString() : (overallData.totalHours || 0)}
                </div>
                <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {reportPeriod === 'custom' && customDateRange.from && customDateRange.to
                    ? `${format(customDateRange.from, "MMM dd")} - ${format(customDateRange.to, "MMM dd, yyyy")}`
                    : reportPeriod === 'week' ? 'This week'
                    : reportPeriod === 'month' ? 'This month'
                    : reportPeriod === 'quarter' ? 'This quarter'
                    : reportPeriod === 'year' ? 'This year'
                    : `This ${reportPeriod}`}
                </p>
              </div>

              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                <h4 className="text-sm text-[#c3c8d9] mb-3" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Avg Hours/Employee
                </h4>
                <div className="text-2xl font-semibold text-[#f9faff] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {typeof overallData.avgHoursPerEmployee === 'number' ? overallData.avgHoursPerEmployee.toFixed(1) : (overallData.avgHoursPerEmployee || '0.0')}
                </div>
                <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Per week average</p>
              </div>

              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                <h4 className="text-sm text-[#c3c8d9] mb-3" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Attendance Rate
                </h4>
                <div className="text-2xl font-semibold text-[#f9faff] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {typeof overallData.attendanceRate === 'number' ? `${overallData.attendanceRate}%` : (overallData.attendanceRate || '0%')}
                </div>
                <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Overall attendance</p>
              </div>

              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                <h4 className="text-sm text-[#c3c8d9] mb-3" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Late Arrivals
                </h4>
                <div className="text-2xl font-semibold text-[#f9faff] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {typeof overallData.lateArrivals === 'number' ? overallData.lateArrivals.toLocaleString() : (overallData.lateArrivals || 0)}
                </div>
                <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {reportPeriod === 'custom' && customDateRange.from && customDateRange.to
                    ? `${format(customDateRange.from, "MMM dd")} - ${format(customDateRange.to, "MMM dd, yyyy")}`
                    : reportPeriod === 'week' ? 'This week'
                    : reportPeriod === 'month' ? 'This month'
                    : reportPeriod === 'quarter' ? 'This quarter'
                    : reportPeriod === 'year' ? 'This year'
                    : `This ${reportPeriod}`}
                </p>
              </div>
            </div>
          ) : null}
        </div>
      )}
      </div>
      </div>
    </div>
  );
}
