import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Calendar, Download, Filter, Clock, User, ChevronUp, ChevronDown, Pencil, Trash2, ArrowRight, ArrowLeft, X, Check, Users as UsersIcon, Activity as ActivityIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { invalidateAttendanceQueries } from "@/lib/attendance-sync";
import { getDistinctAttendanceStatuses, getAttendanceStatusLabel } from "@/lib/attendance-filters";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import "@/datepicker-custom.css";
import { useAuth } from "@/hooks/useAuth";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { formatInCompanyTimezone, toCompanyTimezone, fromCompanyTimezone } from "@/lib/timezone";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import type { AttendanceWithEmployee, Employee } from "@shared/schema";
import jsPDF from "jspdf";
import { autoTable } from "jspdf-autotable";
import { AttendanceHeatmap } from "@/components/attendance-heatmap";
import { AttendanceOverrideModal } from "@/components/attendance-override-modal";
export default function Attendance() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [location, setLocation] = useLocation();
  const companyTimezone = useCompanyTimezone();
  const headerScrollRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterPeriod, setFilterPeriod] = useState<string>("all");
  const [isFilterPopoverOpen, setIsFilterPopoverOpen] = useState(false);
  const [tempFilterPeriod, setTempFilterPeriod] = useState<string>(filterPeriod);
  const [tempFilterStatus, setTempFilterStatus] = useState<string>(filterStatus);

  // Sync temp values when popover opens
  useEffect(() => {
    if (isFilterPopoverOpen) {
      setTempFilterPeriod(filterPeriod);
      setTempFilterStatus(filterStatus);
    }
  }, [isFilterPopoverOpen, filterPeriod, filterStatus]);
  const [filterEmployeeId, setFilterEmployeeId] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(12);
  const [sortField, setSortField] = useState<'employee' | 'clockIn' | 'clockOut' | 'duration' | 'status' | 'date' | 'device' | null>('clockIn');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [editingRecord, setEditingRecord] = useState<AttendanceWithEmployee | null>(null);
  const [deletingRecordId, setDeletingRecordId] = useState<number | null>(null);
  const [editFormData, setEditFormData] = useState<{
    clockIn: string;
    clockOut: string;
  } | null>(null);
  const [overrideRecord, setOverrideRecord] = useState<AttendanceWithEmployee | null>(null);
  const [expandedEmployeeId, setExpandedEmployeeId] = useState<number | null>(null);
  const hasInitializedRef = useRef(false);
  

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

  // FIX 2: Default to last 30 days instead of today only
  const [dateRange, setDateRange] = useState<{ startDate: string | null; endDate: string | null }>({ startDate: null, endDate: null });
  const [dateRangeInitialized, setDateRangeInitialized] = useState(false);
  const { user: currentUser } = useAuth();
  const isSuperAdmin = currentUser?.role?.toLowerCase() === 'super_admin';

  // FIX 2: Default to last 30 days on initial load
  useEffect(() => {
    if (!dateRangeInitialized) {
      const today = toCompanyTimezone(new Date(), companyTimezone);
      const thirtyDaysAgo = new Date(today);
      thirtyDaysAgo.setDate(today.getDate() - 30);
      setDateRange({
        startDate: format(thirtyDaysAgo, 'yyyy-MM-dd'),
        endDate: format(today, 'yyyy-MM-dd'),
      });
      setDateRangeInitialized(true);
    }
  }, [companyTimezone, dateRangeInitialized]);

  // Calculate date range based on filter period (using company timezone)
  useEffect(() => {
    if (!dateRangeInitialized) return; // Wait for initial date range to be set
    
    if (filterPeriod === 'all' && isSuperAdmin) {
      setDateRange({ startDate: null, endDate: null });
    } else if (filterPeriod === 'today') {
      const today = toCompanyTimezone(new Date(), companyTimezone);
      const todayStr = format(today, 'yyyy-MM-dd');
      setDateRange({ startDate: todayStr, endDate: todayStr });
    } else if (filterPeriod === 'week') {
      const today = toCompanyTimezone(new Date(), companyTimezone);
      const weekStart = new Date(today);
      weekStart.setDate(today.getDate() - today.getDay()); // Start of week
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekStart.getDate() + 6); // End of week
      setDateRange({
        startDate: format(weekStart, 'yyyy-MM-dd'),
        endDate: format(weekEnd, 'yyyy-MM-dd'),
      });
    } else if (filterPeriod === 'month') {
      const today = toCompanyTimezone(new Date(), companyTimezone);
      const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
      const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      setDateRange({
        startDate: format(monthStart, 'yyyy-MM-dd'),
        endDate: format(monthEnd, 'yyyy-MM-dd'),
      });
    } else if (filterPeriod === 'custom') {
      // Custom range is handled by the filter popover
    }
  }, [filterPeriod, isSuperAdmin, companyTimezone]);

  const { data: attendanceData, isLoading } = useQuery<{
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
    // No refetchInterval - updates come via Change Streams SSE
    refetchOnWindowFocus: true, // Keep for safety
  });

  const attendance = attendanceData?.records || [];

  // Get distinct attendance statuses for dynamic filter options
  const distinctStatuses = useMemo(() => {
    return getDistinctAttendanceStatuses(attendance);
  }, [attendance]);

  // Fetch employees for Employee Overview
  const { data: employees } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employees");
      if (!res.ok) throw new Error("Failed to fetch employees");
      return await res.json();
    },
  });

  // Fetch active sessions for Employee Overview
  const { data: activeSessionsData } = useQuery<{
    records: AttendanceWithEmployee[];
  }>({
    queryKey: ["/api/attendance/active"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/attendance?limit=1000");
      if (!res.ok) throw new Error("Failed to fetch active sessions");
      const data = await res.json();
      return { records: data.records || [] };
    },
    // No refetchInterval - updates come via Change Streams SSE
    refetchOnWindowFocus: true, // Keep for safety
  });

  // Get employees with active sessions
  // CRITICAL: Frontend should only render values returned by APIs
  // The backend API already filters active sessions by workDate === today (company timezone)
  // No frontend-side filtering or computation needed
  const activeSessions = activeSessionsData?.records || [];

  // Group by employeeId and get only the most recent active session per employee
  const employeeSessionsMap = new Map<number, AttendanceWithEmployee>();
  activeSessions.forEach(record => {
    const existing = employeeSessionsMap.get(record.employeeId);
    if (!existing || new Date(record.clockIn) > new Date(existing.clockIn)) {
      employeeSessionsMap.set(record.employeeId, record);
    }
  });

  // Convert to array of employees with their most recent active session
  const employeesWithActiveSessions = Array.from(employeeSessionsMap.values())
    .sort((a, b) => new Date(b.clockIn).getTime() - new Date(a.clockIn).getTime())
    .map(record => {
      const employee = employees?.find(emp => emp.id === record.employeeId);
      return employee ? { ...employee, activeSession: record } : null;
    })
    .filter((emp): emp is Employee & { activeSession: AttendanceWithEmployee } => emp !== null);

  // Auto-expand first employee's heatmap on initial load only
  useEffect(() => {
    if (employeesWithActiveSessions.length > 0 && !hasInitializedRef.current) {
      setExpandedEmployeeId(employeesWithActiveSessions[0].id);
      hasInitializedRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeesWithActiveSessions.length]);

  // Check user role for admin access
  // Reuse currentUser from line 114 (from useAuth hook)
  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  // Reuse isSuperAdmin from line 115 (derived from currentUser from useAuth)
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

  // Create a map of deviceId to deviceName for quick lookup
  const deviceMap = useMemo(() => {
    const map = new Map<string, string>();
    devices.forEach((device: any) => {
      if (device.deviceId && device.deviceName) {
        map.set(device.deviceId, device.deviceName);
      }
    });
    return map;
  }, [devices]);


  // Filter attendance records
  const filteredAttendance = useMemo(() => {
    const filtered = (attendance?.filter((record) => {
    // Filter by employee if specified
    if (filterEmployeeId && record.employeeId !== filterEmployeeId) {
      return false;
    }
    
    // Filter by attendanceStatus (not biometricStatus)
    if (filterStatus !== "all") {
      const recordStatus = (record as any).attendanceStatus;
      if (recordStatus !== filterStatus) {
        return false;
      }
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
          
        case 'date':
          const dateTimeA = a.clockIn ? new Date(a.clockIn).getTime() : 0;
          const dateTimeB = b.clockIn ? new Date(b.clockIn).getTime() : 0;
          comparison = dateTimeA - dateTimeB;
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

  // Sync horizontal scroll between header and body
  useEffect(() => {
    const headerEl = headerScrollRef.current;
    const bodyEl = bodyScrollRef.current;
    
    if (!headerEl || !bodyEl) return;
    
    const handleBodyScroll = () => {
      if (headerEl) {
        headerEl.scrollLeft = bodyEl.scrollLeft;
      }
    };
    
    const handleHeaderScroll = () => {
      if (bodyEl) {
        bodyEl.scrollLeft = headerEl.scrollLeft;
      }
    };
    
    bodyEl.addEventListener('scroll', handleBodyScroll);
    headerEl.addEventListener('scroll', handleHeaderScroll);
    
    return () => {
      bodyEl.removeEventListener('scroll', handleBodyScroll);
      headerEl.removeEventListener('scroll', handleHeaderScroll);
    };
  }, [filteredAttendance]);
  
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

  // Export to PDF function
  const handleExportPDF = () => {
    if (filteredAttendance.length === 0) {
      toast({
        title: "No Data to Export",
        description: "There are no attendance records matching the current filters.",
        variant: "destructive",
      });
      return;
    }

    try {
      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      
      // Header
      doc.setFontSize(20);
      doc.setTextColor(47, 140, 255);
      doc.text("Attendance Log Report", pageWidth / 2, 20, { align: "center" });
      
      // Filter information
      doc.setFontSize(10);
      doc.setTextColor(100, 100, 100);
      let filterInfo = [];
      if (filterPeriod !== "all") {
        const periodLabels: Record<string, string> = {
          today: "Today",
          week: "This Week",
          month: "This Month",
        };
        filterInfo.push(`Period: ${periodLabels[filterPeriod] || filterPeriod}`);
      }
      if (filterStatus !== "all") {
        const statusLabels: Record<string, string> = {
          success: "Clocked In",
          clockedOut: "Clocked Out",
          failed: "Absent",
          manual: "Manual",
        };
        filterInfo.push(`Status: ${statusLabels[filterStatus] || filterStatus}`);
      }
      if (filterEmployeeId) {
        const employee = filteredAttendance[0]?.employee;
        if (employee) {
          filterInfo.push(`Employee: ${employee.firstName} ${employee.lastName}`);
        }
      }
      if (filterInfo.length > 0) {
        doc.text(filterInfo.join(" | "), pageWidth / 2, 28, { align: "center" });
      }
      
      // Date range info
      doc.setFontSize(9);
      doc.setTextColor(120, 120, 120);
      let dateRange = format(new Date(), "MMM dd, yyyy");
      if (filteredAttendance.length > 0) {
        try {
          const firstRecord = filteredAttendance[0];
          const lastRecord = filteredAttendance[filteredAttendance.length - 1];
          if (firstRecord?.clockIn && lastRecord?.clockIn) {
            const firstDate = new Date(firstRecord.clockIn);
            const lastDate = new Date(lastRecord.clockIn);
            if (!isNaN(firstDate.getTime()) && !isNaN(lastDate.getTime())) {
              dateRange = `${format(lastDate, "MMM dd, yyyy")} - ${format(firstDate, "MMM dd, yyyy")}`;
            }
          }
        } catch (error) {
          console.error("Error formatting date range:", error);
        }
      }
      doc.text(`Date Range: ${dateRange}`, pageWidth / 2, 34, { align: "center" });
      doc.text(`Total Records: ${filteredAttendance.length}`, pageWidth / 2, 40, { align: "center" });
      
      // Prepare table data
      const tableData = filteredAttendance.map((record) => {
        const employeeName = record.employee
          ? `${record.employee.firstName} ${record.employee.lastName}`
          : `Employee #${record.employeeId}`;
        
        // Helper function to safely format dates
        const safeFormatDate = (dateInput: Date | string | null | undefined, formatStr: string): string => {
          if (!dateInput) return "-";
          try {
            const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
            if (isNaN(date.getTime())) return "Invalid Date";
            // formatInCompanyTimezone signature: (date, formatStr, timezone)
            return formatInCompanyTimezone(date, formatStr, companyTimezone);
          } catch (error) {
            console.error("Error formatting date:", dateInput, error);
            return "Invalid Date";
          }
        };
        
        const clockInDate = safeFormatDate(record.clockIn, "MMM dd, yyyy");
        const clockInTime = safeFormatDate(record.clockIn, "hh:mm a");
        const clockOutDate = safeFormatDate(record.clockOut, "MMM dd, yyyy");
        const clockOutTime = safeFormatDate(record.clockOut, "hh:mm a");
        
        // Calculate duration
        let duration = "-";
        try {
          if (record.clockIn) {
            const start = new Date(record.clockIn);
            if (!isNaN(start.getTime())) {
              if (record.clockOut) {
                const end = new Date(record.clockOut);
                if (!isNaN(end.getTime())) {
                  const diff = end.getTime() - start.getTime();
                  const hours = Math.floor(diff / (1000 * 60 * 60));
                  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
                  duration = `${hours}h ${minutes}m`;
                }
              } else {
                const end = new Date();
                const diff = end.getTime() - start.getTime();
                const hours = Math.floor(diff / (1000 * 60 * 60));
                const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
                duration = `${hours}h ${minutes}m (Active)`;
              }
            }
          }
        } catch (error) {
          console.error("Error calculating duration:", error);
          duration = "-";
        }
        
        // Status
        let status = "Manual";
        if (record.biometricStatus === "success" && !record.clockOut) {
          status = "Clocked In";
        } else if (record.clockOut) {
          status = "Clocked Out";
        } else if (record.biometricStatus === "failed") {
          status = "Absent";
        } else if (record.biometricStatus === "success") {
          status = "Clocked In";
        }
        
        const deviceName = record.deviceId ? deviceMap.get(record.deviceId) || record.deviceId : "N/A";
        
        return [
          employeeName,
          `${clockInDate}\n${clockInTime}`,
          `${clockOutDate}\n${clockOutTime}`,
          duration,
          status,
          deviceName,
        ];
      });
      
      // Generate table
      autoTable(doc, {
        head: [["Employee", "Clock In", "Clock Out", "Duration", "Status", "Device"]],
        body: tableData,
        startY: 45,
        styles: {
          fontSize: 8,
          cellPadding: 2,
          textColor: [0, 0, 0],
        },
        headStyles: {
          fillColor: [47, 140, 255],
          textColor: [255, 255, 255],
          fontStyle: "bold",
          fontSize: 9,
        },
        alternateRowStyles: {
          fillColor: [245, 245, 245],
        },
        columnStyles: {
          0: { cellWidth: 50 },
          1: { cellWidth: 35 },
          2: { cellWidth: 35 },
          3: { cellWidth: 30 },
          4: { cellWidth: 30 },
          5: { cellWidth: 30 },
        },
        margin: { left: 10, right: 10 },
      });
      
      // Footer
      const finalY = (doc as any).lastAutoTable.finalY || pageHeight - 20;
      doc.setFontSize(8);
      doc.setTextColor(150, 150, 150);
      doc.text(
        `Generated on ${format(new Date(), "MMM dd, yyyy 'at' hh:mm a")}`,
        pageWidth / 2,
        finalY + 10,
        { align: "center" }
      );
      
      // Generate filename
      const filename = `attendance-log-${format(new Date(), "yyyy-MM-dd")}.pdf`;
      doc.save(filename);
      
      toast({
        title: "Export Successful",
        description: `PDF exported with ${filteredAttendance.length} records.`,
      });
    } catch (error: any) {
      console.error("Error exporting PDF:", error);
      toast({
        title: "Export Failed",
        description: error.message || "Failed to export attendance log to PDF.",
        variant: "destructive",
      });
    }
  };

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [filterEmployeeId, filterStatus, filterPeriod]);

  // Edit attendance mutation
  const editMutation = useMutation({
    mutationFn: async ({ id, data, isBiometric, isOverride }: { id: number; data: { clockIn?: string; clockOut?: string | null; overrideReason?: string }; isBiometric?: boolean; isOverride?: boolean }) => {
      // Use override endpoints for biometric records or override records
      if (isBiometric && !isOverride) {
        // Create override for biometric record
        const res = await apiRequest("POST", `/api/attendance/override`, {
          originalRecordId: id,
          clockIn: data.clockIn,
          clockOut: data.clockOut,
          overrideReason: data.overrideReason || "Super Admin correction",
        });
        if (!res.ok) {
          const error = await res.json();
          throw new Error(error.error || "Failed to create override");
        }
        return res.json();
      } else if (isOverride) {
        // Update existing override
        const res = await apiRequest("PUT", `/api/attendance/override/${id}`, {
          clockIn: data.clockIn,
          clockOut: data.clockOut,
          overrideReason: data.overrideReason || "Super Admin correction",
        });
        if (!res.ok) {
          const error = await res.json();
          throw new Error(error.error || "Failed to update override");
        }
        return res.json();
      } else {
        // Update non-biometric record
        const res = await apiRequest("PUT", `/api/attendance/${id}`, data);
        if (!res.ok) {
          const error = await res.json();
          throw new Error(error.error || "Failed to update attendance record");
        }
        return await res.json();
      }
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

  // Delete attendance mutation (for override revocation)
  const deleteMutation = useMutation({
    mutationFn: async ({ id, isOverride }: { id: number; isOverride?: boolean }) => {
      // Use override endpoint if it's an override record
      if (isOverride) {
        const res = await apiRequest("DELETE", `/api/attendance/override/${id}`);
        if (!res.ok) {
          const error = await res.json();
          throw new Error(error.error || "Failed to revoke override");
        }
        return await res.json();
      } else {
        // Delete non-override record
        const res = await apiRequest("DELETE", `/api/attendance/${id}`);
        if (!res.ok) {
          const error = await res.json();
          throw new Error(error.error || "Failed to delete attendance record");
        }
        return await res.json();
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      setDeletingRecordId(null);
      toast({
        title: "Success",
        description: "Override revoked successfully",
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

  // Helper functions for datetime string manipulation (YYYY-MM-DDTHH:mm format)
  const formatLocalDateTime = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  };

  const parseLocalDateTime = (dateTimeStr: string): Date => {
    if (!dateTimeStr) {
      const today = toCompanyTimezone(new Date(), companyTimezone);
      today.setHours(9, 0, 0, 0);
      return today;
    }
    const [datePart, timePart] = dateTimeStr.split('T');
    const [year, month, day] = datePart.split('-').map(Number);
    const [hours, minutes] = timePart ? timePart.split(':').map(Number) : [9, 0];
    return new Date(year, month - 1, day, hours, minutes);
  };

  const updateDateOnly = (dateTimeStr: string, newDate: Date, defaultHours: number = 9, defaultMinutes: number = 0): string => {
    if (!dateTimeStr) {
      const dateWithDefault = new Date(newDate);
      dateWithDefault.setHours(defaultHours, defaultMinutes, 0, 0);
      return formatLocalDateTime(dateWithDefault);
    }
    const existing = parseLocalDateTime(dateTimeStr);
    existing.setFullYear(newDate.getFullYear(), newDate.getMonth(), newDate.getDate());
    return formatLocalDateTime(existing);
  };

  const updateTimeOnly = (dateTimeStr: string, hours: number, minutes: number): string => {
    if (!dateTimeStr) {
      const today = toCompanyTimezone(new Date(), companyTimezone);
      today.setHours(hours, minutes, 0, 0);
      return formatLocalDateTime(today);
    }
    const existing = parseLocalDateTime(dateTimeStr);
    existing.setHours(hours, minutes, 0, 0);
    return formatLocalDateTime(existing);
  };

  const extractTimeString = (dateTimeStr: string): string => {
    if (!dateTimeStr) return "";
    const date = parseLocalDateTime(dateTimeStr);
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  };

  const handleEditClick = (record: AttendanceWithEmployee) => {
    // Check if record is biometric or system-generated
    const isBiometric = record.source === 'biometric' || 
                       (record.biometricStatus === 'success' && record.deviceId && record.deviceLogHash);
    const isSystemGenerated = record.source === 'system';
    
    if (isBiometric || isSystemGenerated) {
      // For biometric or system-generated records, show override modal
      setOverrideRecord(record);
    } else {
      // For non-biometric records, open edit dialog directly
      setEditingRecord(record);
      // Convert UTC dates to company timezone for display
      const clockInUTC = new Date(record.clockIn);
      const clockOutUTC = record.clockOut ? new Date(record.clockOut) : null;
      
      // Convert to company timezone and format as local datetime string
      const clockInCompanyTz = toCompanyTimezone(clockInUTC, companyTimezone);
      const clockOutCompanyTz = clockOutUTC ? toCompanyTimezone(clockOutUTC, companyTimezone) : null;
      
      setEditFormData({
        clockIn: formatLocalDateTime(clockInCompanyTz),
        clockOut: clockOutCompanyTz ? formatLocalDateTime(clockOutCompanyTz) : "",
      });
    }
  };

  const handleEditSubmit = () => {
    if (!editingRecord || !editFormData) return;
    
    // Parse local datetime strings and convert to UTC for storage
    const clockInCompanyTz = parseLocalDateTime(editFormData.clockIn);
    const clockOutCompanyTz = editFormData.clockOut ? parseLocalDateTime(editFormData.clockOut) : null;
    
    // Convert to UTC
    const clockInUTC = fromCompanyTimezone(clockInCompanyTz, companyTimezone);
    const clockOutUTC = clockOutCompanyTz ? fromCompanyTimezone(clockOutCompanyTz, companyTimezone) : null;
    
    // CRITICAL: Remove attendanceStatus from payload - it will be derived from clockIn/clockOut duration
    const updateData: any = {
      clockIn: clockInUTC.toISOString(),
      clockOut: clockOutUTC ? clockOutUTC.toISOString() : null,
      overrideReason: "Super Admin correction", // Required for override creation
    };
    
    const isBiometric = editingRecord.source === 'biometric' || 
                       (editingRecord.biometricStatus === 'success' && editingRecord.deviceId && editingRecord.deviceLogHash);
    const isOverride = (editingRecord as any).isOverride === true;
    
    editMutation.mutate({
      id: editingRecord.id,
      data: updateData,
      isBiometric,
      isOverride,
    });
  };

  const handleDeleteConfirm = () => {
    if (deletingRecordId) {
      // Find the record to check if it's an override
      const record = attendance.find(r => r.id === deletingRecordId);
      const isOverride = record ? ((record as any).isOverride === true || (record as any).hasOverride === true) : false;
      deleteMutation.mutate({ id: deletingRecordId, isOverride });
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

  const calculateHours = (clockIn: Date | string, clockOut: Date | string | null): number => {
    if (!clockOut) return 0;
    const start = clockIn instanceof Date ? clockIn : new Date(clockIn);
    const end = clockOut instanceof Date ? clockOut : new Date(clockOut);
    const diff = Math.abs(end.getTime() - start.getTime());
    return diff / (1000 * 60 * 60); // Return hours as decimal number
  };

  return (
    <div className="w-[calc(100%+2rem)] -mx-2 max-w-none">
      {/* Main Container with Two Columns */}
      <div className="flex gap-6 items-start w-full justify-between">
        {/* Left: Attendance Log Container */}
        <div className="flex-1 relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden" style={{ height: '700px', minWidth: 0 }}>
        {/* Background blur effect */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-0 rounded-full w-[256px] h-[256px] top-[116px] pointer-events-none" />
        
        {/* Content Container */}
        <div className="relative flex flex-col gap-[24px] px-[24px] pt-[24px] pb-0 h-full overflow-hidden w-full">
          {/* Header Section */}
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <h2 
              className="text-[16px] leading-[24px] text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Attendance Log
            </h2>
            
            {/* Filter Buttons */}
            <div className="flex items-center gap-[10px]">
              {/* Attendance Calendar Button */}
              <PurpleLiquidButton
                icon={Calendar}
                iconSize={16}
                width={220}
                height={40}
                borderRadius={14}
                data-testid="button-bulk-calendar"
                onClick={() => setLocation("/bulk-calendar")}
              >
                Attendance Calendar
              </PurpleLiquidButton>
              
              {/* Filter Icon Button with Popover */}
              <Popover open={isFilterPopoverOpen} onOpenChange={setIsFilterPopoverOpen}>
                <PopoverTrigger asChild>
                  <button
                    className="relative w-[36px] h-[36px] bg-transparent border-0 rounded-[10px] overflow-hidden shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] flex items-center justify-center cursor-pointer hover:opacity-80 transition-opacity"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    data-testid="button-filter"
                  >
                    {/* Liquid-button border effect */}
                    <div 
                      className="absolute inset-0 z-0 rounded-[10px]"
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
                    
                    {/* Background layers */}
                    <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                    <div className="absolute inset-0 bg-gradient-to-b from-[#b24cff] to-[#ff3fbf] opacity-10 z-0 rounded-[10px]" />
                    
                    <div className="relative z-10 flex items-center justify-center">
                      <Filter className="w-4 h-4 text-[#f9faff]" />
                    </div>
                  </button>
                </PopoverTrigger>
                <PopoverContent 
                  className="w-[400px] bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)] p-0 overflow-hidden relative shadow-lg" 
                  align="start"
                  sideOffset={8}
                  style={{ backgroundImage: "linear-gradient(120.7deg, rgba(47, 140, 255, 0.05) 0%, rgba(0, 0, 0, 0) 50%, rgba(178, 76, 255, 0.05) 100%)" }}
                >
                  {/* Blur effect background */}
                  <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter left-[488px] rounded-full w-[256px] h-[256px] top-[580px] pointer-events-none" />
                  
                  {/* Header */}
                  <div className="relative px-8 pt-4 pb-4 flex items-center justify-between border-b border-[rgba(38,52,83,0.5)]">
                    <h2 
                      className="text-[24px] leading-[32px] text-[#f9faff] font-medium"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Filter
                    </h2>
                    <button 
                      onClick={() => setIsFilterPopoverOpen(false)}
                      className="w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Content */}
                  <div className="px-8 py-6 space-y-8">
                    {/* Select Time Range Section */}
                    <div className="space-y-4">
                      <p 
                        className="text-[14px] leading-[24px] text-[#c3c8d9]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Select Time Range
                      </p>
                      <div className="space-y-3">
                        {[
                          { value: "all", label: isSuperAdmin ? "All Dates" : "All Time" },
                          { value: "today", label: "Today" },
                          { value: "week", label: "This week" },
                          { value: "month", label: "This month" },
                          ...(isSuperAdmin ? [{ value: "custom", label: "Custom Range" }] : []),
                        ].map((option) => (
                          <button
                            key={option.value}
                            onClick={() => setTempFilterPeriod(option.value)}
                            className="flex items-center gap-[10px] w-full"
                          >
                            <div className={`relative w-9 h-9 rounded-[10px] overflow-hidden shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] ${tempFilterPeriod === option.value ? 'bg-gradient-to-br from-[rgba(178,76,255,0.1)] via-[rgba(255,63,191,0.1)] to-[rgba(47,140,255,0.1)]' : 'bg-[rgba(14,22,42,0.6)]'}`}>
                              <div className="absolute inset-0 bg-[rgba(14,22,42,0.8)] rounded-[10px]" />
                              {tempFilterPeriod === option.value && (
                                <div className="absolute inset-0 flex items-center justify-center z-10">
                                  <Check className="w-5 h-5 text-[#f9faff]" />
                                </div>
                              )}
                            </div>
                            <p 
                              className="text-[16px] leading-[20px] text-[#f9faff] font-medium"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                            >
                              {option.label}
                            </p>
                          </button>
                        ))}
                      </div>
                      {/* Custom Date Range Picker (Super Admin only) */}
                      {isSuperAdmin && tempFilterPeriod === 'custom' && (
                        <div className="mt-4 space-y-3">
                          <Label className="text-[12px] text-[#c3c8d9]">Start Date</Label>
                          <DatePicker
                            selected={customDateStart}
                            onChange={(date: Date) => setCustomDateStart(date)}
                            dateFormat="yyyy/MM/dd"
                            className="w-full h-10 rounded-md border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.6)] text-[#f9faff] px-3"
                          />
                          <Label className="text-[12px] text-[#c3c8d9]">End Date</Label>
                          <DatePicker
                            selected={customDateEnd}
                            onChange={(date: Date) => setCustomDateEnd(date)}
                            dateFormat="yyyy/MM/dd"
                            className="w-full h-10 rounded-md border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.6)] text-[#f9faff] px-3"
                          />
                        </div>
                      )}
                    </div>

                    {/* Divider */}
                    <div className="h-px bg-[rgba(38,52,83,0.5)]" />

                    {/* Select Status Section */}
                    <div className="space-y-4">
                      <p 
                        className="text-[14px] leading-[24px] text-[#c3c8d9]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Select Status
                      </p>
                      <div className="space-y-3">
                        {distinctStatuses.map((status) => (
                          <button
                            key={status}
                            onClick={() => setTempFilterStatus(status)}
                            className="flex items-center gap-[10px] w-full"
                          >
                            <div className={`relative w-9 h-9 rounded-[10px] overflow-hidden shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] ${tempFilterStatus === status ? 'bg-gradient-to-br from-[rgba(178,76,255,0.1)] via-[rgba(255,63,191,0.1)] to-[rgba(47,140,255,0.1)]' : 'bg-[rgba(14,22,42,0.6)]'}`}>
                              <div className="absolute inset-0 bg-[rgba(14,22,42,0.8)] rounded-[10px]" />
                              {tempFilterStatus === status && (
                                <div className="absolute inset-0 flex items-center justify-center z-10">
                                  <Check className="w-5 h-5 text-[#f9faff]" />
                                </div>
                              )}
                            </div>
                            <p 
                              className="text-[16px] leading-[20px] text-[#f9faff] font-medium"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                            >
                              {getAttendanceStatusLabel(status)}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Footer */}
                  <div className="px-8 pt-4 pb-6 border-t border-[rgba(38,52,83,0.5)]">
                    <div className="flex gap-[10px]">
                      <button
                        onClick={() => setIsFilterPopoverOpen(false)}
                        className="flex-1 h-[46px] rounded-[14px] bg-[rgba(14,22,42,0.8)] border border-[rgba(255,62,122,0.1)] text-[#ff3e7a] text-[12px] font-medium hover:bg-[rgba(14,22,42,0.9)] transition-colors shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => {
                          setFilterPeriod(tempFilterPeriod);
                          setFilterStatus(tempFilterStatus);
                          // Handle date range for Super Admin
                          if (tempFilterPeriod === 'custom' && customDateStart && customDateEnd) {
                            setDateRange({
                              startDate: customDateStart.toISOString().split('T')[0],
                              endDate: customDateEnd.toISOString().split('T')[0],
                            });
                          } else if (tempFilterPeriod === 'all' && isSuperAdmin) {
                            setDateRange({ startDate: null, endDate: null });
                          } else {
                            setDateRange({ startDate: null, endDate: null });
                          }
                          setIsFilterPopoverOpen(false);
                        }}
                        className="flex-1 h-[46px] rounded-[14px] bg-[rgba(14,22,42,0.8)] text-[#f9faff] text-[12px] font-medium hover:bg-[rgba(14,22,42,0.9)] transition-colors shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]"
                        style={{ 
                          fontFamily: "'Aeonik', sans-serif",
                          backgroundImage: "linear-gradient(164.24deg, rgba(178, 76, 255, 0.1) 0%, rgba(255, 63, 191, 0.1) 50%, rgba(47, 140, 255, 0.1) 100%)"
                        }}
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              
              {/* Export Button */}
              <PurpleLiquidButton
                icon={Download}
                iconSize={16}
                width={40}
                height={40}
                borderRadius={14}
                data-testid="button-export"
                onClick={handleExportPDF}
              />
            </div>
          </div>
          
          {/* Table Container */}
          <div className="relative rounded-[14px] overflow-hidden flex-1 min-h-0 flex flex-col w-full">
            {/* Table Header */}
            <div className="relative bg-[rgba(14,22,42,0.6)] h-[64px] rounded-tl-[14px] rounded-tr-[14px] overflow-hidden">
              <div 
                ref={headerScrollRef}
                className="relative h-full overflow-x-hidden overflow-y-hidden"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
              >
                <div className="relative h-full grid grid-cols-[175px_95px_120px_90px_120px_80px_105px_130px] gap-0 px-4 items-center" style={{ width: '947px' }}>
                <button
                  onClick={() => handleSort('employee')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[14px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Employee
                  <SortArrow field="employee" />
                </button>
                <button
                  onClick={() => handleSort('clockIn')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[14px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Clock in
                  <SortArrow field="clockIn" />
                </button>
                <button
                  onClick={() => handleSort('duration')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[14px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start whitespace-nowrap"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Work Hours
                  <SortArrow field="duration" />
                </button>
                <button
                  onClick={() => handleSort('clockOut')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[14px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Clock out
                  <SortArrow field="clockOut" />
                </button>
                <button
                  onClick={() => handleSort('status')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[14px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Status
                  <SortArrow field="status" />
                </button>
                <button
                  onClick={() => handleSort('date')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[14px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Date
                  <SortArrow field="date" />
                </button>
                {canEditDelete && (
                  <div className="flex items-center gap-6 justify-start">
                    <p
                      className="text-[#c3c8d9] text-[14px] leading-[24px]"
                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                    >
                      Edit
                    </p>
                    <p
                      className="text-[#c3c8d9] text-[14px] leading-[24px]"
                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                    >
                      Delete
                    </p>
                  </div>
                )}
                {!canEditDelete && <div />}
                <div className="pr-8">
                  <button
                    onClick={() => handleSort('device')}
                    className="flex items-center gap-1 text-[#c3c8d9] text-[14px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                    style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 400 }}
                  >
                    Device
                    <SortArrow field="device" />
                  </button>
                </div>
                </div>
              </div>
              {/* Blur effects */}
              <div className="absolute bg-[rgba(178,76,255,0.4)] blur-[100px] filter left-[-19px] rounded-[10px] w-[137px] h-[137px] top-[55.5px] pointer-events-none" />
              <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] filter h-[92px] left-[806px] rounded-[10px] top-[-74px] w-[376px] pointer-events-none" />
            </div>
            
            {/* Table Body */}
          {isLoading ? (
              <div className="space-y-0">
              {[...Array(8)].map((_, i) => (
                  <div key={i} className="h-[44px] bg-[rgba(38,52,83,0.7)]" />
              ))}
            </div>
          ) : filteredAttendance && filteredAttendance.length > 0 ? (
            <>
                <div 
                  ref={bodyScrollRef}
                  className="space-y-0 flex-1 overflow-y-auto overflow-x-hidden min-h-0"
                  style={{ scrollbarWidth: 'thin' }}
                >
                  {filteredAttendance.map((record, index) => {
                    const isEven = index % 2 === 0;
                    const attendanceStatus = (record as any).attendanceStatus || "present";
                    const stateMachineState = (record as any).stateMachineState || "NO_RECORD";
                    const duration = record.clockOut 
                      ? calculateDuration(record.clockIn, record.clockOut)
                      : (attendanceStatus?.toLowerCase() === "absent" || attendanceStatus?.toLowerCase() === "paid_leave")
                        ? attendanceStatus
                        : "Active";
                    
                    return (
                      <div
                      key={record.id} 
                        className={`h-[44px] grid grid-cols-[175px_95px_120px_90px_120px_80px_105px_130px] gap-0 px-4 items-center ${
                          isEven ? "bg-[rgba(38,52,83,0.7)]" : "bg-[rgba(20,27,43,0.7)]"
                        }`}
                        style={{ width: '947px', minWidth: '947px' }}
                      data-testid={`row-attendance-${record.id}`}
                      data-record-id={record.id}
                      >
                        {/* Employee Column */}
                        <div className="flex items-center gap-[10px] justify-start">
                          <div className="relative w-[30px] h-[30px] rounded-full overflow-hidden flex-shrink-0">
                            {/* Liquid-button border effect */}
                            <div 
                              className="absolute inset-0 z-0 rounded-full"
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
                            {record.employee?.photoUrl ? (
                              <img 
                                src={record.employee.photoUrl} 
                                alt={`${record.employee.firstName} ${record.employee.lastName}`}
                                className="w-full h-full object-cover rounded-full relative z-10"
                              />
                            ) : (
                              <div className="w-full h-full bg-[rgba(38,52,83,0.5)] flex items-center justify-center rounded-full relative z-10">
                                <span className="text-[12px] font-semibold text-[#c3c8d9]">
                                  {record.employee?.firstName?.[0]}{record.employee?.lastName?.[0]}
                              </span>
                            </div>
                            )}
                          </div>
                          <Link href={`/employees?view=${record.employeeId}`}>
                            <p 
                              className="text-[12px] leading-[24px] text-[#f9faff] cursor-pointer hover:opacity-80 transition-opacity"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                            >
                              {record.employee?.firstName} {record.employee?.lastName}
                            </p>
                        </Link>
                        </div>
                        
                        {/* Clock in Column */}
                        <div className="flex items-center gap-[8px] justify-start">
                          <p 
                            className="text-[12px] leading-[24px] text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {(() => {
                              const attendanceStatus = (record as any).attendanceStatus || "present";
                              const normalizedStatus = attendanceStatus?.toLowerCase() || "present";
                              if (normalizedStatus === "absent" || normalizedStatus === "paid_leave") {
                                return "—";
                              }
                              return formatInCompanyTimezone(new Date(record.clockIn), "hh:mm a", companyTimezone);
                            })()}
                          </p>
                        </div>
                        
                        {/* Duration Column */}
                        <div className="flex items-center justify-start">
                        {(() => {
                            const attendanceStatus = (record as any).attendanceStatus || "present";
                            
                            // Show sleeping zzz icon if status is absent or paid_leave (regardless of clockOut)
                            const normalizedStatusForIcon = attendanceStatus?.toLowerCase() || "present";
                            if (normalizedStatusForIcon === "absent" || normalizedStatusForIcon === "paid_leave") {
                              return (
                                <div className="flex items-center justify-start">
                                  <div className="relative flex items-center gap-[2px]">
                                    <span 
                                      className="text-[16px] text-[#c3c8d9] relative"
                                      style={{ 
                                        fontFamily: "'Aeonik', sans-serif",
                                        fontWeight: 400,
                                        transform: 'rotate(-5deg)',
                                        display: 'inline-block',
                                        marginRight: '-2px'
                                      }}
                                    >
                                      z
                                    </span>
                                    <span 
                                      className="text-[18px] text-[#c3c8d9] relative"
                                      style={{ 
                                        fontFamily: "'Aeonik', sans-serif",
                                        fontWeight: 400,
                                        transform: 'rotate(0deg)',
                                        display: 'inline-block',
                                        marginRight: '-2px'
                                      }}
                                    >
                                      z
                                    </span>
                                    <span 
                                      className="text-[16px] text-[#c3c8d9] relative"
                                      style={{ 
                                        fontFamily: "'Aeonik', sans-serif",
                                        fontWeight: 400,
                                        transform: 'rotate(5deg)',
                                        display: 'inline-block'
                                      }}
                                    >
                                      z
                                    </span>
                                  </div>
                                </div>
                              );
                            } else if (record.clockOut) {
                              // Show duration for present/half_day with clockOut
                              return (
                                <p 
                                  className="text-[12px] leading-[24px] text-[#f9faff]"
                                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                                >
                                  {duration}
                                </p>
                              );
                            } else {
                              // Default "Active" badge for present/half_day without clockOut
                              return (
                                <div className="relative h-[20px] px-2 overflow-hidden rounded-full">
                                  <div 
                                    className="absolute inset-0 z-0 rounded-full"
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
                                  <div className="absolute inset-0 bg-transparent z-0 rounded-full" />
                                  <div className="relative flex items-center justify-center h-[20px] px-2 z-10">
                                    <p 
                                      className="text-[12px] leading-[16px] text-[#f9faff] relative z-10"
                                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                                    >
                                      Active
                                    </p>
                                  </div>
                                </div>
                              );
                            }
                          })()}
                        </div>
                        
                        {/* Clock out Column */}
                        <div className="flex items-center gap-[8px] justify-start">
                          <p 
                            className="text-[12px] leading-[24px] text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {(() => {
                              const attendanceStatus = (record as any).attendanceStatus || "present";
                              const normalizedStatusForClockOut = attendanceStatus?.toLowerCase() || "present";
                              if (normalizedStatusForClockOut === "absent" || normalizedStatusForClockOut === "paid_leave") {
                                return "—";
                              }
                              return record.clockOut ? formatInCompanyTimezone(new Date(record.clockOut), "hh:mm a", companyTimezone) : "—";
                            })()}
                          </p>
                        </div>
                        
                        {/* Status Column */}
                        <div className="flex items-center justify-start gap-2">
                          {/* FIX 4: Show override badge if record is overridden */}
                          {(record as any).hasOverride === true || (record as any).isOverride === true ? (
                            <div className="relative h-[28px] inline-flex items-center justify-center">
                              <div className="relative bg-[rgba(178,76,255,0.2)] border border-[rgba(178,76,255,0.4)] flex items-center justify-center px-[10px] py-[6px] rounded-full whitespace-nowrap h-full">
                                <p className="text-[10px] text-[#d08cff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                                  Overridden
                                </p>
                              </div>
                            </div>
                          ) : null}
                          {(() => {
                            const attendanceStatus = (record as any).attendanceStatus || "present";
                            // Normalize status to lowercase for comparison
                            const normalizedStatus = attendanceStatus?.toLowerCase() || "present";
                            const isClockedIn = record.biometricStatus === "success" && !record.clockOut;
                            const isClockedOut = record.clockOut !== null && record.clockOut !== undefined;
                            
                            // Calculate hours worked to check for half day
                            const hoursWorked = isClockedOut 
                              ? calculateHours(record.clockIn, record.clockOut)
                              : 0;
                            const isHalfDay = hoursWorked >= 4.4 && hoursWorked <= 4.6; // Allow small margin for rounding
                            
                            // Show Absent or Paid Leave badge if status is absent or paid_leave (regardless of clockOut)
                            if (normalizedStatus === "absent") {
                              return (
                                <div className="relative h-[28px] inline-flex items-center justify-center">
                                  <div className="relative bg-[rgba(255,62,122,0.2)] overflow-hidden rounded-full flex items-center justify-center px-[13px] py-[7px] whitespace-nowrap h-full">
                                    <div 
                                      className="absolute inset-0 z-0 rounded-full"
                                      style={{
                                        padding: '1px',
                                        background: 'linear-gradient(-45deg, rgba(255,62,122,0.4) 0%, rgba(255,62,122,0.15) 25%, rgba(255,62,122,0.05) 50%, rgba(255,62,122,0.15) 75%, rgba(255,62,122,0.4) 100%)',
                                        WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                        WebkitMaskComposite: 'xor',
                                        mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                        maskComposite: 'exclude',
                                        pointerEvents: 'none'
                                      }}
                                    />
                                    <p 
                                      className="text-xs text-[#ff3e7a] relative z-10 capitalize"
                                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                                    >
                                      Absent
                                    </p>
                                  </div>
                                </div>
                              );
                            } else if (normalizedStatus === "paid_leave" || normalizedStatus === "paidleave") {
                              return (
                                <div className="relative h-[28px] inline-flex items-center justify-center">
                                  <div className="relative bg-[rgba(168,85,247,0.2)] overflow-hidden rounded-full flex items-center justify-center px-[13px] py-[7px] whitespace-nowrap h-full">
                                    <div 
                                      className="absolute inset-0 z-0 rounded-full"
                                      style={{
                                        padding: '1px',
                                        background: 'linear-gradient(-45deg, rgba(168,85,247,0.4) 0%, rgba(168,85,247,0.15) 25%, rgba(168,85,247,0.05) 50%, rgba(168,85,247,0.15) 75%, rgba(168,85,247,0.4) 100%)',
                                        WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                        WebkitMaskComposite: 'xor',
                                        mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                        maskComposite: 'exclude',
                                        pointerEvents: 'none'
                                      }}
                                    />
                                    <p 
                                      className="text-xs text-[#a855f7] relative z-10 capitalize"
                                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                                    >
                                      Paid Leave
                                    </p>
                                  </div>
                                </div>
                              );
                            } else if (isClockedOut && isHalfDay) {
                              // Half Day - Orange/Yellow badge (when clocked out and has worked 4.5 hours)
                              return (
                                <div className="relative h-[28px] inline-flex items-center justify-center">
                                  <div className="relative bg-[rgba(255,165,0,0.2)] overflow-hidden rounded-full flex items-center justify-center px-[13px] py-[7px] whitespace-nowrap h-full">
                                    <div 
                                      className="absolute inset-0 z-0 rounded-full"
                                      style={{
                                        padding: '1px',
                                        background: 'linear-gradient(-45deg, rgba(255,165,0,0.4) 0%, rgba(255,165,0,0.15) 25%, rgba(255,165,0,0.05) 50%, rgba(255,165,0,0.15) 75%, rgba(255,165,0,0.4) 100%)',
                                        WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                        WebkitMaskComposite: 'xor',
                                        mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                        maskComposite: 'exclude',
                                        pointerEvents: 'none'
                                      }}
                                    />
                                    <p 
                                      className="text-xs text-[#ffb84d] relative z-10 capitalize"
                                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                                    >
                                      Half Day
                                    </p>
                                  </div>
                                </div>
                              );
                            } else if (isClockedIn) {
                              // Clocked In - Green badge
                              return (
                                <div className="relative h-[28px] inline-flex items-center justify-center">
                                  <div className="relative bg-[rgba(92,255,113,0.2)] border border-[rgba(92,255,113,0.4)] flex items-center justify-center px-[13px] py-[7px] rounded-full whitespace-nowrap h-full">
                                    <p className="text-xs text-[#c4ffd0]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                      Clocked In
                                    </p>
                                  </div>
                                </div>
                              );
                            } else if (isClockedOut) {
                              // Clocked Out - Blue badge
                              return (
                                <div className="relative h-[28px] inline-flex items-center justify-center">
                                  <div className="relative bg-[rgba(47,140,255,0.2)] border border-[rgba(47,140,255,0.4)] flex items-center justify-center px-[13px] py-[7px] rounded-full whitespace-nowrap h-full">
                                    <p className="text-xs text-[#76b4ff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                      Clocked Out
                                    </p>
                                  </div>
                                </div>
                              );
                            } else {
                              // Default fallback (shouldn't normally happen)
                              return null;
                            }
                          })()}
                        </div>
                        
                        {/* Date Column */}
                        <div className="flex items-center justify-start">
                          <p 
                            className="text-[12px] leading-[24px] text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {formatInCompanyTimezone(new Date(record.clockIn), "MM/dd/yyyy", companyTimezone)}
                          </p>
                        </div>
                        
                        {/* Actions Column (if canEditDelete) */}
                        {canEditDelete && isSuperAdmin ? (
                          <div className="flex items-center gap-4 justify-start">
                            {/* Show "Create Override" for biometric records without override, "Edit Override" for override records, "Edit" for manual records */}
                            {record.source === 'biometric' && !(record as any).hasOverride && (record as any).isOverride !== true ? (
                              <button
                                onClick={() => handleEditClick(record)}
                                className="relative h-8 w-8 flex items-center justify-center rounded-full overflow-hidden hover:opacity-80 transition-opacity bg-transparent"
                                data-testid={`button-create-override-${record.id}`}
                                title="Create Override"
                              >
                                {/* Liquid-button border effect */}
                                <div 
                                  className="absolute inset-0 z-0 rounded-full"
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
                                
                                {/* Background layer */}
                                <div className="absolute inset-[1px] bg-[rgba(16,23,43,0.8)] z-0 rounded-full" />
                                
                                <Pencil className="h-4 w-4 text-[#c3c8d9] relative z-10" />
                              </button>
                            ) : (
                              <button
                                onClick={() => handleEditClick(record)}
                                className="relative h-8 w-8 flex items-center justify-center rounded-full overflow-hidden hover:opacity-80 transition-opacity bg-transparent"
                                data-testid={`button-edit-${record.id}`}
                                title="Edit"
                              >
                                {/* Liquid-button border effect */}
                                <div 
                                  className="absolute inset-0 z-0 rounded-full"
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
                                
                                {/* Background layer */}
                                <div className="absolute inset-[1px] bg-[rgba(16,23,43,0.8)] z-0 rounded-full" />
                                
                                <Pencil className="h-4 w-4 text-[#c3c8d9] relative z-10" />
                              </button>
                            )}
                            {/* Show "Revoke Override" only if override exists */}
                            {(record as any).isOverride === true || (record as any).originalRecordId ? (
                              <button
                                onClick={() => setDeletingRecordId(record.id)}
                                className="relative h-8 w-8 flex items-center justify-center rounded-full overflow-hidden hover:opacity-80 transition-opacity bg-transparent"
                                data-testid={`button-revoke-override-${record.id}`}
                                title="Revoke Override"
                              >
                                {/* Liquid-button border effect */}
                                <div 
                                  className="absolute inset-0 z-0 rounded-full"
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
                                
                                {/* Background layer */}
                                <div className="absolute inset-[1px] bg-[rgba(16,23,43,0.8)] z-0 rounded-full" />
                                
                                <Trash2 className="h-4 w-4 text-[#ef4444] relative z-10" />
                              </button>
                            ) : null}
                          </div>
                        ) : (
                          <div />
                        )}
                        
                        {/* Device Column */}
                        <div className="pr-8 overflow-hidden">
                          <p 
                            className="text-[12px] leading-[24px] text-[#f9faff] break-words"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {record.deviceId ? (deviceMap.get(record.deviceId) || record.deviceId) : "N/A"}
                          </p>
                        </div>
            </div>
                    );
                  })}
                </div>
          </>
          ) : (
            <div className="text-center py-12">
                <div className="w-16 h-16 rounded-full bg-[rgba(38,52,83,0.5)] mx-auto mb-4 flex items-center justify-center">
                  <Clock className="h-8 w-8 text-[#c3c8d9]" />
                </div>
                <p className="text-[14px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  No attendance records found
                </p>
              </div>
            )}
          </div>
          
          {/* Pagination - Inside Content Container, after table */}
          {attendanceData && attendanceData.total > 0 && (
            <div className="mt-4 flex items-center justify-between flex-wrap gap-4 pb-[24px] relative z-10 flex-shrink-0">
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
                      window.scrollTo({ top: 0, behavior: 'smooth' });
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
                          window.scrollTo({ top: 0, behavior: 'smooth' });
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
                      window.scrollTo({ top: 0, behavior: 'smooth' });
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

        {/* Right: Employee Overview Container */}
        <div 
          className="relative w-[380px] rounded-2xl bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] transition-all duration-300 flex-shrink-0 ml-auto"
          style={{
            height: '700px',
            overflow: expandedEmployeeId ? 'auto' : 'hidden',
            marginRight: '-78px', // Negative margin to push it further right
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
          <div className="relative p-6 flex flex-col gap-4 z-10 h-full">
            {/* Header */}
            <div className="flex flex-col gap-0 flex-shrink-0">
              <div className="flex items-start gap-2.5">
                <div className="relative w-10 h-10 rounded-[10px] shadow-lg">
                  {/* Glow effect behind the button */}
                  <div className="absolute inset-0 bg-gradient-to-b from-[rgba(255,63,191,0.4)] to-[rgba(178,76,255,0.4)] blur-lg opacity-60 rounded-[10px] -z-10" />
                  <div className="absolute inset-0.5 bg-[#050814] rounded-[10px] flex items-center justify-center">
                    <UsersIcon className="w-5 h-5 text-[#f9faff]" />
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
            {/* Employee List */}
            {employeesWithActiveSessions.length > 0 ? (
              <div className="flex-1 overflow-y-auto space-y-3 pr-2 employee-overview-scrollbar min-h-0">
                {employeesWithActiveSessions.map((employee) => {
                  const clockInTime = employee.activeSession.clockIn;
                  const clockInDate = new Date(clockInTime);
                  const duration = calculateDuration(clockInTime, null);
                  const isExpanded = expandedEmployeeId === employee.id;
                  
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
                              Clocked in {format(clockInDate, "hh:mm a")}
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
                          <div className="relative bg-[rgba(92,255,113,0.2)] px-4 py-1.5 rounded-full z-10">
                            <p className="text-xs text-[#c4ffd0]" style={{ fontFamily: "'Aeonik'" }}>
                              Active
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
                        {isExpanded && (
                          <AttendanceHeatmap 
                            variant="employee"
                            employeeId={employee.id}
                            rows={5}
                            columns={6}
                            cellSize={38}
                            gap={8}
                            days={30}
                            className="w-full"
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center flex-1">
                <div className="relative w-16 h-16 mb-4">
                  <div className="absolute inset-0 bg-[rgba(255,63,191,0.2)] blur-lg rounded-full" />
                  <div className="relative w-full h-full flex items-center justify-center">
                    <ActivityIcon className="w-8 h-8 text-[#ff7bd4]" />
                  </div>
                </div>
                <p className="text-sm text-[#8a90a3] text-center" style={{ fontFamily: "'Aeonik'" }}>
                  Add more employees to see them here
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Edit Attendance Dialog */}
      <Dialog open={!!editingRecord} onOpenChange={(open) => !open && setEditingRecord(null)}>
        <DialogContent className="max-w-[524px] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-visible">
          <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[524px] min-h-[600px] rounded-[14px] overflow-visible flex flex-col">
            {/* Background layers */}
            <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
            
            {/* Blue blur effect */}
            <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter left-[488px] rounded-full w-[256px] h-[256px] top-[580px] pointer-events-none" />
            
            {/* Content */}
            <div className="relative w-full min-h-[600px] flex flex-col">
              {/* Header */}
              <div className="relative px-[32px] pt-[16px]">
                <DialogHeader className="p-0">
                  <DialogTitle 
                    className="text-[24px] leading-[32px] text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                  >
                    Edit Attendance Record
                  </DialogTitle>
                  <DialogDescription 
                    className="text-[14px] leading-[24px] text-[#c3c8d9]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Update the clock-in and clock-out times for this attendance record.
                  </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-1">
                
                {/* Close Button */}
                <DialogClose className="absolute right-[20px] top-[20px] w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors z-10">
                  <X className="w-6 h-6" />
                </DialogClose>
              </div>
              
              </div>
              
              {/* Divider */}
              <div className="absolute left-1/2 top-[92px] -translate-x-1/2 w-[460px]">
                <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
              </div>
              
              {/* Form */}
              {editingRecord && editFormData ? (
                <div className="relative flex-1 flex flex-col px-[32px] pt-[21px] pb-[40px]">
                  {/* Section Header */}
                  <div className="mb-4">
                    <h3 
                      className="text-[16px] leading-[24px] text-[#ffffff] font-medium"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Attendance Time
                    </h3>
                  </div>

                  {/* Clock In Field */}
                  <div className="mb-[15px]">
                    <Label 
                      htmlFor="edit-clockIn"
                      className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Clock In
                    </Label>
                    <div className="grid grid-cols-2 gap-[10px]">
                      {/* Date Input */}
                      <div className="relative">
                        <DatePicker
                          selected={editFormData.clockIn ? parseLocalDateTime(editFormData.clockIn) : null}
                          onChange={(date) => {
                            if (date) {
                              const updated = updateDateOnly(editFormData.clockIn, date, 9, 0);
                              setEditFormData({ ...editFormData, clockIn: updated });
                            } else {
                              setEditFormData({ ...editFormData, clockIn: "" });
                            }
                          }}
                          dateFormat="MM/dd/yyyy"
                          placeholderText="MM/DD/YYYY"
                          wrapperClassName="w-full"
                          popperPlacement="bottom-start"
                          allowSameDay
                          strictParsing={false}
                          data-testid="edit-input-clock-in-date"
                        />
                        <Calendar 
                          className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                        />
                      </div>
                      {/* Time Input */}
                      <div className="relative">
                        <DatePicker
                          selected={editFormData.clockIn ? parseLocalDateTime(editFormData.clockIn) : null}
                          onChange={(date) => {
                            if (date) {
                              const updated = updateTimeOnly(editFormData.clockIn, date.getHours(), date.getMinutes());
                              setEditFormData({ ...editFormData, clockIn: updated });
                            } else {
                              // If cleared, set to today with default time
                              const today = toCompanyTimezone(new Date(), companyTimezone);
                              today.setHours(9, 0, 0, 0);
                              const updated = formatLocalDateTime(today);
                              setEditFormData({ ...editFormData, clockIn: updated });
                            }
                          }}
                          showTimeSelect
                          showTimeSelectOnly
                          timeIntervals={1}
                          timeCaption="Time"
                          dateFormat="h:mm aa"
                          placeholderText="HH:MM"
                          wrapperClassName="w-full"
                          popperPlacement="bottom-start"
                          data-testid="edit-input-clock-in-time"
                        />
                        <Clock 
                          className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                        />
                      </div>
                    </div>
                  </div>
                  
                  {/* Clock Out Field */}
                  <div className="mb-[15px]">
                    <Label 
                      htmlFor="edit-clockOut"
                      className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Clock Out (leave empty if still active)
                    </Label>
                    <div className="grid grid-cols-2 gap-[10px]">
                      {/* Date Input */}
                      <div className="relative">
                        <DatePicker
                          selected={editFormData.clockOut ? parseLocalDateTime(editFormData.clockOut) : null}
                          onChange={(date) => {
                            if (date) {
                              const updated = updateDateOnly(editFormData.clockOut, date, 17, 0);
                              setEditFormData({ ...editFormData, clockOut: updated });
                            } else {
                              setEditFormData({ ...editFormData, clockOut: "" });
                            }
                          }}
                          dateFormat="MM/dd/yyyy"
                          placeholderText="MM/DD/YYYY"
                          wrapperClassName="w-full"
                          popperPlacement="top-start"
                          allowSameDay
                          strictParsing={false}
                          data-testid="edit-input-clock-out-date"
                        />
                        <Calendar 
                          className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                        />
                      </div>
                      {/* Time Input */}
                      <div className="relative">
                        <DatePicker
                          selected={editFormData.clockOut ? parseLocalDateTime(editFormData.clockOut) : null}
                          onChange={(date) => {
                            if (date) {
                              const updated = updateTimeOnly(editFormData.clockOut, date.getHours(), date.getMinutes());
                              setEditFormData({ ...editFormData, clockOut: updated });
                            } else {
                              // If cleared, set to empty
                              setEditFormData({ ...editFormData, clockOut: "" });
                            }
                          }}
                          showTimeSelect
                          showTimeSelectOnly
                          timeIntervals={1}
                          timeCaption="Time"
                          dateFormat="h:mm aa"
                          placeholderText="HH:MM"
                          wrapperClassName="w-full"
                          popperPlacement="top-start"
                          data-testid="edit-input-clock-out-time"
                        />
                        <Clock 
                          className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                        />
                      </div>
                    </div>
                  </div>
                  
                  {/* Divider */}
                  <div className="mb-6">
                    <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
                  </div>
                  
                  {/* Action Buttons */}
                  <div className="flex gap-[10px] items-center justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRecord(null);
                        setEditFormData(null);
                      }}
                      className="relative h-[46px] w-[163px] bg-transparent border-0 rounded-[14px] text-xs hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,62,122,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                    >
                      {/* Red liquid-button border effect */}
                      <div 
                        className="absolute inset-0 rounded-[14px] z-0"
                        style={{
                          padding: '1px',
                          background: 'linear-gradient(-45deg, rgba(255,62,122,0.4) 0%, rgba(255,62,122,0.15) 25%, rgba(255,62,122,0.05) 50%, rgba(255,62,122,0.15) 75%, rgba(255,62,122,0.4) 100%)',
                          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                          WebkitMaskComposite: 'xor',
                          mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                          maskComposite: 'exclude',
                          pointerEvents: 'none'
                        }}
                      />
                      
                      {/* Background layers */}
                      <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[14px]" />
                      <div className="absolute inset-0 bg-gradient-to-b from-[#ff3e7a] to-[#ff5c8f] opacity-10 z-0 rounded-[14px]" />
                      
                      <span className="relative z-10 text-[#ff3e7a]">Cancel</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleEditSubmit}
                      disabled={editMutation.isPending}
                      className="relative h-[46px] w-[163px] bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#f9faff] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                    >
                      {/* Liquid-button border effect */}
                      <div 
                        className="absolute inset-0 rounded-[14px] z-0"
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
                      <span className="relative z-10">{editMutation.isPending ? "Saving..." : "Save Changes"}</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <DeleteConfirmDialog
        open={!!deletingRecordId}
        onOpenChange={(open) => !open && setDeletingRecordId(null)}
        onConfirm={handleDeleteConfirm}
        title="Delete Attendance Record"
        description="Are you sure you want to delete this attendance record? This action cannot be undone."
      />

      {/* Attendance Override Modal */}
      <AttendanceOverrideModal
        open={!!overrideRecord}
        onOpenChange={(open) => {
          if (!open) {
            setOverrideRecord(null);
          }
        }}
        record={overrideRecord}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
          queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
          toast({
            title: "Success",
            description: "Override record created successfully",
          });
        }}
        onError={(error) => {
          toast({
            title: "Override Failed",
            description: error || "Failed to create override record",
            variant: "destructive",
          });
        }}
      />
    </div>
  );
}
