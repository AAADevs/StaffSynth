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
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold text-foreground" data-testid="heading-reports">
            Reports & Analytics
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Comprehensive attendance and performance insights
          </p>
        </div>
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
                <Button variant="outline" className="w-64 justify-start text-left font-normal">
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
              <PopoverContent className="w-auto p-0" align="start">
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
                  <div className="flex items-center justify-end gap-2 p-3 border-t">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setTempDateRange({ from: undefined, to: undefined });
                        setIsCalendarOpen(false);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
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
                    </Button>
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
              <SelectTrigger className="w-40" data-testid="select-report-period">
                <Calendar className="w-4 h-4 mr-2" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="week">This Week</SelectItem>
                <SelectItem value="month">This Month</SelectItem>
                <SelectItem value="quarter">This Quarter</SelectItem>
                <SelectItem value="year">This Year</SelectItem>
                <SelectItem value="custom">Custom Range</SelectItem>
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
            >
              Clear
            </Button>
          )}
          <Button data-testid="button-download-report">
            <Download className="w-4 h-4 mr-2" />
            Export
          </Button>
        </div>
      </div>

      {/* Employee Selector */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">View Analytics</CardTitle>
          <CardDescription>Select to view overall staff statistics or individual employee performance</CardDescription>
        </CardHeader>
        <CardContent>
          <Select value={selectedEmployee} onValueChange={setSelectedEmployee}>
            <SelectTrigger className="w-full max-w-md">
              <Users className="w-4 h-4 mr-2" />
              <SelectValue placeholder="Select employee or view all staff" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4" />
                  <span>All Staff - Overall Statistics</span>
                </div>
              </SelectItem>
              {employeesLoading ? (
                <SelectItem value="loading" disabled>Loading employees...</SelectItem>
              ) : (
                employees.map((employee) => (
                  <SelectItem key={employee.id} value={employee.id.toString()}>
                    {employee.firstName} {employee.lastName} {employee.position ? `- ${employee.position}` : ''}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {isEmployeeView ? (
        // Employee-Specific Analytics
        employeeData ? (
          <div className="space-y-6">
            {/* Employee Header */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-2xl">
                      {employeeData.employee?.firstName} {employeeData.employee?.lastName}
                    </CardTitle>
                    <CardDescription className="mt-1">
                      {employeeData.employee?.position || "Employee"} • Performance Analytics
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className="text-lg px-4 py-2">
                    Score: {employeeData.summary?.performanceScore || 0}/100
                  </Badge>
                </div>
              </CardHeader>
            </Card>

            {/* Key Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <Card className="hover-elevate">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Total Hours
                  </CardTitle>
                  <Clock className="h-5 w-5 text-primary" />
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-semibold text-foreground">
                    {employeeData.summary?.totalHours || 0}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Expected: {employeeData.expectedHours || 0} hrs
                  </p>
                </CardContent>
              </Card>

              <Card className="hover-elevate">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Attendance Rate
                  </CardTitle>
                  <CheckCircle className="h-5 w-5 text-green-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-semibold text-foreground">
                    {employeeData.summary?.attendanceRate || 0}%
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {employeeData.summary?.totalDays || 0} days present
                  </p>
                </CardContent>
              </Card>

              <Card className="hover-elevate">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Avg Hours/Day
                  </CardTitle>
                  <Target className="h-5 w-5 text-blue-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-semibold text-foreground">
                    {employeeData.summary?.averageHoursPerDay?.toFixed(1) || 0}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Target: 8.0 hrs/day
                  </p>
                </CardContent>
              </Card>

              <Card className="hover-elevate">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Performance Score
                  </CardTitle>
                  <Activity className="h-5 w-5 text-purple-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-semibold text-foreground">
                    {employeeData.summary?.performanceScore || 0}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Hours: {employeeData.summary?.hoursScore || 0}% • Punctuality: {employeeData.summary?.punctualityScore || 0}%
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Attendance Breakdown */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Attendance Breakdown</CardTitle>
                </CardHeader>
                <CardContent>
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
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Daily Hours Trend</CardTitle>
                </CardHeader>
                <CardContent>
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
                      <p>No data available</p>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Weekly Summary</CardTitle>
                </CardHeader>
                <CardContent>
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
                      <p>No data available</p>
                    </div>
                  )}
                </CardContent>
              </Card>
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
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <Card className="hover-elevate">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Total Employees
                </CardTitle>
                <Users className="h-5 w-5 text-primary" />
              </CardHeader>
              <CardContent>
                {statsLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <>
                    <div className="text-3xl font-semibold text-foreground">
                      {stats?.totalEmployees ?? 0}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Active employees
                    </p>
                  </>
                )}
              </CardContent>
            </Card>

            <Card className="hover-elevate">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Present Today
                </CardTitle>
                <CheckCircle className="h-5 w-5 text-green-600" />
              </CardHeader>
              <CardContent>
                {statsLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <>
                    <div className="text-3xl font-semibold text-foreground">
                      {stats?.presentToday ?? 0}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {stats?.totalEmployees ? Math.round((stats.presentToday / stats.totalEmployees) * 100) : 0}% attendance rate
                    </p>
                  </>
                )}
              </CardContent>
            </Card>

            <Card className="hover-elevate">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Absent Today
                </CardTitle>
                <AlertCircle className="h-5 w-5 text-red-600" />
              </CardHeader>
              <CardContent>
                {statsLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <>
                    <div className="text-3xl font-semibold text-foreground">
                      {stats?.absentToday ?? 0}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {stats?.totalEmployees ? Math.round((stats.absentToday / stats.totalEmployees) * 100) : 0}% absence rate
                    </p>
                  </>
                )}
              </CardContent>
            </Card>

            <Card className="hover-elevate">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Active Sessions
                </CardTitle>
                <Clock className="h-5 w-5 text-blue-600" />
              </CardHeader>
              <CardContent>
                {statsLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <>
                    <div className="text-3xl font-semibold text-foreground">
                      {stats?.activeSessions ?? 0}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Currently clocked in
                    </p>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Overall Analytics */}
          {overallData ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg font-semibold">Daily Attendance Overview</CardTitle>
                  <CardDescription>Present vs Absent employees over time</CardDescription>
                </CardHeader>
                <CardContent>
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
                    <div className="flex items-center justify-center h-[300px] text-muted-foreground">
                      <p>No attendance data available for this period</p>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg font-semibold">Work Hours Trend</CardTitle>
                  <CardDescription>Monthly total hours worked</CardDescription>
                </CardHeader>
                <CardContent>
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
                    <div className="flex items-center justify-center h-[300px] text-muted-foreground">
                      <p>No trend data available for this period</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : (
            <div className="space-y-6">
              {[...Array(2)].map((_, i) => (
                <Skeleton key={i} className="h-80 w-full" />
              ))}
            </div>
          )}

          {/* Summary Stats */}
          {overallData && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Total Hours
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-semibold text-foreground">
                    {overallData.totalHours?.toLocaleString() || 0}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">This {reportPeriod}</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Avg Hours/Employee
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-semibold text-foreground">
                    {overallData.avgHoursPerEmployee?.toFixed(1) || 0}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Per week average</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Attendance Rate
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-semibold text-foreground">
                    {overallData.attendanceRate || 0}%
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Overall attendance</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    Late Arrivals
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-semibold text-foreground">
                    {overallData.lateArrivals || 0}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">This {reportPeriod}</p>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
