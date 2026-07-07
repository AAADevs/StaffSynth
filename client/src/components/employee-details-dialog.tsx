import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { 
  Calendar, 
  Clock, 
  CheckCircle, 
  XCircle, 
  TrendingUp,
  Mail,
  Phone,
  Building,
  User,
  CalendarDays,
  DollarSign,
  Stethoscope,
  Car
} from "lucide-react";
import type { EmployeeWithDepartment, AttendanceRecord } from "@/types";
import { format, startOfMonth, startOfYear, differenceInDays, differenceInHours, differenceInMinutes } from "date-fns";
import { formatInCompanyTimezone } from "@/lib/timezone";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { Link } from "wouter";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  filterRecordsBeforeInactiveDate,
  resolveInactiveDateKey,
} from "@/lib/employee-inactive";
import {
  getEmployeeStatusBadgeStyles,
  getEmployeeStatusLabel,
} from "@/lib/employee-status-styles";

interface EmployeeDetailsDialogProps {
  employee: EmployeeWithDepartment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface AttendanceStats {
  totalDays: number;
  presentDays: number;
  absentDays: number;
  totalHours: number;
  averageHoursPerDay: number;
  attendanceRate: number;
  records: AttendanceRecord[];
}

export function EmployeeDetailsDialog({
  employee,
  open,
  onOpenChange,
}: EmployeeDetailsDialogProps) {
  const companyTimezone = useCompanyTimezone();
  const [activeTab, setActiveTab] = useState<"month" | "year" | "joining">("month");

  // Get current date info
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const joiningDate = employee?.createdAt ? new Date(employee.createdAt) : null;
  const inactiveDateKey = useMemo(
    () => resolveInactiveDateKey(employee, companyTimezone),
    [employee, companyTimezone],
  );
  const inactiveDate = inactiveDateKey ? new Date(`${inactiveDateKey}T23:59:59`) : null;

  // STEP 4: Normalize attendance records array
  const normalizeRecords = (data: unknown): AttendanceRecord[] => {
    if (Array.isArray(data)) {
      return data.filter((r): r is AttendanceRecord =>
        r !== null &&
        r !== undefined &&
        typeof r === 'object' &&
        'employeeId' in r &&
        r.employeeId !== null &&
        r.employeeId !== undefined &&
        'workDate' in r &&
        r.workDate !== null &&
        r.workDate !== undefined
      );
    }
    if (data && typeof data === 'object' && 'records' in data && Array.isArray((data as any).records)) {
      return normalizeRecords((data as any).records);
    }
    return [];
  };

  // Fetch attendance records based on active tab
  const { data: attendanceRecords, isLoading } = useQuery<AttendanceRecord[]>({
    queryKey: ["/api/attendance", employee?.id, activeTab, currentMonth, currentYear],
    queryFn: async () => {
      if (!employee?.id) return [];

      let url = `/api/attendance?employeeId=${employee.id}`;
      
      if (activeTab === "month") {
        url += `&month=${currentMonth}&year=${currentYear}`;
      } else if (activeTab === "year") {
        // For year, we need to get all records and filter by year on client side
        // since backend requires both month and year
        url = `/api/attendance?employeeId=${employee.id}`;
      }
      // For "joining", we get all records and filter by joining date

      const response = await fetch(url);
      if (!response.ok) throw new Error("Failed to fetch attendance");
      let records = await response.json();
      
      // STEP 4: Normalize records array
      records = normalizeRecords(records);
      
      // Filter by year if needed
      if (activeTab === "year") {
        records = records.filter((r: AttendanceRecord) => {
          if (!r.clockIn) return false;
          const recordDate = new Date(r.clockIn);
          return recordDate.getFullYear() === currentYear;
        });
      }
      
      // Filter by joining date if needed
      if (activeTab === "joining" && joiningDate) {
        records = records.filter((r: AttendanceRecord) => {
          if (!r.clockIn) return false;
          const recordDate = new Date(r.clockIn);
          return recordDate >= joiningDate;
        });
      }
      
      return filterRecordsBeforeInactiveDate(records, inactiveDateKey);
    },
    enabled: !!employee?.id && open,
  });

  // STEP 4: Safe records array
  const safeRecords = useMemo(() => {
    return normalizeRecords(attendanceRecords);
  }, [attendanceRecords]);

  // Calculate statistics
  const stats = useMemo<AttendanceStats>(() => {
    if (!safeRecords || safeRecords.length === 0 || !employee) {
      return {
        totalDays: 0,
        presentDays: 0,
        absentDays: 0,
        totalHours: 0,
        averageHoursPerDay: 0,
        attendanceRate: 0,
        records: [],
      };
    }

    let startDate: Date;
    let endDate: Date = now;

    if (activeTab === "month") {
      startDate = startOfMonth(new Date(currentYear, currentMonth));
      endDate = new Date(currentYear, currentMonth + 1, 0);
      if (inactiveDate && endDate > inactiveDate) {
        endDate = inactiveDate;
      }
    } else if (activeTab === "year") {
      startDate = startOfYear(new Date(currentYear, 0));
      endDate = new Date(currentYear, 11, 31);
      if (inactiveDate && endDate > inactiveDate) {
        endDate = inactiveDate;
      }
    } else {
      // Joining date
      startDate = joiningDate || (employee.createdAt ? new Date(employee.createdAt) : new Date());
      endDate = inactiveDate ?? now;
    }

    const totalDays = differenceInDays(endDate, startDate) + 1;
    
    // Group records by date
    const recordsByDate = new Map<string, AttendanceRecord[]>();
    safeRecords.forEach((record) => {
      if (!record.clockIn) return;
      const dateKey = formatInCompanyTimezone(new Date(record.clockIn), "yyyy-MM-dd", companyTimezone);
      if (!recordsByDate.has(dateKey)) {
        recordsByDate.set(dateKey, []);
      }
      recordsByDate.get(dateKey)!.push(record);
    });

    const presentDays = recordsByDate.size;
    const absentDays = Math.max(0, totalDays - presentDays);

    // Calculate total hours
    let totalHours = 0;
    safeRecords.forEach((record) => {
      if (record.clockOut && record.clockIn) {
        const clockIn = new Date(record.clockIn);
        const clockOut = new Date(record.clockOut);
        const hours = differenceInHours(clockOut, clockIn);
        const minutes = differenceInMinutes(clockOut, clockIn) % 60;
        totalHours += hours + minutes / 60;
      }
    });

    const averageHoursPerDay = presentDays > 0 ? totalHours / presentDays : 0;
    const attendanceRate = totalDays > 0 ? (presentDays / totalDays) * 100 : 0;

    return {
      totalDays,
      presentDays,
      absentDays,
      totalHours: Math.round(totalHours * 100) / 100,
      averageHoursPerDay: Math.round(averageHoursPerDay * 100) / 100,
      attendanceRate: Math.round(attendanceRate * 100) / 100,
      records: safeRecords,
    };
  }, [safeRecords, employee, activeTab, currentMonth, currentYear, joiningDate, inactiveDate, now, companyTimezone]);

  // Calculate total salary
  const totalSalary = useMemo(() => {
    if (!employee) return 0;
    return Number(employee.basicSalary || 0) + Number(employee.medicalAllowance || 0) + Number(employee.transportationAllowance || 0);
  }, [employee]);

  if (!employee) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
        <DialogHeader>
          <DialogTitle className="text-2xl text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee Details</DialogTitle>
          <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            View employee information and attendance statistics
          </DialogDescription>
        </DialogHeader>

        {/* Employee Info Section */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          {/* Personal Information */}
          <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)]">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Personal Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-3">
                <Avatar className="h-16 w-16 flex-shrink-0">
                  {employee.photoUrl ? (
                    <AvatarImage 
                      src={employee.photoUrl.startsWith("data:") || employee.photoUrl.startsWith("http") 
                        ? employee.photoUrl 
                        : employee.photoUrl.startsWith("/") 
                          ? employee.photoUrl 
                          : `/uploads/${employee.photoUrl}`} 
                      alt={`${employee.firstName} ${employee.lastName}`}
                      className="object-cover"
                    />
                  ) : (
                    <AvatarFallback className="text-sm font-semibold uppercase flex items-center justify-center bg-[rgba(178,76,255,0.2)] text-[#d08cff]">
                      {`${employee.firstName?.[0] ?? ""}${employee.lastName?.[0] ?? ""}` || "EE"}
                    </AvatarFallback>
                  )}
                </Avatar>
                <div>
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-[#b24cff]" />
                    <span className="text-sm font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {employee.firstName} {employee.lastName}
                    </span>
                  </div>
                  <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{employee.position || "Role not set"}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#b24cff]" />
                <span className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{employee.email}</span>
              </div>
              {employee.phone && (
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-[#b24cff]" />
                  <span className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{employee.phone}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-[#b24cff]" />
                <span className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Joined: {employee.createdAt ? format(new Date(employee.createdAt), "MMM dd, yyyy") : "—"}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Work Information */}
          <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)]">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Work Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee ID:</span>
                <span className="text-sm font-mono text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{employee.employeeId}</span>
              </div>
              <div className="flex items-center gap-2">
                <Building className="h-4 w-4 text-[#b24cff]" />
                <span className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employee.department?.name || "No Department"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#b24cff]" />
                <span className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employee.shift?.name || "No Shift"}
                </span>
              </div>
              <div>
                {(() => {
                  const statusStyles = getEmployeeStatusBadgeStyles(employee.status);
                  return (
                <Badge
                  variant="outline"
                  className={`${statusStyles.bg} ${statusStyles.text} border-[rgba(255,255,255,0.12)]`}
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  {getEmployeeStatusLabel(employee.status)}
                </Badge>
                  );
                })()}
              </div>
            </CardContent>
          </Card>

          {/* Salary Information */}
          <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)]">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Salary Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <DollarSign className="h-4 w-4 text-[#b24cff]" />
                  <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Basic Salary:</span>
                </div>
                <span className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employee.currency} {employee.basicSalary?.toLocaleString() || "0"}
                </span>
              </div>
              
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Stethoscope className="h-4 w-4 text-[#b24cff]" />
                  <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Medical Allowance:</span>
                </div>
                <span className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employee.currency} {employee.medicalAllowance?.toLocaleString() || "0"}
                </span>
              </div>
              
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Car className="h-4 w-4 text-[#b24cff]" />
                  <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Transportation:</span>
                </div>
                <span className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employee.currency} {employee.transportationAllowance?.toLocaleString() || "0"}
                </span>
              </div>
              
              <div className="border-t border-[rgba(38,52,83,0.5)] pt-2 mt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Total Monthly:</span>
                  <span className="text-sm font-bold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {employee.currency} {totalSalary.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Salary Type Badge */}
              <div className="flex justify-between items-center mt-2">
                <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Salary Type:</span>
                <Badge variant="outline" className="text-xs bg-[rgba(178,76,255,0.2)] text-[#d08cff] border-[rgba(178,76,255,0.3)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {employee.salaryType || "monthly"}
                </Badge>
              </div>

              {/* Hourly Rate (if applicable) */}
              {employee.salaryType === "hourly" && employee.hourlyRate && (
                <div className="flex justify-between items-center">
                  <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Hourly Rate:</span>
                  <span className="text-xs font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {employee.currency} {employee.hourlyRate}/hr
                  </span>
                </div>
              )}

              {/* Overtime Rate */}
              {employee.overtimeRate && Number(employee.overtimeRate) !== 1.5 && (
                <div className="flex justify-between items-center">
                  <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Overtime Rate:</span>
                  <span className="text-xs font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {employee.overtimeRate}x
                  </span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Attendance Statistics Tabs */}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "month" | "year" | "joining")}>
          <TabsList className="grid w-full grid-cols-3 bg-[rgba(8,13,31,0.6)] border border-[rgba(38,52,83,0.5)]">
            <TabsTrigger value="month" className="data-[state=active]:bg-[rgba(178,76,255,0.2)] data-[state=active]:text-[#d08cff] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>This Month</TabsTrigger>
            <TabsTrigger value="year" className="data-[state=active]:bg-[rgba(178,76,255,0.2)] data-[state=active]:text-[#d08cff] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>This Year</TabsTrigger>
            <TabsTrigger value="joining" className="data-[state=active]:bg-[rgba(178,76,255,0.2)] data-[state=active]:text-[#d08cff] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Since Joining</TabsTrigger>
          </TabsList>

          <TabsContent value={activeTab} className="space-y-4 mt-4">
            {isLoading ? (
              <div className="space-y-4">
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            ) : (
              <>
                {/* Statistics Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)]">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Total Days
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{stats.totalDays}</div>
                    </CardContent>
                  </Card>

                  <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)]">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-[#c3c8d9] flex items-center gap-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        <CheckCircle className="h-3 w-3 text-[#22c55e]" />
                        Present
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-[#22c55e]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{stats.presentDays}</div>
                    </CardContent>
                  </Card>

                  <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)]">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-[#c3c8d9] flex items-center gap-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        <XCircle className="h-3 w-3 text-[#ef4444]" />
                        Absent
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-[#ef4444]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{stats.absentDays}</div>
                    </CardContent>
                  </Card>

                  <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)]">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-[#c3c8d9] flex items-center gap-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        <TrendingUp className="h-3 w-3 text-[#b24cff]" />
                        Attendance Rate
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{stats.attendanceRate}%</div>
                    </CardContent>
                  </Card>
                </div>

                {/* Hours Statistics */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)]">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Total Hours Worked
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{stats.totalHours} hrs</div>
                    </CardContent>
                  </Card>

                  <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)]">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Average Hours/Day
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{stats.averageHoursPerDay} hrs</div>
                    </CardContent>
                  </Card>
                </div>

                {/* Recent Attendance Records */}
                <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)]">
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Recent Attendance Records</CardTitle>
                      <Link href={`/attendance?employeeId=${employee.id}`}>
                        <Button variant="outline" size="sm" className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[32px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          View All Records
                        </Button>
                      </Link>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {stats.records.length > 0 ? (
                      <div className="space-y-2">
                        {stats.records.slice(0, 10).map((record) => {
                          if (!record.clockIn) return null;
                          const clockIn = new Date(record.clockIn);
                          const clockOut = record.clockOut ? new Date(record.clockOut) : null;
                          
                          // Use same calculation as attendance page
                          const calculateDuration = (clockIn: Date, clockOut: Date | null) => {
                            if (!clockOut) return "Active";
                            const diff = Math.abs(clockOut.getTime() - clockIn.getTime());
                            const hours = Math.floor(diff / (1000 * 60 * 60));
                            const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
                            return `${hours}h ${minutes}m`;
                          };
                          
                          const duration = calculateDuration(clockIn, clockOut);

                          return (
                            <Link
                              key={record.id}
                              href={`/attendance?employeeId=${employee.id}&recordId=${record.id}`}
                              className="flex items-center justify-between p-3 border border-[rgba(38,52,83,0.5)] rounded-lg hover:bg-[rgba(38,52,83,0.3)] transition-colors cursor-pointer bg-[rgba(8,13,31,0.4)]"
                            >
                              <div className="flex items-center gap-3">
                                <Calendar className="h-4 w-4 text-[#b24cff]" />
                                <div>
                                  <p className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                    {formatInCompanyTimezone(clockIn, "MMM dd, yyyy", companyTimezone)}
                                  </p>
                                  <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                    {formatInCompanyTimezone(clockIn, "hh:mm a", companyTimezone)} - {clockOut ? formatInCompanyTimezone(clockOut, "hh:mm a", companyTimezone) : "Active"}
                                  </p>
                                </div>
                              </div>
                              <div className="text-right flex items-center gap-2">
                                <Badge variant={clockOut ? "default" : "secondary"} className="bg-[rgba(178,76,255,0.2)] text-[#d08cff] border-[rgba(178,76,255,0.3)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                  {duration}
                                </Badge>
                                <Badge
                                  variant={
                                    (record as any).biometricStatus === "success"
                                      ? "default"
                                      : (record as any).biometricStatus === "failed"
                                      ? "destructive"
                                      : "secondary"
                                  }
                                  className={`text-xs ${
                                    (record as any).biometricStatus === "success"
                                      ? "bg-[rgba(34,197,94,0.2)] text-[#22c55e] border-[rgba(34,197,94,0.3)]"
                                      : (record as any).biometricStatus === "failed"
                                      ? "bg-[rgba(239,68,68,0.2)] text-[#ef4444] border-[rgba(239,68,68,0.3)]"
                                      : "bg-[rgba(178,76,255,0.2)] text-[#d08cff] border-[rgba(178,76,255,0.3)]"
                                  }`}
                                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                                >
                                  {(record as any).biometricStatus}
                                </Badge>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-sm text-[#c3c8d9] text-center py-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        No attendance records found for this period
                      </p>
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}