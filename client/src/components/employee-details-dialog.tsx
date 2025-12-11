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
import type { EmployeeWithDepartment, AttendanceRecord } from "@shared/schema";
import { format, startOfMonth, startOfYear, differenceInDays, differenceInHours, differenceInMinutes } from "date-fns";
import { formatInCompanyTimezone } from "@/lib/timezone";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { Link } from "wouter";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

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
      
      // Filter by year if needed
      if (activeTab === "year") {
        records = records.filter((r: AttendanceRecord) => {
          const recordDate = new Date(r.clockIn);
          return recordDate.getFullYear() === currentYear;
        });
      }
      
      // Filter by joining date if needed
      if (activeTab === "joining" && joiningDate) {
        records = records.filter((r: AttendanceRecord) => {
          const recordDate = new Date(r.clockIn);
          return recordDate >= joiningDate;
        });
      }
      
      return records;
    },
    enabled: !!employee?.id && open,
  });

  // Calculate statistics
  const stats = useMemo<AttendanceStats>(() => {
    if (!attendanceRecords || !employee) {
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
    } else if (activeTab === "year") {
      startDate = startOfYear(new Date(currentYear, 0));
      endDate = new Date(currentYear, 11, 31);
    } else {
      // Joining date
      startDate = joiningDate || new Date(employee.createdAt);
      endDate = now;
    }

    const totalDays = differenceInDays(endDate, startDate) + 1;
    
    // Group records by date
    const recordsByDate = new Map<string, AttendanceRecord[]>();
    attendanceRecords.forEach((record) => {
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
    attendanceRecords.forEach((record) => {
      if (record.clockOut) {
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
      records: attendanceRecords,
    };
  }, [attendanceRecords, employee, activeTab, currentMonth, currentYear, joiningDate, now]);

  // Calculate total salary
  const totalSalary = useMemo(() => {
    if (!employee) return 0;
    return Number(employee.basicSalary || 0) + Number(employee.medicalAllowance || 0) + Number(employee.transportationAllowance || 0);
  }, [employee]);

  if (!employee) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl">Employee Details</DialogTitle>
          <DialogDescription>
            View employee information and attendance statistics
          </DialogDescription>
        </DialogHeader>

        {/* Employee Info Section */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          {/* Personal Information */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium">Personal Information</CardTitle>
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
                    <AvatarFallback className="text-sm font-semibold uppercase flex items-center justify-center">
                      {`${employee.firstName?.[0] ?? ""}${employee.lastName?.[0] ?? ""}` || "EE"}
                    </AvatarFallback>
                  )}
                </Avatar>
                <div>
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-semibold">
                      {employee.firstName} {employee.lastName}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{employee.position || "Role not set"}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm">{employee.email}</span>
              </div>
              {employee.phone && (
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm">{employee.phone}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm">
                  Joined: {format(new Date(employee.createdAt), "MMM dd, yyyy")}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Work Information */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium">Work Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Employee ID:</span>
                <span className="text-sm font-mono">{employee.employeeId}</span>
              </div>
              <div className="flex items-center gap-2">
                <Building className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm">
                  {employee.department?.name || "No Department"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm">
                  {employee.shift?.name || "No Shift"}
                </span>
              </div>
              <div>
                <Badge
                  variant={
                    employee.status === "active"
                      ? "default"
                      : employee.status === "on_leave"
                      ? "secondary"
                      : "outline"
                  }
                >
                  {employee.status}
                </Badge>
              </div>
            </CardContent>
          </Card>

          {/* Salary Information */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium">Salary Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <DollarSign className="h-4 w-4 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">Basic Salary:</span>
                </div>
                <span className="text-sm font-medium">
                  {employee.currency} {employee.basicSalary?.toLocaleString() || "0"}
                </span>
              </div>
              
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Stethoscope className="h-4 w-4 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">Medical Allowance:</span>
                </div>
                <span className="text-sm font-medium">
                  {employee.currency} {employee.medicalAllowance?.toLocaleString() || "0"}
                </span>
              </div>
              
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Car className="h-4 w-4 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">Transportation:</span>
                </div>
                <span className="text-sm font-medium">
                  {employee.currency} {employee.transportationAllowance?.toLocaleString() || "0"}
                </span>
              </div>
              
              <div className="border-t pt-2 mt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Total Monthly:</span>
                  <span className="text-sm font-bold">
                    {employee.currency} {totalSalary.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Salary Type Badge */}
              <div className="flex justify-between items-center mt-2">
                <span className="text-xs text-muted-foreground">Salary Type:</span>
                <Badge variant="outline" className="text-xs">
                  {employee.salaryType || "monthly"}
                </Badge>
              </div>

              {/* Hourly Rate (if applicable) */}
              {employee.salaryType === "hourly" && employee.hourlyRate && (
                <div className="flex justify-between items-center">
                  <span className="text-xs text-muted-foreground">Hourly Rate:</span>
                  <span className="text-xs font-medium">
                    {employee.currency} {employee.hourlyRate}/hr
                  </span>
                </div>
              )}

              {/* Overtime Rate */}
              {employee.overtimeRate && Number(employee.overtimeRate) !== 1.5 && (
                <div className="flex justify-between items-center">
                  <span className="text-xs text-muted-foreground">Overtime Rate:</span>
                  <span className="text-xs font-medium">
                    {employee.overtimeRate}x
                  </span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Attendance Statistics Tabs */}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "month" | "year" | "joining")}>
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="month">This Month</TabsTrigger>
            <TabsTrigger value="year">This Year</TabsTrigger>
            <TabsTrigger value="joining">Since Joining</TabsTrigger>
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
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-muted-foreground">
                        Total Days
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">{stats.totalDays}</div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                        <CheckCircle className="h-3 w-3 text-green-500" />
                        Present
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-green-600">{stats.presentDays}</div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                        <XCircle className="h-3 w-3 text-red-500" />
                        Absent
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-red-600">{stats.absentDays}</div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                        <TrendingUp className="h-3 w-3" />
                        Attendance Rate
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">{stats.attendanceRate}%</div>
                    </CardContent>
                  </Card>
                </div>

                {/* Hours Statistics */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-muted-foreground">
                        Total Hours Worked
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">{stats.totalHours} hrs</div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-medium text-muted-foreground">
                        Average Hours/Day
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">{stats.averageHoursPerDay} hrs</div>
                    </CardContent>
                  </Card>
                </div>

                {/* Recent Attendance Records */}
                <Card>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm font-medium">Recent Attendance Records</CardTitle>
                      <Link href={`/attendance?employeeId=${employee.id}`}>
                        <Button variant="outline" size="sm">
                          View All Records
                        </Button>
                      </Link>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {stats.records.length > 0 ? (
                      <div className="space-y-2">
                        {stats.records.slice(0, 10).map((record) => {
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
                              className="flex items-center justify-between p-3 border rounded-lg hover:bg-accent/50 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-3">
                                <Calendar className="h-4 w-4 text-muted-foreground" />
                                <div>
                                  <p className="text-sm font-medium">
                                    {formatInCompanyTimezone(clockIn, "MMM dd, yyyy", companyTimezone)}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {formatInCompanyTimezone(clockIn, "hh:mm a", companyTimezone)} - {clockOut ? formatInCompanyTimezone(clockOut, "hh:mm a", companyTimezone) : "Active"}
                                  </p>
                                </div>
                              </div>
                              <div className="text-right flex items-center gap-2">
                                <Badge variant={clockOut ? "default" : "secondary"}>
                                  {duration}
                                </Badge>
                                <Badge
                                  variant={
                                    record.biometricStatus === "success"
                                      ? "default"
                                      : record.biometricStatus === "failed"
                                      ? "destructive"
                                      : "secondary"
                                  }
                                  className="text-xs"
                                >
                                  {record.biometricStatus}
                                </Badge>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground text-center py-4">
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