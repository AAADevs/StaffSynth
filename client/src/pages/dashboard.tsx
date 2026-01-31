import { useQuery } from "@tanstack/react-query";
import { Bell, ChevronUp, ChevronDown, Users as UsersIcon, Activity as ActivityIcon, Clock as ClockIcon, ArrowLeft, ArrowRight } from "lucide-react";
import { StatCard } from "@/components/stat-card";
import { format } from "date-fns";
import { formatInCompanyTimezone, toCompanyTimezone } from "@/lib/timezone";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { useState, useMemo, useEffect, useRef } from "react";
import type { Employee, AttendanceWithEmployee } from "@shared/schema";
import { SubscriptionStatus } from "@/components/subscription-status";
import { useAuth } from "@/hooks/useAuth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { AttendanceHeatmap } from "@/components/attendance-heatmap";
import { startAttendanceEventSource, stopAttendanceEventSource } from "@/lib/attendance-events";
import { useQueryClient } from "@tanstack/react-query";
import { StatusBadge } from "@/components/attendance/StatusBadge";
import { AttendanceTable } from "@/components/attendance/AttendanceTable";
import { ErrorBoundary } from "@/components/ErrorBoundary";

// Figma asset URLs (exact from Figma design)
const imgIcon1 = "https://www.figma.com/api/mcp/asset/4bcdbaaa-73c9-437c-97a2-2365b26043f7";
const imgIcon2 = "https://www.figma.com/api/mcp/asset/101cdbd6-73e8-498b-bdfb-7f8adab4fd5f";
const imgIcon3 = "https://www.figma.com/api/mcp/asset/28a81487-983b-4967-84c5-43cd9902a058";
const imgIcon4 = "https://www.figma.com/api/mcp/asset/7fcc4439-63d2-4a0e-b75d-d927c1fa6f08";
const imgIcon5 = "https://www.figma.com/api/mcp/asset/ef4e5abb-5592-4f76-8d37-314a3af8e727";
const imgIcon6 = "https://www.figma.com/api/mcp/asset/b1a30b40-3c1c-4e2e-8403-deb942789837";
const imgIcon7 = "https://www.figma.com/api/mcp/asset/188d02b3-ed41-4bf4-b060-4b8d26ac8b8f";
const imgIcon8 = "https://www.figma.com/api/mcp/asset/e8bef659-43ee-4a6d-a60a-b4148b47fa21";
const imgIcon9 = "https://www.figma.com/api/mcp/asset/ddf41df8-6f75-4ba8-996e-7c96c8a67b98";
const imgIcon12 = "https://www.figma.com/api/mcp/asset/2dfe5404-014f-437d-971c-fe28f5321a80";
const imgIcon13 = "https://www.figma.com/api/mcp/asset/5d114014-39be-4fd0-afdc-b8c6178a0621";
const imgIcon14 = "https://www.figma.com/api/mcp/asset/753e7c3a-9197-422a-9ded-05bed1fde08d";
const imgVectorWave = "https://www.figma.com/api/mcp/asset/94665959-f839-46be-b463-d979a4501a42";
const imgIcon15 = "https://www.figma.com/api/mcp/asset/5c34fc2c-fee7-4521-958a-fcf2bf6a305c";
const imgVectorClock1 = "https://www.figma.com/api/mcp/asset/8b640df9-3e5b-45a0-a13b-36d0064ff534";
const imgVectorClock2 = "https://www.figma.com/api/mcp/asset/a1422ae6-e619-4ea7-9baa-29962112bf37";
const imgIcon18 = "https://www.figma.com/api/mcp/asset/73d68a02-78e9-4f29-b3d5-383fdbb76531";
const imgIcon19 = "https://www.figma.com/api/mcp/asset/592014d2-5641-4c98-9fb0-5dbb45152f25";

// Navigation menu items
const menuItems = [
  { title: "HR Management Dashboard", url: "/", icon: imgIcon1 },
  { title: "Employees", url: "/employees", icon: imgIcon2 },
  { title: "Departments", url: "/departments", icon: imgIcon3 },
  { title: "Attendance", url: "/attendance", icon: imgIcon4 },
  { title: "Stats", url: "/stats", icon: imgIcon5 },
  { title: "Reports", url: "/reports", icon: imgIcon5 },
  { title: "Integrations", url: "/integrations", icon: imgIcon7 },
  { title: "Users", url: "/users", icon: imgIcon8 },
  { title: "Settings", url: "/settings", icon: imgIcon9 },
];

// Define the proper type for stats
interface StatsData {
  totalEmployees: number;
  presentToday: number;
  absentToday: number;
  activeSessions: number;
  comparison?: {
    period: string;
    label: string;
    presentToday: number;
    absentToday: number;
    totalEmployees: number;
    activeSessions: number;
  };
}

export default function HrManagementDashboard() {
  const { user } = useAuth();
  const companyTimezone = useCompanyTimezone();
  const [iconErrors, setIconErrors] = useState<Record<string, boolean>>({});
  const [expandedEmployeeId, setExpandedEmployeeId] = useState<number | null>(null);
  // STEP 1: Force employee selection - default to first employee
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | undefined>(undefined);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize] = useState<number>(12);
  const hasInitializedRef = useRef(false);
  
  
  // Fetch company settings for company name and logo
  const { data: companySettings } = useQuery<{ logoUrl?: string; companyName?: string } | null>({
    queryKey: ["/api/settings/company"],
    retry: false,
  });

  const companyLogoUrl = companySettings?.logoUrl
    ? (companySettings.logoUrl.startsWith("http") 
        ? companySettings.logoUrl 
        : companySettings.logoUrl.startsWith("/") 
          ? companySettings.logoUrl 
          : `/uploads/${companySettings.logoUrl}`)
    : null;

  // Check if user is super admin
  const normalizedRole = user?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = normalizedRole === "super_admin" || normalizedRole === "super admin";
  
  // For super admin, use company logo as profile picture if available
  const profileImageUrl = isSuperAdmin && companyLogoUrl 
    ? companyLogoUrl 
    : user?.profileImageUrl;
  const { data: stats, isLoading: statsLoading } = useQuery<StatsData>({
    queryKey: ["/api/stats"],
    // No refetchInterval - updates come via Change Streams SSE
    refetchOnWindowFocus: true, // Keep for safety
  });

  // STEP 2: Fetch attendance data with date range (last 30 days) for selected employee
  const dateRange = useMemo(() => {
    const today = toCompanyTimezone(new Date(), companyTimezone);
    const startDate = new Date(today);
    startDate.setDate(startDate.getDate() - 30);
    return {
      startDate: format(startDate, 'yyyy-MM-dd'),
      endDate: format(today, 'yyyy-MM-dd'),
    };
  }, [companyTimezone]);

  const { data: attendanceData, isLoading: attendanceLoading } = useQuery<{
    records: AttendanceWithEmployee[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>({
    queryKey: ["/api/attendance", currentPage, pageSize, dateRange.startDate, dateRange.endDate],
    queryFn: async () => {
      let url = `/api/attendance?page=${currentPage}&limit=${pageSize}`;
      if (dateRange.startDate && dateRange.endDate) {
        url += `&startDate=${dateRange.startDate}&endDate=${dateRange.endDate}`;
      }
      const res = await apiRequest("GET", url);
      if (!res.ok) throw new Error("Failed to fetch attendance records");
      return await res.json();
    },
    // No refetchInterval - updates come via Change Streams SSE
    refetchOnWindowFocus: true, // Keep for safety
  });

  const { data: employees, isLoading: employeesLoading } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  const { data: employeeAttendanceData, isLoading: employeeAttendanceLoading } = useQuery<{
    records: AttendanceWithEmployee[];
    total: number;
  }>({
    queryKey: ["/api/attendance", "employee", selectedEmployeeId, dateRange.startDate, dateRange.endDate],
    queryFn: async () => {
      if (!selectedEmployeeId) return { records: [], total: 0 };
      let url = `/api/attendance?startDate=${dateRange.startDate}&endDate=${dateRange.endDate}&employeeId=${selectedEmployeeId}`;
      const res = await apiRequest("GET", url);
      if (!res.ok) throw new Error("Failed to fetch attendance records");
      const data = await res.json();
      return {
        records: data.records || [],
        total: data.total || 0,
      };
    },
    enabled: selectedEmployeeId !== undefined,
  });

  // Fetch recent punches for Employee Overview
  const { data: recentPunches = [], isLoading: recentPunchesLoading } = useQuery<AttendanceWithEmployee[]>({
    queryKey: ["/api/attendance/recent", 50],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/attendance/recent?limit=50");
      if (!res.ok) throw new Error("Failed to fetch recent attendance");
      return await res.json();
    },
    refetchOnWindowFocus: true,
  });

  const { data: activeAttendanceData } = useQuery<{
    records: AttendanceWithEmployee[];
  }>({
    queryKey: ["/api/attendance", "active-sessions"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/attendance?activeOnly=true&limit=10000&page=1");
      if (!res.ok) throw new Error("Failed to fetch active sessions");
      return await res.json();
    },
    refetchOnWindowFocus: true,
  });

  const activeEmployeeIds = useMemo(() => {
    const today = format(toCompanyTimezone(new Date(), companyTimezone), "yyyy-MM-dd");
    return new Set(
      (activeAttendanceData?.records || [])
        .filter((r) => (r as any).attendanceStatus === "active" || r.clockOut === null || r.clockOut === undefined)
        .filter((r) => {
          const workDate = (r as any).workDate;
          if (workDate) {
            const dateStr = typeof workDate === "string" ? workDate.slice(0, 10) : format(workDate, "yyyy-MM-dd");
            return dateStr === today;
          }
          if (r.clockIn) {
            const clockInDate = format(toCompanyTimezone(new Date(r.clockIn), companyTimezone), "yyyy-MM-dd");
            return clockInDate === today;
          }
          return false;
        })
        .map((r) => Number(r.employeeId))
    );
  }, [activeAttendanceData, companyTimezone]);

  // Fetch biometric devices to check connection status
  type BiometricDevice = {
    id: number;
    isOnline: boolean;
    isActive: boolean;
  };

  const { data: devices = [] } = useQuery<BiometricDevice[]>({
    queryKey: ["/api/biometric-devices"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/biometric-devices");
      if (!res.ok) {
        if (res.status === 403) return [];
        throw new Error("Failed to fetch devices");
      }
      return await res.json();
    },
    // No refetchInterval - updates come via Change Streams SSE
    refetchOnWindowFocus: true, // Keep for safety
  });

  // Check if primary device (or any active device) is online
  const primaryDevice = devices.find(d => d.isActive) || devices[0];
  const isDeviceOnline = primaryDevice?.isOnline ?? false;

  // Calculate duration between clock in and clock out
  const calculateDuration = (clockIn: Date | string, clockOut: Date | string | null) => {
    if (!clockOut) return null;
    const start = clockIn instanceof Date ? clockIn : new Date(clockIn);
    const end = clockOut instanceof Date ? clockOut : new Date(clockOut);
    const diff = Math.abs(end.getTime() - start.getTime());
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m`;
  };

  // Calculate hours worked (decimal) for half day detection
  const calculateHours = (clockIn: Date | string, clockOut: Date | string | null): number => {
    if (!clockOut) return 0;
    const start = clockIn instanceof Date ? clockIn : new Date(clockIn);
    const end = clockOut instanceof Date ? clockOut : new Date(clockOut);
    const diff = Math.abs(end.getTime() - start.getTime());
    return diff / (1000 * 60 * 60); // Return hours as decimal number
  };

  // Calculate trends
  const calculateTrend = (current: number, previous: number) => {
    if (previous === 0) {
      return current > 0 ? { value: "+0%", up: true } : { value: "0%", up: false };
    }
    const change = ((current - previous) / previous) * 100;
    return {
      value: `${change >= 0 ? "+" : ""}${change.toFixed(0)}%`,
      up: change >= 0,
    };
  };

  const employeeRecentMap = new Map<number, AttendanceWithEmployee>();
  recentPunches.forEach((record) => {
    const existing = employeeRecentMap.get(record.employeeId);
    const recordTime = new Date(record.clockOut || record.clockIn || (record as any).workDate || 0).getTime();
    const existingTime = existing
      ? new Date(existing.clockOut || existing.clockIn || (existing as any).workDate || 0).getTime()
      : 0;
    if (!existing || recordTime > existingTime) {
      employeeRecentMap.set(record.employeeId, record);
    }
  });

  const employeesWithRecentPunches = (employees || [])
    .map((employee) => {
      const recentPunch = employeeRecentMap.get(employee.id) || null;
      const punchTime = recentPunch?.clockOut || recentPunch?.clockIn || (recentPunch as any)?.workDate || null;
      const punchTimeValue = punchTime ? new Date(punchTime).getTime() : 0;
      return { ...employee, recentPunch, punchTimeValue };
    })
    .sort((a, b) => b.punchTimeValue - a.punchTimeValue);

  // STEP 1: Force employee selection - default to first employee from employees list
  useEffect(() => {
    if (employees && employees.length > 0 && selectedEmployeeId === undefined) {
      const firstEmployeeId = employees[0].id;
      setSelectedEmployeeId(firstEmployeeId);
      setExpandedEmployeeId(firstEmployeeId);
    }
  }, [employees, selectedEmployeeId]);

  // Auto-expand first employee's heatmap on initial load only (most recent punch)
  useEffect(() => {
    if (employeesWithRecentPunches.length > 0 && !hasInitializedRef.current) {
      const firstEmployeeId = employeesWithRecentPunches[0].id;
      setExpandedEmployeeId(firstEmployeeId);
      // STEP 1: Also set selectedEmployeeId if not already set
      if (selectedEmployeeId === undefined) {
        setSelectedEmployeeId(firstEmployeeId);
      }
      hasInitializedRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeesWithRecentPunches.length, selectedEmployeeId]);

  const statsCards = [
    {
      title: "total employees",
      value: stats?.totalEmployees ?? 0,
      icon: imgIcon12,
      trend: stats?.comparison 
        ? calculateTrend(stats.totalEmployees, stats.comparison.totalEmployees)
        : { value: "+0%", up: true },
      gradientFrom: "from-[#2f8cff]",
      gradientTo: "to-[#76b4ff]",
      bgBlur1: "bg-[rgba(178,76,255,0.4)]",
      bgBlur2: "bg-[rgba(47,140,255,0.4)]",
    },
    {
      title: "present today",
      value: stats?.presentToday ?? 0,
      icon: imgIcon15,
      trend: stats?.comparison
        ? calculateTrend(stats.presentToday, stats.comparison.presentToday)
        : { value: "0%", up: false },
      gradientFrom: "from-[#b24cff]",
      gradientTo: "to-[#d08cff]",
      bgBlur1: "bg-[rgba(178,76,255,0.4)]",
      bgBlur2: "bg-[rgba(47,140,255,0.4)]",
    },
    {
      title: "Absent today",
      value: stats?.absentToday ?? 0,
      icon: imgIcon13,
      trend: stats?.comparison
        ? calculateTrend(stats.absentToday, stats.comparison.absentToday)
        : { value: "0%", up: false },
      gradientFrom: "from-[#ff3fbf]",
      gradientTo: "to-[#ff7bd4]",
      bgBlur1: "bg-[rgba(47,140,255,0.4)]",
      bgBlur2: "bg-[rgba(47,140,255,0.4)]",
    },
    {
      title: "active sessions",
      value: stats?.activeSessions ?? 0,
      icon: imgIcon14,
      trend: { value: "0%", up: false },
      gradientFrom: "from-[#8e31d9]",
      gradientTo: "to-[#b24cff]",
      bgBlur1: "bg-[rgba(178,76,255,0.4)]",
      bgBlur2: "bg-[rgba(47,140,255,0.4)]",
    },
  ];

  return (
    <div className="h-full w-full bg-[#050814] flex flex-col overflow-hidden">
      {/* Background gradient blurs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute bg-[rgba(47,140,255,0.2)] blur-[120px] rounded-full w-[384px] h-[384px] -left-48 top-60" />
        <div className="absolute bg-[rgba(178,76,255,0.2)] blur-[120px] rounded-full w-[384px] h-[384px] right-48 top-80" />
        <div className="absolute bg-[rgba(255,63,191,0.1)] blur-[150px] rounded-full w-[600px] h-[600px] left-1/4 top-44" />
      </div>

      {/* Dashboard Content */}
      <div className="flex-1 flex flex-col overflow-hidden relative z-10">
        {/* Header */}
        <div className="relative h-[88px] border-b border-[rgba(38,52,83,0.3)] bg-[rgba(8,13,31,0.9)] backdrop-blur-sm flex-shrink-0 z-20">
          <div className="absolute inset-0 bg-gradient-to-r from-[rgba(47,140,255,0.05)] to-[rgba(178,76,255,0.05)]" />
          <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#2f8cff] to-transparent opacity-60" />
          <div className="relative flex items-center justify-between h-full px-8">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl font-medium text-[#f9faff] tracking-tight" style={{ fontFamily: "'Aeonik'" }}>
                HR Management Dashboard
              </h1>
              <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
                Real-time overview of your attendance system
              </p>
            </div>
            <div className="flex items-center gap-3">
              {/* Live Data Badge */}
              <div 
                className={`relative flex items-center gap-2 px-3 py-1.5 rounded-full bg-transparent ${
                  isDeviceOnline 
                    ? 'shadow-[inset_0_0_10px_rgba(196,255,208,0.1)]' 
                    : 'shadow-[inset_0_0_10px_rgba(239,68,68,0.1)]'
                }`}
              >
                {/* -45 degree static light sweep on border only */}
                <div 
                  className="absolute inset-0 rounded-full"
                  style={{
                    padding: '1px',
                    background: isDeviceOnline
                      ? 'linear-gradient(-45deg, rgba(196,255,208,0.4) 0%, rgba(196,255,208,0.15) 25%, rgba(196,255,208,0.05) 50%, rgba(196,255,208,0.15) 75%, rgba(196,255,208,0.4) 100%)'
                      : 'linear-gradient(-45deg, rgba(239,68,68,0.4) 0%, rgba(239,68,68,0.15) 25%, rgba(239,68,68,0.05) 50%, rgba(239,68,68,0.15) 75%, rgba(239,68,68,0.4) 100%)',
                    WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                    WebkitMaskComposite: 'xor',
                    mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                    maskComposite: 'exclude',
                    pointerEvents: 'none'
                  }}
                />
                <div 
                  className={`relative z-10 w-2 h-2 rounded-full ${
                    isDeviceOnline 
                      ? 'bg-green-400 shadow-[0px_0px_8px_0px_rgba(34,197,94,0.8)]' 
                      : 'bg-red-400 shadow-[0px_0px_8px_0px_rgba(239,68,68,0.8)]'
                  }`}
                />
                <span 
                  className={`relative z-10 text-xs ${
                    isDeviceOnline ? 'text-[#c4ffd0]' : 'text-[#fca5a5]'
                  }`}
                  style={{ fontFamily: "'Aeonik'" }}
                >
                  Live Data
                </span>
              </div>
              {/* Notification Icon */}
              <button className="w-9 h-9 rounded-[10px] bg-transparent flex items-center justify-center hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] relative">
                {/* -45 degree static light sweep on border only */}
                <div 
                  className="absolute inset-0 rounded-[10px]"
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
                <Bell className="w-4 h-4 text-[#c3c8d9] relative z-10" />
              </button>
              {/* User Info */}
              {user && (
                <div className="flex items-center gap-3">
                  <div className="text-right hidden sm:block min-w-0">
                    {companySettings?.companyName && (
                      <p 
                        className="text-sm font-medium truncate mb-0 text-[#f9faff]" 
                        data-testid="text-company-name"
                        style={{ fontFamily: "'Aeonik', sans-serif", lineHeight: '1.5' }}
                      >
                        {companySettings.companyName}
                      </p>
                    )}
                    <p className="text-[12px] truncate mb-0 text-[#f9faff]" data-testid="text-user-name" style={{ fontFamily: "'Aeonik', sans-serif", lineHeight: '1.5' }}>
                      {user.firstName} {user.lastName}
                    </p>
                    <p className="text-xs text-muted-foreground capitalize truncate mb-0" data-testid="text-user-role" style={{ fontFamily: "'Aeonik', sans-serif", lineHeight: '1.5' }}>
                      {user.role || "User"}
                    </p>
                  </div>
                  <div className="relative">
                    <Avatar className="relative w-10 h-10 border-2 border-[rgba(47,140,255,0.3)]">
                      {profileImageUrl ? (
                        <AvatarImage
                          src={profileImageUrl.startsWith("data:") || profileImageUrl.startsWith("http") 
                            ? profileImageUrl 
                            : profileImageUrl.startsWith("/uploads/") 
                              ? profileImageUrl 
                              : profileImageUrl.startsWith("/") 
                                ? profileImageUrl 
                                : `/uploads/${profileImageUrl}`}
                          alt={isSuperAdmin && companyLogoUrl ? "Company logo" : `${user.firstName} ${user.lastName}`}
                          className="object-cover"
                          onError={(e) => {
                            const target = e.target as HTMLImageElement;
                            target.style.display = 'none';
                          }}
                        />
                      ) : (
                        <AvatarFallback className="bg-gradient-to-b from-[#2f8cff] to-[#b24cff] text-white text-xs font-medium" style={{ fontFamily: "'Aeonik'" }}>
                          {user.firstName?.[0]?.toUpperCase() || ""}
                          {user.lastName?.[0]?.toUpperCase() || ""}
                        </AvatarFallback>
                      )}
                    </Avatar>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 overflow-auto relative z-10 min-h-0">
          <div className="relative w-full h-full">
            {/* Stats Cards Row */}
            <div className="absolute flex gap-4 left-8 top-8">
              {statsCards.map((stat, index) => (
                <div key={index} className="w-[190px]">
                  <StatCard
                    title={stat.title as "total employees" | "present today" | "Absent today" | "active sessions"}
                    value={stat.value}
                    icon={stat.icon}
                    vectorWaveIcon={stat.title === "active sessions" ? imgVectorWave : undefined}
                    isLoading={statsLoading}
                    trend={stat.trend}
                    gradientFrom={stat.gradientFrom}
                    gradientTo={stat.gradientTo}
                    bgBlur1={stat.bgBlur1}
                    bgBlur2={stat.bgBlur2}
                  />
                </div>
              ))}
            </div>

            {/* Right: Subscription Status and Employee Overview */}
            <div className="absolute left-[976px] top-8 w-[380px] flex flex-col gap-4">
              {/* Subscription Status */}
              <div className="relative min-h-[336px] rounded-2xl overflow-visible bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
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
                <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0" />
                <div className="absolute inset-0">
                  <div className="absolute bg-[rgba(178,76,255,0.2)] blur-[100px] w-[256px] h-[256px] rounded-full left-20 top-36" />
                  <div className="absolute bg-[rgba(47,140,255,0.2)] blur-[100px] w-[256px] h-[256px] rounded-full left-0 -top-6" />
                </div>
                <div className="relative z-10">
                  <SubscriptionStatus />
                </div>
              </div>

              {/* Employee Overview */}
              <div 
                className="relative rounded-2xl bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] transition-all duration-300 min-h-[592px]"
                style={{
                  maxHeight: 'none',
                  overflow: 'visible',
                }}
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
                <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0" />
                <div className="absolute inset-0">
                  <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] w-[93px] h-[93px] rounded-lg -left-2 top-26" />
                  <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] w-[93px] h-[93px] rounded-lg right-16 top-72" />
                  <div className="absolute bg-[rgba(255,63,191,0.15)] blur-[80px] w-[192px] h-[192px] rounded-full right-12 top-0" />
                  <div className="absolute bg-[rgba(255,63,191,0.15)] blur-[80px] w-[317px] h-[317px] rounded-full -left-14 bottom-0" />
                </div>
                <div className="relative p-6 flex flex-col gap-4 z-10">
                  {/* Header */}
                  <div className="flex flex-col gap-0 flex-shrink-0">
                    <div className="flex items-start gap-2.5">
                      <div className="relative w-10 h-10 rounded-[10px] shadow-lg">
                        {/* Glow effect behind the button */}
                        <div className="absolute inset-0 bg-gradient-to-b from-[rgba(255,63,191,0.4)] to-[rgba(178,76,255,0.4)] blur-lg opacity-60 rounded-[10px] -z-10" />
                        <div className="absolute inset-0.5 bg-[#050814] rounded-[10px] flex items-center justify-center">
                          <div className="relative w-5 h-5">
                            {!iconErrors["employeeOverview"] ? (
                              <div className="absolute inset-[-71.67%_-75.83%]">
                                <img
                                  src={imgIcon18}
                                  alt="Employee overview icon"
                                  className="block max-w-none w-full h-full"
                                  onError={() => setIconErrors((prev) => ({ ...prev, employeeOverview: true }))}
                                />
                              </div>
                            ) : (
                              <UsersIcon className="w-5 h-5 text-[#f9faff]" />
                            )}
                          </div>
                        </div>
                        <div className="absolute inset-0 bg-gradient-to-b from-[rgba(255,63,191,0.2)] to-[rgba(178,76,255,0.2)] blur-md opacity-40 rounded-[10px]" />
                      </div>
                      <div className="flex flex-col">
                        <p 
                          className="text-base font-medium text-[#f9faff] leading-snug" 
                          style={{ 
                            fontFamily: "'Aeonik'"
                          }}
                        >
                          Employee overview
                        </p>
                        <p
                          className="text-[#76B4FF] text-[12px] leading-normal -mt-0"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          Click the employee name to show heatmap.
                        </p>
                      </div>
                    </div>
                  </div>
                  {/* Employee List - Expandable, scrollable */}
                  {employeesLoading || recentPunchesLoading ? (
                    <div className="space-y-3 flex-1 overflow-y-auto pr-2 employee-overview-scrollbar">
                      {[...Array(3)].map((_, i) => (
                        <Skeleton key={i} className="h-16 w-full rounded-lg" style={{ fontFamily: "'Aeonik'" }} />
                      ))}
                    </div>
                  ) : employeesWithRecentPunches.length > 0 ? (
                    <div className="flex-1 overflow-y-auto space-y-3 pr-2 employee-overview-scrollbar min-h-0">
                      {employeesWithRecentPunches.map((employee) => {
                        const punchRecord = employee.recentPunch;
                        const punchTime = punchRecord?.clockOut || punchRecord?.clockIn || null;
                        const punchDate = punchTime ? new Date(punchTime) : null;
                        const lastClockOutDate = punchRecord?.clockOut ? new Date(punchRecord.clockOut) : null;
                        const todayLabel = `Today, ${format(toCompanyTimezone(new Date(), companyTimezone), "MMM dd, yyyy")}`;
                        const inactiveLabel = lastClockOutDate
                          ? `Last active ${format(lastClockOutDate, "MMM dd, yyyy")}`
                          : "No recent activity";
                        const isExpanded = expandedEmployeeId === employee.id;
                        const isActive = activeEmployeeIds.has(employee.id);
                        
                        return (
                          <div key={employee.id} className="space-y-3">
                            <div
                              className="bg-[rgba(8,13,31,0.4)] border border-[rgba(38,52,83,0.3)] rounded-lg p-2.5 flex items-center justify-between shadow-lg"
                            >
                              <div className="flex items-center gap-2.5">
                                <div className="w-10 h-10 rounded-full bg-white overflow-hidden">
                                  {employee.photoUrl ? (
                                    <img
                                      src={employee.photoUrl.startsWith("data:") || employee.photoUrl.startsWith("http") 
                                        ? employee.photoUrl 
                                        : employee.photoUrl.startsWith("/") 
                                          ? employee.photoUrl 
                                          : `/uploads/${employee.photoUrl}`}
                                      alt={`${employee.firstName} ${employee.lastName}`}
                                      className="w-full h-full object-cover"
                                      onError={(e) => {
                                        const target = e.target as HTMLImageElement;
                                        target.style.display = 'none';
                                        // Show fallback by hiding the image
                                      }}
                                    />
                                  ) : (
                                    <div className="w-full h-full bg-gradient-to-br from-green-400 to-green-600 flex items-center justify-center text-white font-semibold text-sm" style={{ fontFamily: "'Aeonik'" }}>
                                      {employee.firstName[0]}{employee.lastName[0]}
                                    </div>
                                  )}
                                </div>
                                <div>
                                  <p 
                                    className="text-base text-[#f9faff] cursor-pointer hover:opacity-80 transition-opacity relative z-10" 
                                    style={{ fontFamily: "'Aeonik'", pointerEvents: 'auto' }}
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      const newValue = expandedEmployeeId === employee.id ? null : employee.id;
                                      setExpandedEmployeeId(newValue);
                                    }}
                                  >
                                    {employee.firstName} {employee.lastName}
                                  </p>
                                  <p className="text-sm text-[#8a90a3]" style={{ fontFamily: "'Aeonik'" }}>
                                    {isActive ? todayLabel : inactiveLabel}
                                  </p>
                                </div>
                              </div>
                              <div className="relative inline-block">
                                <div className="absolute inset-0 bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] rounded-full" />
                                <div
                                  className="absolute inset-0 rounded-full"
                                  style={{
                                    padding: '1px',
                                    background: 'linear-gradient(-45deg, rgba(92,255,113,0.4) 0%, rgba(92,255,113,0.15) 25%, rgba(92,255,113,0.05) 50%, rgba(92,255,113,0.15) 75%, rgba(92,255,113,0.4) 100%)',
                                    WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                    WebkitMaskComposite: 'xor',
                                    mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                    maskComposite: 'exclude',
                                    pointerEvents: 'none'
                                  }}
                                />
                                <div
                                  className={`relative px-4 py-1.5 rounded-full z-10 ${
                                    isActive ? "bg-[rgba(92,255,113,0.2)]" : "bg-[rgba(255,191,36,0.2)]"
                                  }`}
                                >
                                  <p
                                    className={`text-xs ${isActive ? "text-[#c4ffd0]" : "text-[#fbbf24]"}`}
                                    style={{ fontFamily: "'Aeonik'" }}
                                  >
                                    {isActive ? "Active" : "Inactive"}
                                  </p>
                                </div>
                              </div>
                            </div>
                            {/* Heatmap - Slides from bottom of this employee's card */}
                            <div 
                              className="transition-all duration-300 ease-in-out overflow-hidden"
                              style={{
                                maxHeight: isExpanded ? '600px' : '0',
                                opacity: isExpanded ? 1 : 0,
                                marginTop: isExpanded ? '0' : '0',
                              }}
                            >
                              {isExpanded && employee.id && (
                                <AttendanceHeatmap 
                                  variant="employee"
                                  employeeId={employee.id}
                                  rows={5}
                                  columns={6}
                                  cellSize={38}
                                  gap={8}
                                  range="month"
                                  className="w-full"
                                />
                              )}
                              {/* STEP 5: Also render heatmap for selectedEmployeeId if different from expanded */}
                              {selectedEmployeeId && selectedEmployeeId === employee.id && !isExpanded && (
                                <AttendanceHeatmap 
                                  variant="employee"
                                  employeeId={selectedEmployeeId}
                                  rows={5}
                                  columns={6}
                                  cellSize={38}
                                  gap={8}
                                  range="month"
                                  className="w-full"
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    // STEP 4: Show empty state ONLY if employees exist but no attendance data
                    <div className="flex flex-col items-center justify-center flex-1">
                      {employeeAttendanceLoading ? (
                        <div className="space-y-3">
                          <Skeleton className="h-16 w-full rounded-lg" style={{ fontFamily: "'Aeonik'" }} />
                        </div>
                      ) : employeeAttendanceData && employeeAttendanceData.records.length === 0 && selectedEmployeeId ? (
                        <div className="flex flex-col items-center justify-center">
                          <div className="relative w-16 h-16 mb-4">
                            <div className="absolute inset-0 bg-[rgba(255,63,191,0.2)] blur-lg rounded-full" />
                            <div className="relative w-full h-full flex items-center justify-center">
                              <ActivityIcon className="w-8 h-8 text-[#ff7bd4]" />
                            </div>
                          </div>
                          <p className="text-sm text-[#8a90a3] text-center" style={{ fontFamily: "'Aeonik'" }}>
                            No attendance data available
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center">
                          <div className="relative w-16 h-16 mb-4">
                            <div className="absolute inset-0 bg-[rgba(255,63,191,0.2)] blur-lg rounded-full" />
                            <div className="relative w-full h-full flex items-center justify-center">
                              {!iconErrors["noEmployees"] ? (
                                <img
                                  src={imgIcon19}
                                  alt="No employees icon"
                                  className="w-8 h-8"
                                  onError={() => setIconErrors((prev) => ({ ...prev, noEmployees: true }))}
                                />
                              ) : (
                                <ActivityIcon className="w-8 h-8 text-[#ff7bd4]" />
                              )}
                            </div>
                          </div>
                          <p className="text-sm text-[#8a90a3] text-center" style={{ fontFamily: "'Aeonik'" }}>
                            {employees && employees.length === 0 ? "Add more employees to see them here" : "No active sessions"}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Main Content Grid */}
            <div className="absolute left-8 top-[236px] flex gap-6">
              {/* Left: Recent Clock-Ins Table */}
              <div className="relative w-[920px] rounded-[16px] overflow-hidden bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex flex-col" style={{ fontFamily: "'Aeonik'" }}>
                <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0" />
                <div className="absolute inset-0">
                  <div className="absolute bg-[rgba(178,76,255,0.4)] blur-[100px] w-[137px] h-[137px] rounded-lg -left-[19px] top-[55.5px]" />
                  <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] w-[295px] h-[92px] rounded-lg left-[507px] -top-[54px]" />
                </div>
                {/* -45 degree static light sweep on border only */}
                <div
                  className="absolute inset-0 rounded-[16px] z-[1]"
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
                {/* Unified Attendance Table */}
                <div className="relative flex-1 min-h-0 flex flex-col z-10">
                  <ErrorBoundary>
                    <AttendanceTable
                      records={attendanceData?.records || []}
                      isLoading={attendanceLoading}
                      variant="dashboard"
                    />
                  </ErrorBoundary>
                  
                  {/* Pagination */}
                  {attendanceData && attendanceData.total > 0 && (
                    <div className="mt-4 flex items-center justify-between flex-wrap gap-4 pb-[24px] px-4 relative z-10 flex-shrink-0">
                      {/* Showing records text */}
                      <p 
                        className="text-[11px] leading-[32.5px] text-[#c3c8d9]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Showing {((currentPage - 1) * pageSize) + 1}-{Math.min(currentPage * pageSize, attendanceData.total)} of {attendanceData.total} records
                      </p>
                      
                      {/* Pagination Controls - Only show if more than 1 page */}
                      {attendanceData.totalPages > 1 && (
                        <div className="flex items-center gap-2">
                          {/* Previous Button */}
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              if (currentPage > 1) {
                                setCurrentPage(currentPage - 1);
                              }
                            }}
                            disabled={currentPage === 1}
                            className="flex items-center gap-1 px-3 py-1 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer hover:opacity-80 transition-opacity"
                          >
                            <ArrowLeft className="h-4 w-4 text-[#8a90a3]" />
                            <p 
                              className="text-[11px] leading-[32.5px] text-[#8a90a3]"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                            >
                              Previous
                            </p>
                          </button>
                          
                          {/* Page Numbers */}
                          <div className="flex items-center gap-2">
                            {Array.from({ length: Math.min(5, attendanceData.totalPages) }, (_, i) => {
                              let pageNum: number;
                              if (attendanceData.totalPages <= 5) {
                                pageNum = i + 1;
                              } else if (currentPage <= 3) {
                                pageNum = i + 1;
                              } else if (currentPage >= attendanceData.totalPages - 2) {
                                pageNum = attendanceData.totalPages - 4 + i;
                              } else {
                                pageNum = currentPage - 2 + i;
                              }
                              const isActive = currentPage === pageNum;
                              return (
                                <button
                                  key={pageNum}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    setCurrentPage(pageNum);
                                  }}
                                  className={`relative w-[26px] h-[26px] rounded-[8px] flex items-center justify-center transition-all overflow-hidden ${
                                    isActive 
                                      ? 'cursor-default' 
                                      : 'cursor-pointer hover:opacity-80'
                                  }`}
                                >
                                  {/* Liquid-button border effect */}
                                  <div 
                                    className="absolute inset-0 z-0 rounded-[8px]"
                                    style={{
                                      padding: '1px',
                                      background: isActive
                                        ? 'linear-gradient(-45deg, rgba(178,76,255,0.4) 0%, rgba(255,63,191,0.15) 25%, rgba(178,76,255,0.05) 50%, rgba(255,63,191,0.15) 75%, rgba(178,76,255,0.4) 100%)'
                                        : 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                                      WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                      WebkitMaskComposite: 'xor',
                                      mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                      maskComposite: 'exclude',
                                      pointerEvents: 'none'
                                    }}
                                  />
                                  
                                  {/* Background layer */}
                                  <div 
                                    className="absolute inset-[1px] rounded-[8px] z-0"
                                    style={{
                                      background: isActive
                                        ? 'linear-gradient(to bottom, rgba(178,76,255,0.1), rgba(255,63,191,0.1))'
                                        : 'rgba(16,23,43,0.8)'
                                    }}
                                  />
                                  
                                  <p 
                                    className={`text-[16px] leading-[22px] relative z-10 ${
                                      isActive ? 'text-[#c3c8d9]' : 'text-[#c3c8d9]'
                                    }`}
                                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                                  >
                                    {pageNum}
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                          
                          {/* Next Button */}
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              if (currentPage < attendanceData.totalPages) {
                                setCurrentPage(currentPage + 1);
                              }
                            }}
                            disabled={currentPage >= attendanceData.totalPages}
                            className="flex items-center gap-1 px-3 py-1 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer hover:opacity-80 transition-opacity"
                          >
                            <p 
                              className="text-[11px] leading-[32.5px] text-[#c3c8d9]"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                            >
                              Next
                            </p>
                            <ArrowRight className="h-4 w-4 text-[#c3c8d9]" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
