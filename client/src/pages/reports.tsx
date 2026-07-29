import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  Calendar,
  Users,
  Clock,
  Target,
  CheckCircle,
  Activity,
} from "lucide-react";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { Skeleton } from "@/components/ui/skeleton";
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
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import { apiRequest } from "@/lib/queryClient";
import type { Employee } from "@/types";

// Dashboard icon assets
const imgIcon12 =
  "https://www.figma.com/api/mcp/asset/2dfe5404-014f-437d-971c-fe28f5321a80";
const imgIcon13 =
  "https://www.figma.com/api/mcp/asset/5d114014-39be-4fd0-afdc-b8c6178a0621";
const imgIcon14 =
  "https://www.figma.com/api/mcp/asset/753e7c3a-9197-422a-9ded-05bed1fde08d";
const imgIcon15 =
  "https://www.figma.com/api/mcp/asset/5c34fc2c-fee7-4521-958a-fcf2bf6a305c";

// Theme colors matching the app design - translucent
const COLORS = [
  "rgba(47,140,255,0.72)", // Blue - for primary data
  "rgba(178,76,255,0.72)", // Purple - for secondary data
  "rgba(255,63,191,0.68)", // Pink - for tertiary data
  "rgba(92,255,113,0.7)", // Green - for positive metrics
  "rgba(255,62,122,0.7)", // Red - for negative metrics
];

const chartGridProps = {
  vertical: false,
  horizontal: true,
  stroke: "rgba(255,255,255,0.035)",
  strokeDasharray: "3 8",
};

const chartAxisProps = {
  axisLine: false,
  tickLine: false,
  tickMargin: 8,
  stroke: "rgba(195,200,217,0.28)",
  fontSize: 10,
  fontFamily: "'Aeonik', sans-serif",
};

const chartYAxisTickFormatter = (value: number) => {
  if (Number.isInteger(value)) return String(value);
  if (value < 1) return value.toFixed(2).replace(/\.?0+$/, "");
  return String(Math.round(value * 10) / 10);
};

const chartTooltipProps = {
  cursor: { fill: "rgba(255,255,255,0.02)", radius: 8 },
  contentStyle: {
    backgroundColor: "rgba(8,13,31,0.92)",
    border: "1px solid rgba(255,255,255,0.06)",
    borderRadius: "10px",
    boxShadow: "0 12px 32px rgba(0,0,0,0.22)",
    color: "#f9faff",
    backdropFilter: "blur(16px)",
    padding: "10px 12px",
    fontSize: "12px",
  },
  labelStyle: {
    color: "rgba(249,250,255,0.72)",
    fontWeight: 500,
    fontSize: "11px",
    marginBottom: "4px",
  },
  itemStyle: {
    color: "rgba(249,250,255,0.88)",
    fontSize: "12px",
    padding: 0,
  },
};

const chartMargin = { top: 8, right: 10, left: 2, bottom: 0 };
const chartHeight = 280;

function denseChartXAxisProps(pointCount: number) {
  if (pointCount <= 10) return {};
  if (pointCount <= 16) {
    return {
      interval: 0,
      angle: -40,
      textAnchor: "end" as const,
      height: 52,
    };
  }
  return {
    interval: Math.max(0, Math.floor(pointCount / 10) - 1),
    angle: -40,
    textAnchor: "end" as const,
    height: 52,
  };
}
const chartPanelClass =
  "relative overflow-hidden rounded-[16px] border border-white/[0.05] bg-[rgba(10,16,34,0.42)] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.12)]";
const chartGlowClass =
  "pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-[rgba(47,140,255,0.05)] blur-3xl";
const chartTitleClass = "text-[14px] font-medium leading-5 text-[#f9faff]";
const chartSubtitleClass = "mt-0.5 text-[11px] leading-4 text-[#8a90a3]/80";

const barRadius: [number, number, number, number] = [8, 8, 8, 8];
const barMaxSize = 14;

const barFills = {
  present: "rgba(92,255,113,0.78)",
  absent: "rgba(255,90,140,0.78)",
  hours: "rgba(178,76,255,0.78)",
  expected: "rgba(195,200,217,0.14)",
  exceptions: "rgba(178,76,255,0.78)",
};

function lineActiveDot(color: string) {
  return {
    r: 4,
    fill: color,
    stroke: "rgba(249,250,255,0.9)",
    strokeWidth: 1.5,
  };
}

function ChartAreaGradient({ id, color }: { id: string; color: string }) {
  return (
    <linearGradient id={`${id}-area`} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor={color} stopOpacity={0.24} />
      <stop offset="92%" stopColor={color} stopOpacity={0.02} />
      <stop offset="100%" stopColor={color} stopOpacity={0} />
    </linearGradient>
  );
}

function ChartEmptyState({ message }: { message: string }) {
  return (
    <div className="flex h-[280px] flex-col items-center justify-center gap-2 px-6 text-center">
      <div className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.06] bg-white/[0.03]">
        <Activity className="h-4 w-4 text-[#8a90a3]/70" />
      </div>
      <p className="max-w-[220px] text-[12px] leading-5 text-[#8a90a3]/80" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        {message}
      </p>
    </div>
  );
}

type NormalizedOverallReportData = {
  totalEmployees: number;
  attendanceRate: number;
  absenteeismRate: number;
  lateArrivals: number;
  actualPresentDays: number;
  expectedAttendanceDays: number;
  workingDaysInPeriod: number;
  totalHours: number;
  activeSessions: number;
  todayStats: {
    present: number;
    absent: number;
    totalEmployees: number;
  };
  chartData: Array<{
    name: string;
    present: number;
    absent: number;
  }>;
  trendData: Array<{
    month: string;
    hours: number;
  }>;
  payroll?: Record<string, unknown>;
  totalPayroll?: number;
  rows?: SummaryRow[];
};

type SummaryRow = {
  id: string | number;
  name: string;
  department?: string;
  status?: string;
  risk?: string;
  presentDays?: number;
  lateArrivals?: number;
  anomalies?: number;
  payableHours?: number;
  overtime?: number;
  deductions?: number;
};

type DepartmentOption = {
  id: string;
  name: string;
  isActive?: boolean;
};

type ReportEmployee = Employee & {
  id: string | number;
  departmentId?: string | number | null;
  department?: { id?: string | number; name?: string } | null;
  salaryType?: string | null;
  status?: string | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const metricNumber = (value: unknown): number => {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value) || 0;
  if (isRecord(value)) return metricNumber(value.value);
  return 0;
};

const metricDetails = (value: unknown): string => {
  if (isRecord(value) && typeof value.details === "string") return value.details;
  return "";
};

const parseRatio = (details: string) => {
  const match = details.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  return {
    current: match ? Number(match[1]) : 0,
    total: match ? Number(match[2]) : 0,
  };
};

const parseLeadingNumber = (details: string): number => {
  const match = details.match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : 0;
};

const normalizeOverallReportData = (
  rawData: Record<string, unknown>,
  stats?: { totalEmployees?: number; presentToday?: number; absentToday?: number },
): NormalizedOverallReportData => {
  const totalEmployees =
    metricNumber(rawData.totalEmployees) ||
    metricNumber(rawData.headcount) ||
    stats?.totalEmployees ||
    0;
  const attendanceRate = metricNumber(rawData.attendanceRate);
  const absenteeismRate = metricNumber(rawData.absenteeismRate);
  const lateArrivals = metricNumber(rawData.lateArrivals);
  const attendanceRatio = parseRatio(metricDetails(rawData.attendanceRate));
  const absentDays =
    metricNumber(rawData.absentDays) ||
    parseLeadingNumber(metricDetails(rawData.absenteeismRate));
  const actualPresentDays =
    metricNumber(rawData.actualPresentDays) || attendanceRatio.current;
  const expectedAttendanceDays =
    metricNumber(rawData.expectedAttendanceDays) || attendanceRatio.total;
  const workingDaysInPeriod =
    metricNumber(rawData.workingDaysInPeriod) || expectedAttendanceDays;
  const totalHours = metricNumber(rawData.totalHours);
  const chartData = Array.isArray(rawData.chartData)
    ? (rawData.chartData as NormalizedOverallReportData["chartData"])
    : [
        {
          name: "Current",
          present: actualPresentDays || stats?.presentToday || 0,
          absent: absentDays || stats?.absentToday || 0,
        },
      ];
  const trendData = Array.isArray(rawData.trendData)
    ? (rawData.trendData as NormalizedOverallReportData["trendData"])
    : [{ month: "Current", hours: totalHours }];

  return {
    ...rawData,
    totalEmployees,
    attendanceRate,
    absenteeismRate,
    lateArrivals,
    actualPresentDays,
    expectedAttendanceDays,
    workingDaysInPeriod,
    totalHours,
    activeSessions: metricNumber(rawData.activeSessions),
    todayStats: {
      present:
        metricNumber(isRecord(rawData.todayStats) ? rawData.todayStats.present : undefined) ||
        stats?.presentToday ||
        actualPresentDays,
      absent:
        metricNumber(isRecord(rawData.todayStats) ? rawData.todayStats.absent : undefined) ||
        stats?.absentToday ||
        absentDays,
      totalEmployees,
    },
    chartData,
    trendData,
    payroll: isRecord(rawData.payroll) ? rawData.payroll : undefined,
    totalPayroll: metricNumber(rawData.totalPayroll),
    rows: Array.isArray(rawData.rows) ? (rawData.rows as SummaryRow[]) : undefined,
  };
};

const uniqueValues = (values: Array<string | null | undefined>) =>
  Array.from(new Set(values.map((value) => value?.trim()).filter(Boolean) as string[]));

const salaryTypeLabel = (value: string) => {
  const normalized = value.toUpperCase();
  if (normalized === "MONTHLY") return "Monthly";
  if (normalized === "HOURLY") return "Hourly";
  return value;
};

const statusLabel = (value: string) =>
  value
    .split(/[_\s-]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");

export default function Reports() {
  const currentYear = new Date().getFullYear();
  const searchParams =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const initialEmployee = searchParams.get("employee") || "all";
  const initialMode = searchParams.get("mode");
  const initialReportMode =
    initialMode === "attendance" || initialMode === "payroll" || initialMode === "hr"
      ? initialMode
      : "hr";

  const [reportMode, setReportMode] = useState<"hr" | "attendance" | "payroll">(
    initialReportMode,
  );
  const [reportPeriod, setReportPeriod] = useState("month");
  const [selectedEmployee, setSelectedEmployee] = useState<string>(initialEmployee);
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const [employmentTypeFilter, setEmploymentTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState(
    initialEmployee !== "all" ? "all" : "active",
  );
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

  const modeOptions = [
    { value: "hr", label: "HR Management" },
    { value: "attendance", label: "Attendance" },
    { value: "payroll", label: "Payroll" },
  ];

  // Fetch active + disabled so reports can include archived employees
  const { data: activeEmployees = [], isLoading: employeesLoading } = useQuery<
    ReportEmployee[]
  >({
    queryKey: ["/api/employees"],
  });

  const { data: disabledEmployees = [] } = useQuery<ReportEmployee[]>({
    queryKey: ["/api/employees/disabled"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employees/disabled");
      if (!res.ok) return [];
      return res.json();
    },
  });

  const employees = useMemo(() => {
    const byId = new Map<string, ReportEmployee>();
    for (const employee of [...activeEmployees, ...disabledEmployees]) {
      byId.set(String(employee.id), employee);
    }
    return Array.from(byId.values());
  }, [activeEmployees, disabledEmployees]);

  const { data: departments = [] } = useQuery<DepartmentOption[]>({
    queryKey: ["/api/departments"],
  });

  const departmentOptions = [
    { value: "all", label: "All Departments" },
    ...departments
      .filter((department) => department.isActive !== false)
      .map((department) => ({
        value: String(department.id),
        label: department.name,
      })),
  ];
  const employmentTypeOptions = [
    { value: "all", label: "All Types" },
    ...uniqueValues(employees.map((employee) => employee.salaryType || undefined)).map(
      (salaryType) => ({
        value: salaryType,
        label: salaryTypeLabel(salaryType),
      }),
    ),
  ];
  const statusOptions = [
    { value: "all", label: "All Statuses" },
    { value: "active", label: "Active" },
    { value: "disabled", label: "Disabled" },
    ...uniqueValues(
      employees
        .map((employee) => employee.status || undefined)
        .filter((status) => status && status !== "active" && status !== "disabled"),
    ).map((status) => ({
      value: status,
      label: statusLabel(status),
    })),
  ];
  const locationOptions = [
    { value: "all", label: "All Locations" },
  ];

  type StatsResponse = {
    totalEmployees: number;
    presentToday: number;
    absentToday: number;
    activeSessions: number;
  };

  type PayrollApiRow = Partial<SummaryRow>;
  type HourChartPoint = {
    name?: string;
    date?: string;
    hours?: number;
  };

  // Fetch overall stats (same as dashboard)
  const { data: stats, isLoading: statsLoading } = useQuery<StatsResponse>({
    queryKey: ["/api/stats"],
    // No refetchInterval - updates come via Change Streams SSE
    refetchOnWindowFocus: true, // Keep for safety
  });

  // Fetch report data - overall or employee-specific
  const {
    data: reportData,
    isLoading: reportLoading,
    isError: reportError,
  } = useQuery({
    queryKey: [
      "/api/reports",
      reportPeriod,
      selectedEmployee,
      departmentFilter,
      locationFilter,
      employmentTypeFilter,
      statusFilter,
      customDateRange.from,
      customDateRange.to,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("period", reportPeriod);
      if (departmentFilter !== "all") {
        params.set("departmentId", departmentFilter);
      }
      if (employmentTypeFilter !== "all") {
        params.set("employeeType", employmentTypeFilter);
      }
      params.set("status", statusFilter);

      // Add custom date range if period is "custom"
      if (
        reportPeriod === "custom" &&
        customDateRange.from &&
        customDateRange.to
      ) {
        params.set("startDate", format(customDateRange.from, "yyyy-MM-dd"));
        params.set("endDate", format(customDateRange.to, "yyyy-MM-dd"));
      }

      const url =
        selectedEmployee === "all"
          ? `/api/reports?${params.toString()}`
          : `/api/reports/employee/${selectedEmployee}?${params.toString()}`;

      const res = await apiRequest("GET", url);
      return await res.json();
    },
    // No refetchInterval - updates come via Change Streams SSE
    refetchOnWindowFocus: true, // Keep for safety
    enabled:
      reportPeriod !== "custom" ||
      (customDateRange.from !== undefined && customDateRange.to !== undefined),
    retry: 1,
  });

  const isEmployeeView = selectedEmployee !== "all";
  const showEmployeeView = isEmployeeView && reportMode === "attendance";
  const employeeData = reportData;
  const rawOverallData = !isEmployeeView
    ? reportData?.reportData || reportData
    : null;
  const overallData = isRecord(rawOverallData)
    ? normalizeOverallReportData(rawOverallData, stats)
    : null;
  const payrollData = !isEmployeeView ? overallData?.payroll : null;
  const filteredEmployees = employees.filter((employee) => {
    const departmentId = String(
      employee.departmentId ?? employee.department?.id ?? "",
    );
    return (
      (departmentFilter === "all" || departmentId === departmentFilter) &&
      (employmentTypeFilter === "all" ||
        employee.salaryType === employmentTypeFilter) &&
      (statusFilter === "all" || employee.status === statusFilter)
    );
  });

  const hrSummaryRows =
    overallData?.rows && overallData.rows.length > 0
      ? overallData.rows
      : filteredEmployees.slice(0, 5).map((employee) => ({
          id: employee.id,
          name: `${employee.firstName} ${employee.lastName}`,
          department:
            employee.department?.name ||
            (employee.departmentId ? `Dept #${employee.departmentId}` : "Unassigned"),
          status:
            employee.status === "disabled"
              ? "Disabled"
              : statusLabel(employee.status || "active"),
          risk: "Low",
        }));

  const attendanceSummaryRows =
    overallData?.rows && overallData.rows.length > 0
      ? overallData.rows.slice(0, 5).map((row) => ({
          id: row.id,
          name: row.name,
          presentDays: row.presentDays ?? 0,
          lateArrivals: row.lateArrivals ?? 0,
          anomalies: row.anomalies ?? 0,
        }))
      : filteredEmployees.slice(0, 5).map((employee) => ({
          id: employee.id,
          name: `${employee.firstName} ${employee.lastName}`,
          presentDays: 0,
          lateArrivals: 0,
          anomalies: 0,
        }));

  const payrollSummaryRows: SummaryRow[] =
    Array.isArray(payrollData?.rows) && payrollData.rows.length > 0
      ? payrollData.rows.map((row: PayrollApiRow) => ({
          id: row.id ?? row.name ?? "payroll-row",
          name: row.name ?? "Unknown",
          payableHours: row.payableHours ?? 0,
          overtime: row.overtime ?? 0,
          deductions: row.deductions ?? 0,
        }))
      : overallData?.rows && overallData.rows.length > 0
        ? overallData.rows.map((row) => ({
            id: row.id,
            name: row.name,
            payableHours: row.payableHours ?? 0,
            overtime: row.overtime ?? 0,
            deductions: row.deductions ?? 0,
          }))
      : filteredEmployees.slice(0, 5).map((employee) => ({
          id: employee.id,
          name: `${employee.firstName} ${employee.lastName}`,
          payableHours: 0,
          overtime: 0,
          deductions: 0,
        }));

  const payrollPayableHours = isEmployeeView
    ? (employeeData?.stats?.totalHours ?? 0)
    : (payrollData?.totalPayableHours ?? overallData?.totalHours ?? 0);
  const payrollOvertimeHours = isEmployeeView
    ? 0
    : (payrollData?.totalOvertimeHours ?? 0);
  const payrollDeductions = isEmployeeView
    ? 0
    : (payrollData?.totalDeductions ?? 0);
  const payrollExceptions = isEmployeeView
    ? (employeeData?.attendance?.lateArrivals ?? 0)
    : (payrollData?.exceptions ?? overallData?.lateArrivals ?? 0);
  const payrollTrendData = isEmployeeView
    ? ((employeeData?.charts?.hours || []) as HourChartPoint[]).map((item) => ({
        name: item.name || item.date,
        hours: item.hours ?? 0,
      }))
    : Array.isArray(payrollData?.trendData) && payrollData.trendData.length > 0
      ? payrollData.trendData
      : overallData?.trendData || [];
  const payrollXAxisKey = isEmployeeView ? "name" : "month";
  const payrollTrendKey = isEmployeeView
    ? "hours"
    : Array.isArray(payrollData?.trendData) && payrollData.trendData.length > 0
      ? "payableHours"
      : "hours";
  const payrollRows =
    isEmployeeView && employeeData?.employee
      ? [
          {
            id: employeeData.employee.id,
            name: `${employeeData.employee.firstName} ${employeeData.employee.lastName}`,
            payableHours: employeeData.stats?.totalHours ?? 0,
            overtime: 0,
            deductions: 0,
          },
        ]
      : payrollSummaryRows;
  const payrollExceptionChartData = [
    { name: "Overtime", value: Number(payrollData?.overtimeEntries ?? 0) },
    { name: "Deductions", value: Number(payrollData?.deductionEntries ?? 0) },
    { name: "Exceptions", value: Number(payrollExceptions || 0) },
  ];
  const periodLabel =
    reportPeriod === "week"
      ? "this week"
      : reportPeriod === "year"
        ? "this year"
        : reportPeriod === "custom"
          ? "selected range"
          : "this month";
  const summaryRows: SummaryRow[] =
    reportMode === "hr"
      ? hrSummaryRows
      : reportMode === "attendance"
        ? attendanceSummaryRows
        : payrollRows;

  // if (!overallData?.todayStats || !employeeData?.employeeName)
  //   return <>Loading...</>;
  return (
    <div
      className="relative w-full max-w-none"
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      {/* Main Container */}
      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px] py-[25px]">
        {/* Background blur effects */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[-179px] rounded-full w-[461px] h-[461px] top-[116px]" />

        {/* Header Section */}
        <div className="relative mb-6">
          <h2
            className="text-[16px] leading-[24px] text-[#f9faff] mb-4"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            Reports & Analytics
          </h2>
        </div>

        <div className="space-y-6 relative">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {modeOptions.map((mode) => (
                  <Button
                    key={mode.value}
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setReportMode(
                        mode.value as "hr" | "attendance" | "payroll",
                      )
                    }
                    className={`border-[rgba(38,52,83,0.5)] ${
                      reportMode === mode.value
                        ? "bg-[rgba(178,76,255,0.2)] text-[#f9faff]"
                        : "bg-[rgba(8,13,31,0.6)] text-[#c3c8d9]"
                    }`}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    {mode.label}
                  </Button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <Select
                  value={reportPeriod}
                  onValueChange={(value) => {
                    setReportPeriod(value);
                    if (value !== "custom") {
                      setCustomDateRange({ from: undefined, to: undefined });
                      setTempDateRange({ from: undefined, to: undefined });
                    }
                  }}
                >
                  <SelectTrigger
                    className="w-40 bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                    data-testid="select-report-period"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    <Calendar className="w-4 h-4 mr-2" />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                    <SelectItem
                      value="week"
                      className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      This Week
                    </SelectItem>
                    <SelectItem
                      value="month"
                      className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      This Month
                    </SelectItem>
                    <SelectItem
                      value="quarter"
                      className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      This Quarter
                    </SelectItem>
                    <SelectItem
                      value="year"
                      className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      This Year
                    </SelectItem>
                    <SelectItem
                      value="custom"
                      className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Custom Range
                    </SelectItem>
                  </SelectContent>
                </Select>
                {reportPeriod === "custom" && (
                  <Popover
                    open={isCalendarOpen}
                    onOpenChange={(open) => {
                      setIsCalendarOpen(open);
                      setTempDateRange({
                        from: customDateRange.from,
                        to: customDateRange.to,
                      });
                    }}
                  >
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className="w-64 justify-start text-left font-normal bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        <Calendar className="mr-2 h-4 w-4" />
                        {tempDateRange.from && tempDateRange.to ? (
                          <>
                            {format(tempDateRange.from, "MMM dd, yyyy")} -{" "}
                            {format(tempDateRange.to, "MMM dd, yyyy")}
                          </>
                        ) : customDateRange.from && customDateRange.to ? (
                          <>
                            {format(customDateRange.from, "MMM dd, yyyy")} -{" "}
                            {format(customDateRange.to, "MMM dd, yyyy")}
                          </>
                        ) : (
                          <span>Select date range</span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-auto p-0 bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]"
                      align="start"
                    >
                      <div>
                        <CalendarComponent
                          initialFocus
                          mode="range"
                          captionLayout="dropdown"
                          fromYear={currentYear - 5}
                          toYear={currentYear + 1}
                          defaultMonth={
                            tempDateRange.from ||
                            customDateRange.from ||
                            new Date()
                          }
                          selected={{
                            from: tempDateRange.from,
                            to: tempDateRange.to,
                          }}
                          className="bg-[rgba(8,13,31,0.95)] text-[#f9faff]"
                          classNames={{
                            months: "flex flex-col gap-6 sm:flex-row sm:gap-6",
                            month: "space-y-3",
                            caption:
                              "flex justify-center items-center relative pt-1",
                            caption_label: "hidden",
                            caption_dropdowns: "flex items-center gap-2",
                            dropdown:
                              "rounded-[8px] bg-[rgba(14,22,42,0.9)] text-[#f9faff] border border-[rgba(38,52,83,0.6)] px-2 py-1 text-sm focus:outline-none",
                            nav: "space-x-1 flex items-center",
                            nav_button:
                              "h-7 w-7 bg-[rgba(14,22,42,0.8)] text-[#c3c8d9] hover:text-[#f9faff] border border-[rgba(38,52,83,0.5)]",
                            nav_button_previous: "absolute left-1",
                            nav_button_next: "absolute right-1",
                            table: "w-full border-collapse space-y-1",
                            head_row: "flex",
                            head_cell:
                              "text-[#8a90a3] rounded-md w-9 font-normal text-[0.8rem]",
                            row: "flex w-full mt-2",
                            cell: "h-9 w-9 text-center text-sm p-0 relative [&:has([aria-selected].day-range-end)]:rounded-r-md [&:has([aria-selected])]:bg-[rgba(47,140,255,0.25)] first:[&:has([aria-selected])]:rounded-l-md last:[&:has([aria-selected])]:rounded-r-md focus-within:relative focus-within:z-20",
                            day: "h-9 w-9 p-0 font-normal text-[#f9faff] hover:bg-[rgba(47,140,255,0.25)] rounded-md",
                            day_range_end: "day-range-end",
                            day_selected:
                              "bg-[#2f8cff] text-white hover:bg-[#2f8cff] focus:bg-[#2f8cff]",
                            day_today:
                              "bg-[rgba(178,76,255,0.25)] text-[#f9faff]",
                            day_outside:
                              "text-[#667085] aria-selected:bg-[rgba(47,140,255,0.15)] aria-selected:text-[#c3c8d9]",
                            day_range_middle:
                              "aria-selected:bg-[rgba(47,140,255,0.25)] aria-selected:text-[#f9faff]",
                            day_hidden: "invisible",
                          }}
                          onSelect={(range) => {
                            const nextRange = {
                              from: range?.from,
                              to: range?.to,
                            };
                            setTempDateRange(nextRange);
                            if (nextRange.from && nextRange.to) {
                              setCustomDateRange(nextRange);
                            }
                          }}
                          numberOfMonths={2}
                        />
                        <div className="flex items-center justify-end gap-2 p-3 border-t border-[rgba(38,52,83,0.5)]">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setTempDateRange({
                                from: undefined,
                                to: undefined,
                              });
                              setIsCalendarOpen(false);
                            }}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            Cancel
                          </Button>
                          <PurpleLiquidButton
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
                )}
                {reportPeriod === "custom" && (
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
                    Back
                  </Button>
                )}
              </div>
            </div>

            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <div className="relative">
                <h3
                  className="text-[14px] leading-[20px] text-[#f9faff] mb-2"
                  style={{
                    fontFamily: "'Aeonik', sans-serif",
                    fontWeight: 500,
                  }}
                >
                  Global Filters
                </h3>
                <p
                  className="text-[12px] text-[#c3c8d9] mb-4"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Filters apply across HR, Attendance, and Payroll reports
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
                  <Select
                    value={selectedEmployee}
                    onValueChange={setSelectedEmployee}
                  >
                    <SelectTrigger
                      className="w-full bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <Users className="w-4 h-4 mr-2" />
                      <SelectValue placeholder="All employees" />
                    </SelectTrigger>
                    <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                      <SelectItem
                        value="all"
                        className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        All employees
                      </SelectItem>
                      {employeesLoading ? (
                        <SelectItem
                          value="loading"
                          disabled
                          className="text-[#c3c8d9]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          Loading employees...
                        </SelectItem>
                      ) : (
                        filteredEmployees.map((employee) => (
                          <SelectItem
                            key={employee.id}
                            value={employee.id.toString()}
                            className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {employee.firstName} {employee.lastName}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>

                  <Select
                    value={departmentFilter}
                    onValueChange={(value) => {
                      setDepartmentFilter(value);
                      setSelectedEmployee("all");
                    }}
                  >
                    <SelectTrigger
                      className="w-full bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Department" />
                    </SelectTrigger>
                    <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                      {departmentOptions.map((option) => (
                        <SelectItem
                          key={option.value}
                          value={option.value}
                          className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={locationFilter}
                    onValueChange={(value) => {
                      setLocationFilter(value);
                      setSelectedEmployee("all");
                    }}
                  >
                    <SelectTrigger
                      className="w-full bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Location" />
                    </SelectTrigger>
                    <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                      {locationOptions.map((option) => (
                        <SelectItem
                          key={option.value}
                          value={option.value}
                          className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={employmentTypeFilter}
                    onValueChange={(value) => {
                      setEmploymentTypeFilter(value);
                      setSelectedEmployee("all");
                    }}
                  >
                    <SelectTrigger
                      className="w-full bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Employment Type" />
                    </SelectTrigger>
                    <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                      {employmentTypeOptions.map((option) => (
                        <SelectItem
                          key={option.value}
                          value={option.value}
                          className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={statusFilter}
                    onValueChange={(value) => {
                      setStatusFilter(value);
                      setSelectedEmployee("all");
                    }}
                  >
                    <SelectTrigger
                      className="w-full bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                      {statusOptions.map((option) => (
                        <SelectItem
                          key={option.value}
                          value={option.value}
                          className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          </div>

          {showEmployeeView ? (
            // Employee-Specific Analytics
            employeeData ? (
              <div className="space-y-6">
                {/* Employee Header */}
                <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3
                        className="text-2xl text-[#f9faff] mb-1"
                        style={{
                          fontFamily: "'Aeonik', sans-serif",
                          fontWeight: 600,
                        }}
                      >
                        {employeeData.employee?.firstName}{" "}
                        {employeeData.employee?.lastName}
                      </h3>
                      <p
                        className="text-[14px] text-[#c3c8d9]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        {employeeData.employee?.position || "Employee"} •
                        Performance Analytics
                      </p>
                    </div>
                    <div className="relative h-[40px] overflow-hidden rounded-full bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
                      {/* Purple-liquid border effect */}
                      <div
                        className="absolute inset-0 rounded-full z-0"
                        style={{
                          padding: "1px",
                          background:
                            "linear-gradient(-45deg, rgba(178,76,255,0.4) 0%, rgba(255,63,191,0.15) 25%, rgba(178,76,255,0.05) 50%, rgba(255,63,191,0.15) 75%, rgba(178,76,255,0.4) 100%)",
                          WebkitMask:
                            "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                          WebkitMaskComposite: "xor",
                          mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                          maskComposite: "exclude",
                          pointerEvents: "none",
                        }}
                      />

                      {/* Background layers */}
                      <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-full" />
                      <div className="absolute inset-0 bg-gradient-to-b from-[#b24cff] to-[#ff3fbf] opacity-10 z-0 rounded-full" />

                      {/* Content */}
                      <div className="relative flex items-center justify-center px-4 h-full rounded-full whitespace-nowrap z-10">
                        <p
                          className="text-lg text-[#f9faff]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          Score: {employeeData.summary?.performanceScore || 0}
                          /100
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Key Metrics */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                  <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 hover:opacity-90 transition-opacity">
                    <div className="flex flex-row items-center justify-between mb-4">
                      <h4
                        className="text-sm text-[#c3c8d9]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Total Hours
                      </h4>
                      <Clock className="h-5 w-5 text-[#b24cff]" />
                    </div>
                    <div
                      className="text-3xl font-semibold text-[#f9faff] mb-1"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {employeeData.stats?.totalHours || 0}
                    </div>
                    <p
                      className="text-xs text-[#c3c8d9]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Expected: {employeeData.expectedHours || 0} hrs
                    </p>
                  </div>

                  <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 hover:opacity-90 transition-opacity">
                    <div className="flex flex-row items-center justify-between mb-4">
                      <h4
                        className="text-sm text-[#c3c8d9]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Attendance Rate
                      </h4>
                      <CheckCircle className="h-5 w-5 text-[#5cff71]" />
                    </div>
                    <div
                      className="text-3xl font-semibold text-[#f9faff] mb-1"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {employeeData.stats?.attendanceRate || 0}%
                    </div>
                    <p
                      className="text-xs text-[#c3c8d9]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {employeeData.summary?.totalDays || 0} days present
                    </p>
                  </div>

                  <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 hover:opacity-90 transition-opacity">
                    <div className="flex flex-row items-center justify-between mb-4">
                      <h4
                        className="text-sm text-[#c3c8d9]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Avg Hours/Day
                      </h4>
                      <Target className="h-5 w-5 text-[#2f8cff]" />
                    </div>
                    <div
                      className="text-3xl font-semibold text-[#f9faff] mb-1"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {(employeeData?.stats?.presentDays ?? 0) > 0
                        ? (
                            (employeeData?.stats?.totalHours ?? 0) /
                            (employeeData?.stats?.presentDays ?? 1)
                          ).toFixed(1)
                        : "0.0"}
                    </div>
                    <p
                      className="text-xs text-[#c3c8d9]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Target: 8.0 hrs/day
                    </p>
                  </div>

                  <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 hover:opacity-90 transition-opacity">
                    <div className="flex flex-row items-center justify-between mb-4">
                      <h4
                        className="text-sm text-[#c3c8d9]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Performance Score
                      </h4>
                      <Activity className="h-5 w-5 text-[#b24cff]" />
                    </div>
                    <div
                      className="text-3xl font-semibold text-[#f9faff] mb-1"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {employeeData.summary?.performanceScore || 0}
                    </div>
                    <p
                      className="text-xs text-[#c3c8d9]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Hours: {employeeData.summary?.hoursScore || 0}% •
                      Punctuality: {employeeData.summary?.punctualityScore || 0}
                      %
                    </p>
                  </div>
                </div>

                {/* Attendance Breakdown */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                    <h3
                      className="text-lg text-[#f9faff] mb-4"
                      style={{
                        fontFamily: "'Aeonik', sans-serif",
                        fontWeight: 600,
                      }}
                    >
                      Attendance Breakdown
                    </h3>
                    <div>
                      <ResponsiveContainer width="100%" height={250}>
                        <PieChart>
                          <Pie
                            data={[
                              {
                                name: "On Time",
                                value:
                                  employeeData.attendance?.onTimeArrivals || 0,
                              },
                              {
                                name: "Late",
                                value:
                                  employeeData.attendance?.lateArrivals || 0,
                              },
                              {
                                name: "Early Departure",
                                value:
                                  employeeData.attendance?.earlyDepartures || 0,
                              },
                            ].filter((item) => item.value > 0)}
                            cx="50%"
                            cy="50%"
                            innerRadius={56}
                            outerRadius={82}
                            paddingAngle={3}
                            cornerRadius={8}
                            labelLine={false}
                            label={false}
                            fill="rgba(178,76,255,0.4)"
                            dataKey="value"
                          >
                            {[
                              {
                                name: "On Time",
                                value:
                                  employeeData.attendance?.onTimeArrivals || 0,
                              },
                              {
                                name: "Late",
                                value:
                                  employeeData.attendance?.lateArrivals || 0,
                              },
                              {
                                name: "Early Departure",
                                value:
                                  employeeData.attendance?.earlyDepartures || 0,
                              },
                            ]
                              .filter((item) => item.value > 0)
                              .map((entry, index) => (
                                <Cell
                                  key={`cell-${index}`}
                                  fill={COLORS[index % COLORS.length]}
                                />
                              ))}
                          </Pie>
                          <Tooltip {...chartTooltipProps} />
                          <Legend
                            iconType="circle"
                            wrapperStyle={{
                              color: "rgba(195,200,217,0.78)",
                              fontSize: 11,
                              paddingTop: 10,
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className={chartPanelClass}>
                    <div className={chartGlowClass} />
                    <div className="relative mb-4">
                      <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Daily Hours Trend
                      </h3>
                    </div>
                    <div>
                      {reportLoading ? (
                        <Skeleton className="h-[250px] w-full rounded-xl" />
                      ) : employeeData.charts?.hours?.length > 0 ? (
                        <ResponsiveContainer width="100%" height={250}>
                          <BarChart
                            data={[...(employeeData.charts.hours || [])].sort(
                              (a, b) => {
                                const dateA = new Date(a.date || a.name);
                                const dateB = new Date(b.date || b.name);
                                return dateA.getTime() - dateB.getTime();
                              },
                            )}
                            margin={chartMargin}
                            barGap={4}
                            barCategoryGap="38%"
                          >
                            <CartesianGrid {...chartGridProps} />
                            <XAxis
                              dataKey="name"
                              {...chartAxisProps}
                              angle={-45}
                              textAnchor="end"
                              height={60}
                            />
                            <YAxis {...chartAxisProps} tickFormatter={chartYAxisTickFormatter} width={28} />
                            <Tooltip {...chartTooltipProps} />
                            <Bar
                              dataKey="hours"
                              fill={barFills.hours}
                              radius={barRadius}
                              maxBarSize={barMaxSize}
                            />
                            <Bar
                              dataKey="expected"
                              fill={barFills.expected}
                              radius={barRadius}
                              maxBarSize={barMaxSize}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <ChartEmptyState message="No data available" />
                      )}
                    </div>
                  </div>

                  <div className={chartPanelClass}>
                    <div className={chartGlowClass} />
                    <div className="relative mb-4">
                      <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Weekly Summary
                      </h3>
                    </div>
                    <div>
                      {reportLoading ? (
                        <Skeleton className="h-[250px] w-full rounded-xl" />
                      ) : employeeData.charts?.weeklyHours?.length > 0 ? (
                        <ResponsiveContainer width="100%" height={250}>
                          <AreaChart
                            data={[
                              ...(employeeData.charts.weeklyHours || []),
                            ].sort((a, b) => {
                              if (a.week && b.week) {
                                return a.week.localeCompare(b.week);
                              }
                              return 0;
                            })}
                            margin={chartMargin}
                          >
                            <defs>
                              <ChartAreaGradient id="emp-weekly" color="#2f8cff" />
                            </defs>
                            <CartesianGrid {...chartGridProps} />
                            <XAxis
                              dataKey="week"
                              {...chartAxisProps}
                              fontSize={10}
                              angle={-45}
                              textAnchor="end"
                              height={60}
                            />
                            <YAxis {...chartAxisProps} tickFormatter={chartYAxisTickFormatter} width={28} />
                            <Tooltip {...chartTooltipProps} />
                            <Area
                              type="monotone"
                              dataKey="hours"
                              stroke="rgba(47,140,255,0.82)"
                              strokeWidth={2}
                              fill="url(#emp-weekly-area)"
                              dot={false}
                              activeDot={lineActiveDot("#2f8cff")}
                            />
                            <Line
                              type="monotone"
                              dataKey="expected"
                              stroke="rgba(195,200,217,0.22)"
                              strokeWidth={1.5}
                              strokeLinecap="round"
                              strokeDasharray="4 6"
                              dot={false}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      ) : (
                        <ChartEmptyState message="No data available" />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : reportError ? (
              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-8 text-center">
                <p
                  className="text-sm text-[#c3c8d9]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Could not load employee analytics. Try another period or
                  employee.
                </p>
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
              {reportMode === "attendance" && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <StatCard
                    title="total employees"
                    value={overallData?.totalEmployees ?? 0}
                    icon={imgIcon12}
                    isLoading={statsLoading}
                    customTrendText="Active employees"
                    gradientFrom="from-[#2f8cff]"
                    gradientTo="to-[#76b4ff]"
                    bgBlur1="bg-[rgba(178,76,255,0.4)]"
                    bgBlur2="bg-[rgba(47,140,255,0.4)]"
                  />
                  <StatCard
                    title="present today"
                    value={overallData?.todayStats?.present ?? 0}
                    icon={imgIcon15}
                    isLoading={statsLoading}
                    customTrendText={
                      (overallData?.todayStats?.totalEmployees ?? 0) > 0
                        ? `${Math.round(((overallData?.todayStats?.present ?? 0) / (overallData?.todayStats?.totalEmployees ?? 1)) * 100)}% attendance rate`
                        : "0% attendance rate"
                    }
                    gradientFrom="from-[#b24cff]"
                    gradientTo="to-[#d08cff]"
                    bgBlur1="bg-[rgba(178,76,255,0.4)]"
                    bgBlur2="bg-[rgba(47,140,255,0.4)]"
                  />
                  <StatCard
                    title="Absent today"
                    value={overallData?.todayStats?.absent ?? 0}
                    icon={imgIcon13}
                    isLoading={statsLoading}
                    customTrendText={
                      (overallData?.todayStats?.totalEmployees ?? 0) > 0
                        ? `${Math.round(((overallData?.todayStats?.absent ?? 0) / (overallData?.todayStats?.totalEmployees ?? 1)) * 100)}% absence rate`
                        : "0% absence rate"
                    }
                    gradientFrom="from-[#ff3fbf]"
                    gradientTo="to-[#ff7bd4]"
                    bgBlur1="bg-[rgba(47,140,255,0.4)]"
                    bgBlur2="bg-[rgba(47,140,255,0.4)]"
                  />
                  <StatCard
                    title="active sessions"
                    value={overallData?.activeSessions ?? 0}
                    icon={imgIcon14}
                    isLoading={statsLoading}
                    customTrendText="Currently clocked in"
                    gradientFrom="from-[#8e31d9]"
                    gradientTo="to-[#b24cff]"
                    bgBlur1="bg-[rgba(178,76,255,0.4)]"
                    bgBlur2="bg-[rgba(47,140,255,0.4)]"
                  />
                </div>
              )}

              {reportMode === "hr" && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="relative rounded-[16px] border border-white/[0.05] bg-[rgba(10,16,34,0.42)] p-5">
                    <h4 className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]/80 mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Headcount
                    </h4>
                    <div className="text-[26px] font-semibold leading-none text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {overallData?.totalEmployees ??
                        stats?.totalEmployees ??
                        0}
                    </div>
                    <p className="mt-2 text-[11px] text-[#8a90a3]/70" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Active employees
                    </p>
                  </div>
                  <div className="relative rounded-[16px] border border-white/[0.05] bg-[rgba(10,16,34,0.42)] p-5">
                    <h4 className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]/80 mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Attendance Rate
                    </h4>
                    <div className="text-[26px] font-semibold leading-none text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {isEmployeeView
                        ? (employeeData?.stats?.attendanceRate ?? 0)
                        : (overallData?.attendanceRate ?? 0)}
                      %
                    </div>
                    <p className="mt-2 text-[11px] text-[#8a90a3]/70" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {overallData?.actualPresentDays ?? 0} /{" "}
                      {overallData?.expectedAttendanceDays ?? 0} days
                    </p>
                  </div>
                  <div className="relative rounded-[16px] border border-white/[0.05] bg-[rgba(10,16,34,0.42)] p-5">
                    <h4 className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]/80 mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Absenteeism Rate
                    </h4>
                    <div className="text-[26px] font-semibold leading-none text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {isEmployeeView
                        ? 100 - (employeeData?.stats?.attendanceRate ?? 0)
                        : (overallData?.absenteeismRate ?? 0)}
                      %
                    </div>
                    <p className="mt-2 text-[11px] text-[#8a90a3]/70" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {overallData?.workingDaysInPeriod ?? 0} working days in
                      period
                    </p>
                  </div>
                  <div className="relative rounded-[16px] border border-white/[0.05] bg-[rgba(10,16,34,0.42)] p-5">
                    <h4 className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#8a90a3]/80 mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Late Arrivals
                    </h4>
                    <div className="text-[26px] font-semibold leading-none text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {overallData?.lateArrivals ?? 0}
                    </div>
                    <p className="mt-2 text-[11px] text-[#8a90a3]/70" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      After 9:00 AM
                    </p>
                  </div>
                </div>
              )}

              {reportMode === "payroll" && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                    <h4
                      className="text-sm text-[#c3c8d9] mb-2"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Payable Hours
                    </h4>
                    <div
                      className="text-2xl font-semibold text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {/* {typeof payrollPayableHours === "number"
                        ? payrollPayableHours.toLocaleString()
                        : 0} */}
                      {overallData?.totalPayroll ?? 0}
                    </div>
                    <p
                      className="text-xs text-[#8a90a3]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      From attendance
                    </p>
                  </div>
                  <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                    <h4
                      className="text-sm text-[#c3c8d9] mb-2"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Overtime Hours
                    </h4>
                    <div
                      className="text-2xl font-semibold text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {typeof payrollOvertimeHours === "number"
                        ? payrollOvertimeHours.toLocaleString()
                        : 0}
                    </div>
                    <p
                      className="text-xs text-[#8a90a3]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      From payroll snapshots
                    </p>
                  </div>
                  <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                    <h4
                      className="text-sm text-[#c3c8d9] mb-2"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Deductions
                    </h4>
                    <div
                      className="text-2xl font-semibold text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {typeof payrollDeductions === "number"
                        ? payrollDeductions.toLocaleString()
                        : 0}
                    </div>
                    <p
                      className="text-xs text-[#8a90a3]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Tax/loan/advance/absent
                    </p>
                  </div>
                  <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                    <h4
                      className="text-sm text-[#c3c8d9] mb-2"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Exceptions
                    </h4>
                    <div
                      className="text-2xl font-semibold text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {typeof payrollExceptions === "number"
                        ? payrollExceptions.toLocaleString()
                        : 0}
                    </div>
                    <p
                      className="text-xs text-[#8a90a3]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Need review
                    </p>
                  </div>
                </div>
              )}

              {isEmployeeView && reportMode !== "attendance" && (
                <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-4">
                  <p
                    className="text-sm text-[#c3c8d9]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Employee drill-down is available in Attendance mode. Switch
                    to Attendance to view individual performance.
                  </p>
                </div>
              )}

              {/* Mode Analytics */}
              {overallData ? (
                reportMode === "attendance" ? (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className={chartPanelClass}>
                      <div className={chartGlowClass} />
                      <div className="relative mb-4 flex items-start justify-between gap-4">
                        <div>
                          <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            Daily Attendance Overview
                          </h3>
                          <p className={chartSubtitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            Present vs absent movement for {periodLabel}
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
                      <div>
                        {reportLoading ? (
                          <Skeleton className="h-[280px] w-full rounded-xl" />
                        ) : overallData.chartData?.length > 0 ? (
                          <ResponsiveContainer width="100%" height={chartHeight}>
                            <BarChart
                              data={overallData.chartData}
                              margin={chartMargin}
                              barGap={4}
                              barCategoryGap="42%"
                            >
                              <CartesianGrid {...chartGridProps} />
                              <XAxis
                                dataKey="name"
                                {...chartAxisProps}
                                {...denseChartXAxisProps(overallData.chartData.length)}
                              />
                              <YAxis {...chartAxisProps} tickFormatter={chartYAxisTickFormatter} width={28} />
                              <Tooltip {...chartTooltipProps} />
                              <Bar
                                dataKey="present"
                                fill={barFills.present}
                                name="Present"
                                radius={barRadius}
                                maxBarSize={barMaxSize}
                              />
                              <Bar
                                dataKey="absent"
                                fill={barFills.absent}
                                name="Absent"
                                radius={barRadius}
                                maxBarSize={barMaxSize}
                              />
                            </BarChart>
                          </ResponsiveContainer>
                        ) : (
                          <ChartEmptyState message="No attendance data available for this period" />
                        )}
                      </div>
                    </div>

                    <div className={chartPanelClass}>
                      <div className={chartGlowClass} />
                      <div className="relative mb-4">
                        <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Work Hours Trend
                        </h3>
                        <p className={chartSubtitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Total hours worked for {periodLabel}
                        </p>
                      </div>
                      <div>
                        {reportLoading ? (
                          <Skeleton className="h-[280px] w-full rounded-xl" />
                        ) : payrollTrendData.length > 0 ? (
                          <ResponsiveContainer width="100%" height={chartHeight}>
                            <AreaChart data={payrollTrendData} margin={chartMargin}>
                              <defs>
                                <ChartAreaGradient id="att-hours" color="#b24cff" />
                              </defs>
                              <CartesianGrid {...chartGridProps} />
                              <XAxis
                                dataKey={payrollXAxisKey}
                                {...chartAxisProps}
                                {...denseChartXAxisProps(payrollTrendData.length)}
                              />
                              <YAxis {...chartAxisProps} tickFormatter={chartYAxisTickFormatter} width={28} />
                              <Tooltip {...chartTooltipProps} />
                              <Area
                                type="monotone"
                                dataKey="hours"
                                stroke="rgba(178,76,255,0.82)"
                                strokeWidth={2}
                                fill="url(#att-hours-area)"
                                dot={false}
                                activeDot={lineActiveDot("#b24cff")}
                                name="Total Hours"
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        ) : (
                          <ChartEmptyState message="No trend data available for this period" />
                        )}
                      </div>
                    </div>
                  </div>
                ) : reportMode === "hr" ? (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className={chartPanelClass}>
                      <div className={chartGlowClass} />
                      <div className="relative mb-4">
                        <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Absenteeism Trend
                        </h3>
                        <p className={chartSubtitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Absences recorded across {periodLabel}
                        </p>
                      </div>
                      <div>
                        {reportLoading ? (
                          <Skeleton className="h-[280px] w-full rounded-xl" />
                        ) : overallData.chartData?.length > 0 ? (
                          <ResponsiveContainer width="100%" height={chartHeight}>
                            <BarChart
                              data={overallData.chartData}
                              margin={chartMargin}
                              barCategoryGap="56%"
                            >
                              <CartesianGrid {...chartGridProps} />
                              <XAxis
                                dataKey="name"
                                {...chartAxisProps}
                                {...denseChartXAxisProps(overallData.chartData.length)}
                              />
                              <YAxis {...chartAxisProps} tickFormatter={chartYAxisTickFormatter} width={28} />
                              <Tooltip {...chartTooltipProps} />
                              <Bar
                                dataKey="absent"
                                fill={barFills.absent}
                                name="Absent"
                                radius={barRadius}
                                maxBarSize={barMaxSize}
                              />
                            </BarChart>
                          </ResponsiveContainer>
                        ) : (
                          <ChartEmptyState message="No absenteeism data available for this period" />
                        )}
                      </div>
                    </div>

                    <div className={chartPanelClass}>
                      <div className={chartGlowClass} />
                      <div className="relative mb-4">
                        <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Workforce Utilization
                        </h3>
                        <p className={chartSubtitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Hours logged across {periodLabel}
                        </p>
                      </div>
                      <div>
                        {reportLoading ? (
                          <Skeleton className="h-[280px] w-full rounded-xl" />
                        ) : payrollTrendData.length > 0 ? (
                          <ResponsiveContainer width="100%" height={chartHeight}>
                            <AreaChart data={payrollTrendData} margin={chartMargin}>
                              <defs>
                                <ChartAreaGradient id="hr-utilization" color="#60a5fa" />
                              </defs>
                              <CartesianGrid {...chartGridProps} />
                              <XAxis
                                dataKey="month"
                                {...chartAxisProps}
                                {...denseChartXAxisProps(payrollTrendData.length)}
                              />
                              <YAxis {...chartAxisProps} tickFormatter={chartYAxisTickFormatter} width={28} />
                              <Tooltip {...chartTooltipProps} />
                              <Area
                                type="monotone"
                                dataKey="hours"
                                stroke="rgba(96,165,250,0.85)"
                                strokeWidth={2}
                                fill="url(#hr-utilization-area)"
                                dot={false}
                                activeDot={lineActiveDot("#60a5fa")}
                                name="Hours Logged"
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        ) : (
                          <ChartEmptyState message="No utilization data available for this period" />
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className={chartPanelClass}>
                      <div className={chartGlowClass} />
                      <div className="relative mb-4">
                        <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Payable Hours Trend
                        </h3>
                        <p className={chartSubtitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Payable hours derived from attendance for {periodLabel}
                        </p>
                      </div>
                      <div>
                        {reportLoading ? (
                          <Skeleton className="h-[280px] w-full rounded-xl" />
                        ) : overallData.trendData?.length > 0 ? (
                          <ResponsiveContainer width="100%" height={chartHeight}>
                            <AreaChart data={overallData.trendData} margin={chartMargin}>
                              <defs>
                                <ChartAreaGradient id="pay-hours" color="#b24cff" />
                              </defs>
                              <CartesianGrid {...chartGridProps} />
                              <XAxis
                                dataKey="month"
                                {...chartAxisProps}
                                {...denseChartXAxisProps(overallData.trendData.length)}
                              />
                              <YAxis {...chartAxisProps} tickFormatter={chartYAxisTickFormatter} width={28} />
                              <Tooltip {...chartTooltipProps} />
                              <Area
                                type="monotone"
                                dataKey={payrollTrendKey}
                                stroke="rgba(178,76,255,0.82)"
                                strokeWidth={2}
                                fill="url(#pay-hours-area)"
                                dot={false}
                                activeDot={lineActiveDot("#b24cff")}
                                name="Payable Hours"
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        ) : (
                          <ChartEmptyState message="No payroll trend data available for this period" />
                        )}
                      </div>
                    </div>

                    <div className={chartPanelClass}>
                      <div className={chartGlowClass} />
                      <div className="relative mb-4">
                        <h3 className={chartTitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Payroll Exceptions
                        </h3>
                        <p className={chartSubtitleClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Overtime and deduction exceptions
                        </p>
                      </div>
                      <div>
                        <ResponsiveContainer width="100%" height={chartHeight}>
                          <BarChart
                            data={payrollExceptionChartData}
                            margin={chartMargin}
                            barCategoryGap="56%"
                          >
                            <CartesianGrid {...chartGridProps} />
                            <XAxis dataKey="name" {...chartAxisProps} />
                            <YAxis {...chartAxisProps} tickFormatter={chartYAxisTickFormatter} width={28} />
                            <Tooltip {...chartTooltipProps} />
                            <Bar
                              dataKey="value"
                              fill={barFills.exceptions}
                              radius={barRadius}
                              maxBarSize={barMaxSize}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                )
              ) : (
                <div className="space-y-6">
                  {[...Array(2)].map((_, i) => (
                    <Skeleton
                      key={i}
                      className="h-80 w-full bg-[rgba(8,13,31,0.6)]"
                    />
                  ))}
                </div>
              )}

              {/* Mode Summary Table */}
              {reportLoading ? (
                <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                  <Skeleton className="h-6 w-48 mb-4 bg-[rgba(8,13,31,0.6)]" />
                  <Skeleton className="h-40 w-full bg-[rgba(8,13,31,0.6)]" />
                </div>
              ) : (
                <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3
                        className="text-lg text-[#f9faff]"
                        style={{
                          fontFamily: "'Aeonik', sans-serif",
                          fontWeight: 600,
                        }}
                      >
                        {reportMode === "hr"
                          ? "HR Summary"
                          : reportMode === "attendance"
                            ? "Attendance Summary"
                            : "Payroll Summary"}
                      </h3>
                      <p
                        className="text-sm text-[#c3c8d9]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        {reportMode === "hr"
                          ? "Headcount and compliance snapshot"
                          : reportMode === "attendance"
                            ? "Presence, punctuality, and anomalies"
                            : "Payable hours and exceptions"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] text-[#f9faff]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Export CSV
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] text-[#f9faff]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Export XLSX
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] text-[#f9faff]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Export PDF
                      </Button>
                    </div>
                  </div>
                  <div className="overflow-hidden rounded-lg border border-[rgba(38,52,83,0.5)]">
                    <table className="w-full text-sm">
                      <thead className="bg-[rgba(8,13,31,0.8)] text-[#c3c8d9]">
                        <tr>
                          <th className="px-4 py-3 text-left">Employee</th>
                          {reportMode === "hr" && (
                            <>
                              <th className="px-4 py-3 text-left">
                                Department
                              </th>
                              <th className="px-4 py-3 text-left">Status</th>
                              <th className="px-4 py-3 text-left">Risk</th>
                            </>
                          )}
                          {reportMode === "attendance" && (
                            <>
                              <th className="px-4 py-3 text-left">
                                Present Days
                              </th>
                              <th className="px-4 py-3 text-left">
                                Late Arrivals
                              </th>
                              <th className="px-4 py-3 text-left">Anomalies</th>
                            </>
                          )}
                          {reportMode === "payroll" && (
                            <>
                              <th className="px-4 py-3 text-left">
                                Payable Hours
                              </th>
                              <th className="px-4 py-3 text-left">Overtime</th>
                              <th className="px-4 py-3 text-left">
                                Deductions
                              </th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="text-[#f9faff]">
                        {summaryRows.map((row) => (
                          <tr
                            key={row.id}
                            className="border-t border-[rgba(38,52,83,0.4)] hover:bg-[rgba(14,22,42,0.6)] cursor-pointer"
                            onClick={() => {
                              if (reportMode === "attendance") {
                                setSelectedEmployee(row.id.toString());
                              }
                            }}
                          >
                            <td className="px-4 py-3">{row.name}</td>
                            {reportMode === "hr" && (
                              <>
                                <td className="px-4 py-3">
                                  {row.department}
                                </td>
                                <td className="px-4 py-3 capitalize">
                                  {row.status === "disabled"
                                    ? "Disabled"
                                    : statusLabel(String(row.status || "active"))}
                                </td>
                                <td className="px-4 py-3">{row.risk}</td>
                              </>
                            )}
                            {reportMode === "attendance" && (
                              <>
                                <td className="px-4 py-3">
                                  {row.presentDays}
                                </td>
                                <td className="px-4 py-3">
                                  {row.lateArrivals}
                                </td>
                                <td className="px-4 py-3">{row.anomalies}</td>
                              </>
                            )}
                            {reportMode === "payroll" && (
                              <>
                                <td className="px-4 py-3">
                                  {row.payableHours}
                                </td>
                                <td className="px-4 py-3">{row.overtime}</td>
                                <td className="px-4 py-3">
                                  {row.deductions}
                                </td>
                              </>
                            )}
                          </tr>
                        ))}
                        {summaryRows.length === 0 && (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-4 py-6 text-center text-[#8a90a3]"
                            >
                              No records found for this period.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                  <h3
                    className="text-lg text-[#f9faff] mb-2"
                    style={{
                      fontFamily: "'Aeonik', sans-serif",
                      fontWeight: 600,
                    }}
                  >
                    Compliance & Audit Notes
                  </h3>
                  <p
                    className="text-sm text-[#c3c8d9]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Attendance corrections, approvals, and payroll adjustments
                    must be traceable for audits.
                  </p>
                  <div
                    className="mt-4 space-y-2 text-xs text-[#8a90a3]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    <div>
                      • Manual attendance edits require reason and approver.
                    </div>
                    <div>• Payroll exceptions are flagged until reviewed.</div>
                    <div>
                      • Exported reports include filters, timestamp, and
                      generated by.
                    </div>
                  </div>
                </div>
                <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                  <h3
                    className="text-lg text-[#f9faff] mb-2"
                    style={{
                      fontFamily: "'Aeonik', sans-serif",
                      fontWeight: 600,
                    }}
                  >
                    Drill-Down Guidance
                  </h3>
                  <p
                    className="text-sm text-[#c3c8d9]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Click any row to drill into employee-level history and
                    exceptions.
                  </p>
                  <div
                    className="mt-4 space-y-2 text-xs text-[#8a90a3]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    <div>• HR: Department → employee profile</div>
                    <div>• Attendance: Daily trend → employee record</div>
                    <div>• Payroll: Exception → attendance evidence</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
