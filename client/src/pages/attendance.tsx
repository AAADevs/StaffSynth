import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Calendar, Download, Filter, Clock, User, RefreshCw, ChevronUp, ChevronDown, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useAuth } from "@/hooks/useAuth";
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
  const [sortField, setSortField] = useState<'employee' | 'clockIn' | 'clockOut' | 'duration' | 'status' | 'device' | null>('clockIn');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [editingRecord, setEditingRecord] = useState<AttendanceWithEmployee | null>(null);
  const [deletingRecordId, setDeletingRecordId] = useState<number | null>(null);
  const [editFormData, setEditFormData] = useState<{
    clockIn: string;
    clockOut: string;
    notes: string;
  } | null>(null);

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
      const data = await res.json();
      // Ensure records are sorted by clockIn (newest first) immediately after fetch
      if (data.records && Array.isArray(data.records)) {
        data.records.sort((a: AttendanceWithEmployee, b: AttendanceWithEmployee) => {
          const dateA = a.clockIn ? new Date(a.clockIn).getTime() : 0;
          const dateB = b.clockIn ? new Date(b.clockIn).getTime() : 0;
          return dateB - dateA; // Descending order (newest first)
        });
      }
      return data;
    },
    refetchInterval: 15000, // Refetch every 15 seconds for real-time updates
  });

  const attendance = attendanceData?.records || [];

  // Check user role for admin access
  const { user: currentUser } = useAuth();
  
  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = normalizedRole === "super_admin" || normalizedRole === "super admin";
  const isAdmin = normalizedRole === "admin" || normalizedRole === "company admin";
  const canEditDelete = isSuperAdmin || isAdmin;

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

  // Filter attendance records
  const filteredAttendance = useMemo(() => {
    const filtered = (attendance?.filter((record) => {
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
    }) || []).slice();
    
    // Sort based on selected column and direction
    if (!sortField) return filtered;
    
    return filtered.sort((a, b) => {
      let comparison = 0;
      
      switch (sortField) {
        case 'employee':
          const nameA = a.employee 
            ? `${a.employee.firstName} ${a.employee.lastName}`.toLowerCase()
            : `Employee #${a.employeeId}`.toLowerCase();
          const nameB = b.employee 
            ? `${b.employee.firstName} ${b.employee.lastName}`.toLowerCase()
            : `Employee #${b.employeeId}`.toLowerCase();
          comparison = nameA.localeCompare(nameB);
          break;
          
        case 'clockIn':
          const dateA = a.clockIn ? new Date(a.clockIn).getTime() : 0;
          const dateB = b.clockIn ? new Date(b.clockIn).getTime() : 0;
          comparison = dateA - dateB;
          break;
          
        case 'clockOut':
          const outA = a.clockOut ? new Date(a.clockOut).getTime() : 0;
          const outB = b.clockOut ? new Date(b.clockOut).getTime() : 0;
          comparison = outA - outB;
          break;
          
        case 'duration':
          const durA = a.clockOut && a.clockIn 
            ? new Date(a.clockOut).getTime() - new Date(a.clockIn).getTime()
            : 0;
          const durB = b.clockOut && b.clockIn
            ? new Date(b.clockOut).getTime() - new Date(b.clockIn).getTime()
            : 0;
          comparison = durA - durB;
          break;
          
        case 'status':
          const statusA = (a.biometricStatus || 'manual').toLowerCase();
          const statusB = (b.biometricStatus || 'manual').toLowerCase();
          comparison = statusA.localeCompare(statusB);
          break;
          
        case 'device':
          const deviceA = (a.deviceId || 'N/A').toLowerCase();
          const deviceB = (b.deviceId || 'N/A').toLowerCase();
          comparison = deviceA.localeCompare(deviceB);
          break;
      }
      
      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [attendance, filterEmployeeId, filterStatus, filterPeriod, sortField, sortDirection]);
  
  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  };
  
  const SortArrow = ({ field }: { field: typeof sortField }) => {
    if (sortField !== field) {
      return <ChevronUp className="w-3 h-3 opacity-30" />;
    }
    return sortDirection === 'asc' 
      ? <ChevronUp className="w-3 h-3" />
      : <ChevronDown className="w-3 h-3" />;
  };

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [filterEmployeeId, filterStatus, filterPeriod]);

  // Edit attendance mutation
  const editMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: { clockIn?: string; clockOut?: string | null; notes?: string } }) => {
      const res = await apiRequest("PUT", `/api/attendance/${id}`, data);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to update attendance record");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      setEditingRecord(null);
      setEditFormData(null);
      toast({
        title: "Success",
        description: "Attendance record updated successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Update Failed",
        description: error.message || "Failed to update attendance record",
        variant: "destructive",
      });
    },
  });

  // Delete attendance mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("DELETE", `/api/attendance/${id}`);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to delete attendance record");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      setDeletingRecordId(null);
      toast({
        title: "Success",
        description: "Attendance record deleted successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Delete Failed",
        description: error.message || "Failed to delete attendance record",
        variant: "destructive",
      });
    },
  });

  const handleEditClick = (record: AttendanceWithEmployee) => {
    setEditingRecord(record);
    // Format dates for input fields (datetime-local format: YYYY-MM-DDTHH:mm)
    const clockInDate = new Date(record.clockIn);
    const clockOutDate = record.clockOut ? new Date(record.clockOut) : null;
    
    setEditFormData({
      clockIn: clockInDate.toISOString().slice(0, 16), // Format: YYYY-MM-DDTHH:mm
      clockOut: clockOutDate ? clockOutDate.toISOString().slice(0, 16) : "",
      notes: record.notes || "",
    });
  };

  const handleEditSubmit = () => {
    if (!editingRecord || !editFormData) return;
    
    editMutation.mutate({
      id: editingRecord.id,
      data: {
        clockIn: new Date(editFormData.clockIn).toISOString(),
        clockOut: editFormData.clockOut ? new Date(editFormData.clockOut).toISOString() : null,
        notes: editFormData.notes,
      },
    });
  };

  const handleDeleteConfirm = () => {
    if (deletingRecordId) {
      deleteMutation.mutate(deletingRecordId);
    }
  };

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
      <div className="flex items-center justify-end">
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
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">
                      <button
                        onClick={() => handleSort('employee')}
                        className="flex items-center gap-1 hover:text-foreground transition-colors"
                      >
                        Employee
                        <SortArrow field="employee" />
                      </button>
                    </TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">
                      <button
                        onClick={() => handleSort('clockIn')}
                        className="flex items-center gap-1 hover:text-foreground transition-colors"
                      >
                        Clock In
                        <SortArrow field="clockIn" />
                      </button>
                    </TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">
                      <button
                        onClick={() => handleSort('clockOut')}
                        className="flex items-center gap-1 hover:text-foreground transition-colors"
                      >
                        Clock Out
                        <SortArrow field="clockOut" />
                      </button>
                    </TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">
                      <button
                        onClick={() => handleSort('duration')}
                        className="flex items-center gap-1 hover:text-foreground transition-colors"
                      >
                        Duration
                        <SortArrow field="duration" />
                      </button>
                    </TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">
                      <button
                        onClick={() => handleSort('status')}
                        className="flex items-center gap-1 hover:text-foreground transition-colors"
                      >
                        Status
                        <SortArrow field="status" />
                      </button>
                    </TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">
                      <button
                        onClick={() => handleSort('device')}
                        className="flex items-center gap-1 hover:text-foreground transition-colors"
                      >
                        Device
                        <SortArrow field="device" />
                      </button>
                    </TableHead>
                    {canEditDelete && (
                      <TableHead className="text-xs font-semibold uppercase tracking-wide w-24">
                        Actions
                      </TableHead>
                    )}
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
                      {canEditDelete && (
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => handleEditClick(record)}
                              data-testid={`button-edit-${record.id}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              onClick={() => setDeletingRecordId(record.id)}
                              data-testid={`button-delete-${record.id}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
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

      {/* Edit Attendance Dialog */}
      <Dialog open={!!editingRecord} onOpenChange={(open) => !open && setEditingRecord(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Attendance Record</DialogTitle>
            <DialogDescription>
              Update the clock-in, clock-out times, or notes for this attendance record.
            </DialogDescription>
          </DialogHeader>
          {editingRecord && editFormData && (
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="edit-clockIn">Clock In</Label>
                <Input
                  id="edit-clockIn"
                  type="datetime-local"
                  value={editFormData.clockIn}
                  onChange={(e) => setEditFormData({ ...editFormData, clockIn: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-clockOut">Clock Out (leave empty if still active)</Label>
                <Input
                  id="edit-clockOut"
                  type="datetime-local"
                  value={editFormData.clockOut}
                  onChange={(e) => setEditFormData({ ...editFormData, clockOut: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-notes">Notes</Label>
                <Input
                  id="edit-notes"
                  value={editFormData.notes}
                  onChange={(e) => setEditFormData({ ...editFormData, notes: e.target.value })}
                  placeholder="Optional notes"
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingRecord(null)}>
              Cancel
            </Button>
            <Button
              onClick={handleEditSubmit}
              disabled={editMutation.isPending}
            >
              {editMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={!!deletingRecordId}
        onOpenChange={(open) => !open && setDeletingRecordId(null)}
        onConfirm={handleDeleteConfirm}
        title="Delete Attendance Record"
        description="Are you sure you want to delete this attendance record? This action cannot be undone."
        confirmText="Delete"
        cancelText="Cancel"
        variant="destructive"
      />
    </div>
  );
}
