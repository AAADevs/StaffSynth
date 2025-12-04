import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Calendar, Download, Filter, Clock, User, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  PaginationEllipsis,
} from "@/components/ui/pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import type { AttendanceWithEmployee } from "@shared/schema";
import { ManualAttendanceForm } from "@/components/manual-attendance-form";

export default function Attendance() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [location, setLocation] = useLocation();
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterPeriod, setFilterPeriod] = useState<string>("all");
  const [filterEmployeeId, setFilterEmployeeId] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);

  // Parse URL parameters
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const employeeId = params.get("employeeId");
    const recordId = params.get("recordId");
    
    if (employeeId) {
      setFilterEmployeeId(parseInt(employeeId));
    }
    
    // Scroll to specific record if recordId is provided
    if (recordId) {
      setTimeout(() => {
        const element = document.querySelector(`[data-record-id="${recordId}"]`);
        if (element) {
          element.scrollIntoView({ behavior: "smooth", block: "center" });
          element.classList.add("ring-2", "ring-primary", "ring-offset-2");
          setTimeout(() => {
            element.classList.remove("ring-2", "ring-primary", "ring-offset-2");
          }, 3000);
        }
      }, 500);
    }
  }, [location]);

  const { data: attendanceData, isLoading } = useQuery<{
    records: AttendanceWithEmployee[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>({
    queryKey: ["/api/attendance", currentPage, pageSize],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/attendance?page=${currentPage}&limit=${pageSize}`);
      if (!res.ok) throw new Error("Failed to fetch attendance records");
      return await res.json();
    },
    refetchInterval: 15000, // Refetch every 15 seconds for real-time updates
  });

  const attendance = attendanceData?.records || [];

  // Fetch active biometric device
  const { data: devices = [] } = useQuery<any[]>({
    queryKey: ["/api/biometric-devices"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/biometric-devices");
      if (!res.ok) {
        if (res.status === 403) return [];
        throw new Error("Failed to fetch devices");
      }
      return await res.json();
    },
  });

  const activeDevice = devices.find(d => d.isActive) || devices[0];

  // Sync attendance mutation
  const syncAttendanceMutation = useMutation({
    mutationFn: async (deviceId: number) => {
      return await apiRequest("POST", `/api/biometric-devices/${deviceId}/sync-attendance`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
      setCurrentPage(1); // Reset to first page after sync
      toast({
        title: "Sync Complete",
        description: "Attendance data synced from biometric device",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Sync Failed",
        description: error.message || "Failed to sync with biometric device",
        variant: "destructive",
      });
    },
  });

  const filteredAttendance = attendance?.filter((record) => {
    // Filter by employee if specified
    if (filterEmployeeId && record.employeeId !== filterEmployeeId) {
      return false;
    }
    
    // Filter by status
    if (filterStatus !== "all" && record.biometricStatus !== filterStatus) {
      return false;
    }
    
    // Filter by period
    if (filterPeriod !== "all") {
      const recordDate = new Date(record.clockIn);
      const now = new Date();
      
      if (filterPeriod === "today") {
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (recordDate < today) return false;
      } else if (filterPeriod === "week") {
        const weekAgo = new Date(now);
        weekAgo.setDate(weekAgo.getDate() - 7);
        if (recordDate < weekAgo) return false;
      } else if (filterPeriod === "month") {
        const monthAgo = new Date(now);
        monthAgo.setMonth(monthAgo.getMonth() - 1);
        if (recordDate < monthAgo) return false;
      }
    }
    
    return true;
  }) || [];

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [filterEmployeeId, filterStatus, filterPeriod]);

  const calculateDuration = (clockIn: Date | string, clockOut: Date | string | null) => {
    if (!clockOut) return "Active";
    const start = clockIn instanceof Date ? clockIn : new Date(clockIn);
    const end = clockOut instanceof Date ? clockOut : new Date(clockOut);
    const diff = Math.abs(end.getTime() - start.getTime());
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m`;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold text-foreground" data-testid="heading-attendance">
            Attendance Records
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track and manage employee clock-in and clock-out records
          </p>
        </div>
        <div className="flex gap-3">
          <Link href="/bulk-calendar">
            <Button variant="default" data-testid="button-bulk-calendar">
              <Calendar className="w-4 h-4 mr-2" />
              Add/Edit Bulk Record Calendar
            </Button>
          </Link>
          <Button variant="outline" data-testid="button-export">
            <Download className="w-4 h-4 mr-2" />
            Export
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-semibold flex items-center gap-2">
            <Clock className="w-5 h-5" />
            Manual Attendance Entry
          </CardTitle>
          <CardDescription>
            Create attendance records manually when the biometric device is offline
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ManualAttendanceForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <CardTitle className="text-lg font-semibold">Attendance Log</CardTitle>
              <Button
                variant="outline"
                size="sm"
                onClick={() => activeDevice && syncAttendanceMutation.mutate(activeDevice.id)}
                disabled={syncAttendanceMutation.isPending || !activeDevice}
                data-testid="button-sync-attendance"
              >
                <RefreshCw className={`w-4 h-4 mr-2 ${syncAttendanceMutation.isPending ? 'animate-spin' : ''}`} />
                {syncAttendanceMutation.isPending ? "Syncing..." : "Sync from Device"}
              </Button>
              {filterEmployeeId && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFilterEmployeeId(null);
                    setLocation("/attendance");
                  }}
                >
                  <User className="w-4 h-4 mr-2" />
                  Clear Employee Filter
                </Button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <Select value={filterPeriod} onValueChange={setFilterPeriod}>
                <SelectTrigger className="w-40" data-testid="select-period">
                  <Calendar className="w-4 h-4 mr-2" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="today">Today</SelectItem>
                  <SelectItem value="week">This Week</SelectItem>
                  <SelectItem value="month">This Month</SelectItem>
                  <SelectItem value="all">All Time</SelectItem>
                </SelectContent>
              </Select>
              <Select value={pageSize.toString()} onValueChange={(value) => {
                setPageSize(parseInt(value, 10));
                setCurrentPage(1);
              }}>
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="25">25 per page</SelectItem>
                  <SelectItem value="50">50 per page</SelectItem>
                  <SelectItem value="100">100 per page</SelectItem>
                  <SelectItem value="200">200 per page</SelectItem>
                </SelectContent>
              </Select>
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="w-40" data-testid="select-status-filter">
                  <Filter className="w-4 h-4 mr-2" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="success">Success</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                  <SelectItem value="manual">Manual</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[...Array(8)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : filteredAttendance && filteredAttendance.length > 0 ? (
            <>
              <div className="rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide">Employee</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide">Clock In</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide">Clock Out</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide">Duration</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide">Status</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide">Device</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredAttendance.map((record) => (
                      <TableRow 
                        key={record.id} 
                        data-testid={`row-attendance-${record.id}`}
                        data-record-id={record.id}
                        className="transition-all"
                      >
                        <TableCell>
                          <Link href={`/employees?view=${record.employeeId}`}>
                            <div className="flex items-center gap-3 hover:opacity-80 transition-opacity cursor-pointer">
                              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                                <span className="text-sm font-semibold text-primary">
                                  {record.employee?.firstName[0]}
                                  {record.employee?.lastName[0]}
                                </span>
                              </div>
                              <div>
                                <p className="text-sm font-medium text-foreground hover:text-primary transition-colors">
                                  {record.employee?.firstName} {record.employee?.lastName}
                                </p>
                                <p className="text-xs text-muted-foreground font-mono">
                                  {record.employee?.employeeId}
                                </p>
                              </div>
                            </div>
                          </Link>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <p className="text-sm font-mono text-foreground">
                              {format(new Date(record.clockIn), "MMM dd, yyyy")}
                            </p>
                            <p className="text-xs text-muted-foreground font-mono">
                              {format(new Date(record.clockIn), "hh:mm a")}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell>
                          {record.clockOut ? (
                            <div className="space-y-1">
                              <p className="text-sm font-mono text-foreground">
                                {format(new Date(record.clockOut), "MMM dd, yyyy")}
                              </p>
                              <p className="text-xs text-muted-foreground font-mono">
                                {format(new Date(record.clockOut), "hh:mm a")}
                              </p>
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {record.clockOut ? (
                            <span className="text-sm font-mono text-foreground">
                              {calculateDuration(record.clockIn, record.clockOut)}
                            </span>
                          ) : (
                            <Badge variant="secondary" className="text-xs">
                              Active
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              record.biometricStatus === "success"
                                ? "default"
                                : record.biometricStatus === "failed"
                                ? "destructive"
                                : "secondary"
                            }
                          >
                            {record.biometricStatus}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <span className="text-xs text-muted-foreground font-mono">
                            {record.deviceId || "N/A"}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {attendanceData && attendanceData.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between flex-wrap gap-4">
                <div className="text-sm text-muted-foreground">
                  Showing {((currentPage - 1) * pageSize) + 1} to {Math.min(currentPage * pageSize, attendanceData.total)} of {attendanceData.total} records
                </div>
                <Pagination>
                  <PaginationContent>
                    <PaginationItem>
                      <PaginationPrevious
                        href="#"
                        onClick={(e) => {
                          e.preventDefault();
                          if (currentPage > 1) {
                            setCurrentPage(currentPage - 1);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }
                        }}
                        className={currentPage === 1 ? "pointer-events-none opacity-50" : "cursor-pointer"}
                      />
                    </PaginationItem>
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
                      return (
                        <PaginationItem key={pageNum}>
                          <PaginationLink
                            href="#"
                            onClick={(e) => {
                              e.preventDefault();
                              setCurrentPage(pageNum);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            isActive={currentPage === pageNum}
                            className="cursor-pointer"
                          >
                            {pageNum}
                          </PaginationLink>
                        </PaginationItem>
                      );
                    })}
                    {attendanceData.totalPages > 5 && currentPage < attendanceData.totalPages - 2 && (
                      <PaginationItem>
                        <PaginationEllipsis />
                      </PaginationItem>
                    )}
                    <PaginationItem>
                      <PaginationNext
                        href="#"
                        onClick={(e) => {
                          e.preventDefault();
                          if (currentPage < attendanceData.totalPages) {
                            setCurrentPage(currentPage + 1);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }
                        }}
                        className={currentPage >= attendanceData.totalPages ? "pointer-events-none opacity-50" : "cursor-pointer"}
                      />
                    </PaginationItem>
                  </PaginationContent>
                </Pagination>
              </div>
            )}
          </>
          ) : (
            <div className="text-center py-12">
              <div className="w-16 h-16 rounded-full bg-muted mx-auto mb-4 flex items-center justify-center">
                <Clock className="h-8 w-8 text-muted-foreground" />
              </div>
              <p className="text-sm text-muted-foreground">No attendance records found</p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
