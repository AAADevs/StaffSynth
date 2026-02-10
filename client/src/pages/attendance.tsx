import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Calendar, Download, Filter, Clock, User, Pencil, Trash2, ArrowRight, ArrowLeft, X, Check, Users as UsersIcon, Activity as ActivityIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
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
import { StatusBadge } from "@/components/attendance/StatusBadge";
import { AttendanceTable } from "@/components/attendance/AttendanceTable";
import { ErrorBoundary } from "@/components/ErrorBoundary";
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
  const [editingRecord, setEditingRecord] = useState<AttendanceWithEmployee | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<AttendanceWithEmployee | null>(null);
  const [deleteReason, setDeleteReason] = useState<string>("");
  const [editFormData, setEditFormData] = useState<{
    clockIn: string;
    clockOut: string;
    attendanceStatus: string;
    reason: string;
  } | null>(null);
  const [overrideRecord, setOverrideRecord] = useState<AttendanceWithEmployee | null>(null);
  const [expandedEmployeeId, setExpandedEmployeeId] = useState<number | null>(null);
  const [customDateStart, setCustomDateStart] = useState<Date | null>(null);
  const [customDateEnd, setCustomDateEnd] = useState<Date | null>(null);
  const [isExportDialogOpen, setIsExportDialogOpen] = useState(false);
  const [exportStartDate, setExportStartDate] = useState<Date | null>(null);
  const [exportEndDate, setExportEndDate] = useState<Date | null>(null);
  const [isExporting, setIsExporting] = useState(false);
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
  const { user: currentUser } = useAuth();
  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = normalizedRole === 'super_admin';
  const isAdminOrSuperAdmin = normalizedRole === "admin" || normalizedRole === "super_admin";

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

  // Calculate initial date range immediately (matching Dashboard)
  const initialDateRange = useMemo(() => {
      const today = toCompanyTimezone(new Date(), companyTimezone);
    const startDate = new Date(today);
    startDate.setDate(startDate.getDate() - 30);
    return {
      startDate: format(startDate, 'yyyy-MM-dd'),
        endDate: format(today, 'yyyy-MM-dd'),
    };
  }, [companyTimezone]);
  
  const [dateRange, setDateRange] = useState<{ startDate: string | null; endDate: string | null }>(initialDateRange);
  const [dateRangeInitialized, setDateRangeInitialized] = useState(true);

  // Calculate date range based on filter period (using company timezone)
  useEffect(() => {
    // Always use explicit date range to match Dashboard behavior
    if (filterPeriod === 'all' && isSuperAdmin) {
      // For super admin with 'all', still send date range to ensure consistent filtering
      // Use a very wide range (e.g., last year) instead of null
      const today = toCompanyTimezone(new Date(), companyTimezone);
      const startDate = new Date(today);
      startDate.setFullYear(startDate.getFullYear() - 1); // Last year
      setDateRange({
        startDate: format(startDate, 'yyyy-MM-dd'),
        endDate: format(today, 'yyyy-MM-dd'),
      });
    } else if (filterPeriod === 'all' && !isSuperAdmin) {
      // For non-super admin, use last 30 days (same as Dashboard)
      setDateRange(initialDateRange);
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
  }, [filterPeriod, isSuperAdmin, companyTimezone, initialDateRange]);

  const { data: attendanceData, isLoading } = useQuery<{
    records: AttendanceWithEmployee[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>({
    queryKey: ["/api/attendance", currentPage, pageSize, dateRange.startDate, dateRange.endDate, filterEmployeeId],
    queryFn: async () => {
      const effectivePage = filterEmployeeId ? 1 : currentPage;
      const effectiveLimit = filterEmployeeId ? 10000 : pageSize;
      let url = `/api/attendance?page=${effectivePage}&limit=${effectiveLimit}`;
      if (filterEmployeeId) {
        url += `&employeeId=${filterEmployeeId}`;
      }
      if (dateRange.startDate && dateRange.endDate) {
        url += `&startDate=${dateRange.startDate}&endDate=${dateRange.endDate}`;
      }
      const res = await apiRequest("GET", url);
      if (!res.ok) throw new Error("Failed to fetch attendance records");
      // Backend already sorts by workDate: -1, clockIn: -1, so return data directly
      return await res.json();
    },
    // No refetchInterval - updates come via Change Streams SSE
    refetchOnWindowFocus: true, // Keep for safety
  });

  const attendance = attendanceData?.records || [];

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

  // Fetch recent punches for Employee Overview
  const { data: recentPunches = [] } = useQuery<AttendanceWithEmployee[]>({
    queryKey: ["/api/attendance/recent", 50],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/attendance/recent?limit=50");
      if (!res.ok) throw new Error("Failed to fetch recent attendance");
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

  // Build list of employees sorted by most recent punch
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
      return {
        ...employee,
        recentPunch,
        punchTimeValue,
      };
    })
    .sort((a, b) => b.punchTimeValue - a.punchTimeValue);

  // Auto-expand first employee's heatmap on initial load only
  useEffect(() => {
    if (employeesWithRecentPunches.length > 0 && !hasInitializedRef.current) {
      setExpandedEmployeeId(employeesWithRecentPunches[0].id);
      hasInitializedRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeesWithRecentPunches.length]);

  // Check user role for admin access
  const isAdmin = normalizedRole === "admin" || normalizedRole === "company_admin";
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
    const workDateToKey = (value: unknown): number | null => {
      if (!value) return null;
      if (typeof value === "string") {
        const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
          const [, year, month, day] = match;
          return Number(year) * 10000 + Number(month) * 100 + Number(day);
        }
        return null;
      }
      if (value instanceof Date) {
        return value.getUTCFullYear() * 10000 + (value.getUTCMonth() + 1) * 100 + value.getUTCDate();
      }
      const parsed = new Date(String(value));
      if (isNaN(parsed.getTime())) return null;
      return parsed.getUTCFullYear() * 10000 + (parsed.getUTCMonth() + 1) * 100 + parsed.getUTCDate();
    };

    const getCompanyDateKey = (date: Date): number => {
      const str = format(date, "yyyy-MM-dd");
      return workDateToKey(str) ?? 0;
    };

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
      const recordWorkDateKey = workDateToKey((record as any).workDate);
      if (!recordWorkDateKey) return true; // Safe fallback if workDate missing
      const now = toCompanyTimezone(new Date(), companyTimezone);

      if (filterPeriod === "today") {
        const todayKey = getCompanyDateKey(now);
        if (recordWorkDateKey !== todayKey) return false;
      } else if (filterPeriod === "week") {
        const weekStart = new Date(now);
        weekStart.setDate(weekStart.getDate() - weekStart.getDay());
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);
        const startKey = getCompanyDateKey(weekStart);
        const endKey = getCompanyDateKey(weekEnd);
        if (recordWorkDateKey < startKey || recordWorkDateKey > endKey) return false;
      } else if (filterPeriod === "month") {
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        const startKey = getCompanyDateKey(monthStart);
        const endKey = getCompanyDateKey(monthEnd);
        if (recordWorkDateKey < startKey || recordWorkDateKey > endKey) return false;
      }
    }
    
    return true;
    }) || []).slice();
    
    // STEP 1: Filter out duplicate rows - if override exists, hide original biometric record
    // Group records by originalRecordId or deviceLogHash
    const recordMap = new Map<string, AttendanceWithEmployee[]>();
    const overrideIds = new Set<number>();
    
    // First pass: identify all override records and their original IDs
    filtered.forEach((record) => {
      const isOverride = (record as any).isOverride === true;
      const originalRecordId = (record as any).originalRecordId;
      const deviceLogHash = (record as any).deviceLogHash;
      
      if (isOverride && originalRecordId) {
        overrideIds.add(originalRecordId);
      }
      
      // Group by originalRecordId if override, or by deviceLogHash if biometric
      const groupKey = isOverride && originalRecordId 
        ? `override-${originalRecordId}`
        : deviceLogHash 
        ? `hash-${deviceLogHash}`
        : `id-${record.id}`;
        
      if (!recordMap.has(groupKey)) {
        recordMap.set(groupKey, []);
      }
      recordMap.get(groupKey)!.push(record);
    });
    
    // Second pass: filter - prefer override if exists, otherwise keep original
    const deduplicated: AttendanceWithEmployee[] = [];
    recordMap.forEach((records) => {
      // Find override record if exists
      const overrideRecord = records.find(r => (r as any).isOverride === true);
      const originalRecord = records.find(r => (r as any).isOverride !== true);
      
      if (overrideRecord) {
        // If override exists, only show override
        deduplicated.push(overrideRecord);
      } else if (originalRecord) {
        // If no override, show original (but only if it's not overridden by another record)
        const recordId = originalRecord.id;
        if (!overrideIds.has(recordId)) {
          deduplicated.push(originalRecord);
        }
      } else {
        // Fallback: add all records if no override/original distinction
        deduplicated.push(...records);
      }
    });
    
    const finalFiltered = deduplicated;
    
    // Sorting is now handled by AttendanceTable component (latest first by workDate, then clockIn)
    return finalFiltered;
  }, [attendance, filterEmployeeId, filterStatus, filterPeriod]);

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
  
  const loadImageAsDataUrl = async (url: string): Promise<string | null> => {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const blob = await response.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
        reader.readAsDataURL(blob);
      });
    } catch (error) {
      console.warn("Failed to load logo for PDF:", error);
      return null;
    }
  };

  const getExportRangeDefaults = () => {
    if (dateRange.startDate && dateRange.endDate) {
      return {
        start: new Date(dateRange.startDate),
        end: new Date(dateRange.endDate),
      };
    }
    const today = toCompanyTimezone(new Date(), companyTimezone);
    const startDate = new Date(today);
    startDate.setDate(startDate.getDate() - 30);
    return { start: startDate, end: today };
  };

  const openExportDialog = () => {
    const defaults = getExportRangeDefaults();
    setExportStartDate(defaults.start);
    setExportEndDate(defaults.end);
    setIsExportDialogOpen(true);
  };

  // Export to PDF function
  const handleExportPDF = async (range?: { startDate: Date; endDate: Date }) => {
    if (filteredAttendance.length === 0) {
      toast({
        title: "No Data to Export",
        description: "There are no attendance records matching the current filters.",
        variant: "destructive",
      });
      return;
    }

    try {
      setIsExporting(true);
      const themeColor: [number, number, number] = [47, 140, 255];
      const mutedText: [number, number, number] = [120, 120, 120];
      const lightRow: [number, number, number] = [245, 248, 255];

      const exportRange = range ?? (() => {
        const defaults = getExportRangeDefaults();
        return { startDate: defaults.start, endDate: defaults.end };
      })();

      const rangeStart = new Date(exportRange.startDate);
      rangeStart.setHours(0, 0, 0, 0);
      const rangeEnd = new Date(exportRange.endDate);
      rangeEnd.setHours(23, 59, 59, 999);

      const exportRecords = filteredAttendance.filter((record) => {
        const baseDate = record.clockIn || (record as any).workDate || record.clockOut;
        if (!baseDate) return false;
        const date = baseDate instanceof Date ? baseDate : new Date(baseDate);
        if (isNaN(date.getTime())) return false;
        const zoned = toCompanyTimezone(date, companyTimezone);
        return zoned >= rangeStart && zoned <= rangeEnd;
      });

      if (exportRecords.length === 0) {
        toast({
          title: "No Data in Range",
          description: "No attendance records found for the selected date range.",
          variant: "destructive",
        });
        return;
      }

      const doc = new jsPDF({ unit: "pt", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const headerHeight = 56;
      const logoDataUrl = companyLogoUrl ? await loadImageAsDataUrl(companyLogoUrl) : null;
      const reportTitle = companySettings?.companyName
        ? `${companySettings.companyName} Attendance Log`
        : "Attendance Log Report";
      const formatDateLabel = (date: Date) => formatInCompanyTimezone(date, "MMM dd, yyyy", companyTimezone);
      const rangeLabel = `${formatDateLabel(rangeStart)} - ${formatDateLabel(rangeEnd)}`;
      
      const getImageFormat = (dataUrl: string) => (dataUrl.includes("image/jpeg") ? "JPEG" : "PNG");

      const drawHeader = (pageNumber: number) => {
        doc.setFillColor(8, 13, 31);
        doc.rect(0, 0, pageWidth, headerHeight, "F");
        doc.setFontSize(16);
        doc.setTextColor(...themeColor);

        if (logoDataUrl) {
          const logoSize = 24;
          doc.addImage(logoDataUrl, getImageFormat(logoDataUrl), 24, 16, logoSize, logoSize);
          doc.text(reportTitle, 24 + logoSize + 10, 32);
        } else {
          doc.text(reportTitle, 24, 32);
        }

        doc.setFontSize(9);
        doc.setTextColor(...mutedText);
        doc.text(`Date Range: ${rangeLabel}`, pageWidth - 24, 26, { align: "right" });
        doc.text(`Page ${pageNumber}`, pageWidth - 24, 40, { align: "right" });
      };

      const drawFooter = () => {
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text(
          `Generated on ${format(new Date(), "MMM dd, yyyy 'at' hh:mm a")}`,
          pageWidth / 2,
          pageHeight - 16,
          { align: "center" }
        );
      };

      // Filter information
      doc.setFontSize(9);
      doc.setTextColor(...mutedText);
      const filterInfo: string[] = [];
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
        const employee = exportRecords[0]?.employee;
        if (employee) {
          filterInfo.push(`Employee: ${employee.firstName} ${employee.lastName}`);
        }
      }
      
      // Prepare table data
      const tableData = exportRecords.map((record) => {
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
        if ((record as any).biometricStatus === "success" && !record.clockOut) {
          status = "Clocked In";
        } else if (record.clockOut) {
          status = "Clocked Out";
        } else if ((record as any).biometricStatus === "failed") {
          status = "Absent";
        } else if ((record as any).biometricStatus === "success") {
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
        startY: headerHeight + 18,
        styles: {
          fontSize: 8.5,
          cellPadding: 4,
          textColor: [12, 18, 36],
          valign: "middle",
        },
        headStyles: {
          fillColor: themeColor,
          textColor: [255, 255, 255],
          fontStyle: "bold",
          fontSize: 9.5,
        },
        alternateRowStyles: {
          fillColor: lightRow,
        },
        columnStyles: {
          0: { cellWidth: 120 },
          1: { cellWidth: 80, halign: "center" },
          2: { cellWidth: 80, halign: "center" },
          3: { cellWidth: 70, halign: "center" },
          4: { cellWidth: 70, halign: "center" },
          5: { cellWidth: 90, halign: "center" },
        },
        margin: { left: 24, right: 24, top: headerHeight + 18, bottom: 32 },
        didDrawPage: (data) => {
          drawHeader(data.pageNumber);
          drawFooter();
          if (filterInfo.length > 0 && data.pageNumber === 1) {
            doc.setFontSize(9);
            doc.setTextColor(...mutedText);
            doc.text(filterInfo.join(" | "), pageWidth / 2, headerHeight + 10, { align: "center" });
            doc.text(`Total Records: ${exportRecords.length}`, pageWidth / 2, headerHeight + 22, { align: "center" });
          }
        },
      });
      
      // Generate filename
      const filename = `attendance-log-${format(rangeStart, "yyyy-MM-dd")}-to-${format(rangeEnd, "yyyy-MM-dd")}.pdf`;
      doc.save(filename);
      
      toast({
        title: "Export Successful",
        description: `PDF exported with ${exportRecords.length} records.`,
      });
    } catch (error: any) {
      console.error("Error exporting PDF:", error);
      toast({
        title: "Export Failed",
        description: error.message || "Failed to export attendance log to PDF.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [filterEmployeeId, filterStatus, filterPeriod]);

  const invalidateAttendanceEditQueries = () => {
    const attendanceFilters = {
      page: currentPage,
      pageSize,
      startDate: dateRange.startDate,
      endDate: dateRange.endDate,
      employeeId: filterEmployeeId,
    };

    queryClient.invalidateQueries({ queryKey: ["attendance"] });
    queryClient.invalidateQueries({ queryKey: ["attendance", "list"] });
    queryClient.invalidateQueries({ queryKey: ["attendance", attendanceFilters] });
    queryClient.invalidateQueries({
      queryKey: ["/api/attendance", currentPage, pageSize, dateRange.startDate, dateRange.endDate, filterEmployeeId],
    });
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
    queryClient.invalidateQueries({ queryKey: ["notifications", "unread-count"] });
  };

  const attendanceQueryKey = [
    "/api/attendance",
    currentPage,
    pageSize,
    dateRange.startDate,
    dateRange.endDate,
    filterEmployeeId,
  ];

  // Edit attendance mutation
  const editMutation = useMutation({
    mutationFn: async ({ id, data, isBiometric, isOverride, recordType }: { id: number; data: { clockIn?: string | null; clockOut?: string | null; attendanceStatus?: string; overrideReason?: string; workDate?: string }; isBiometric?: boolean; isOverride?: boolean; recordType?: string }) => {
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
        const recordTypeParam = recordType ? `?recordType=${encodeURIComponent(recordType)}` : "";
        const res = await apiRequest("PUT", `/api/attendance/${id}${recordTypeParam}`, data);
        if (!res.ok) {
          const error = await res.json();
          throw new Error(error.error || "Failed to update attendance record");
        }
        return await res.json();
      }
    },
    onMutate: async ({ id, data }) => {
      await queryClient.cancelQueries({ queryKey: attendanceQueryKey });
      const previous = queryClient.getQueryData(attendanceQueryKey);
      queryClient.setQueryData(attendanceQueryKey, (old: any) => {
        if (!old || !Array.isArray(old.records)) return old;
        const updatedRecords = old.records.map((record: any) => {
          if (record?.id !== id) return record;
          return {
            ...record,
            ...(data.clockIn !== undefined ? { clockIn: data.clockIn } : {}),
            ...(data.clockOut !== undefined ? { clockOut: data.clockOut } : {}),
            ...(data.attendanceStatus !== undefined ? { attendanceStatus: data.attendanceStatus } : {}),
            ...(data.workDate !== undefined ? { workDate: data.workDate } : {}),
            ...(data.overrideReason !== undefined ? { overrideReason: data.overrideReason } : {}),
          };
        });
        return { ...old, records: updatedRecords };
      });
      return { previous };
    },
    onSuccess: () => {
      invalidateAttendanceEditQueries();
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      setEditingRecord(null);
      setEditFormData(null);
      toast({
        title: "Success",
        description: "Attendance record updated successfully",
      });
    },
    onError: (error: any, _vars, context: any) => {
      if (context?.previous) {
        queryClient.setQueryData(attendanceQueryKey, context.previous);
      }
      toast({
        title: "Update Failed",
        description: error.message || "Failed to update attendance record",
        variant: "destructive",
      });
    },
  });

  // Delete attendance mutation (for override revocation)
  const deleteMutation = useMutation({
    mutationFn: async ({ id, isOverride, recordType, employeeId, workDate, overrideReason }: { id: number; isOverride?: boolean; recordType?: string; employeeId?: number; workDate?: string; overrideReason?: string }) => {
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
        const recordTypeParam = recordType ? `?recordType=${encodeURIComponent(recordType)}` : "";
        const res = await apiRequest("DELETE", `/api/attendance/${id}${recordTypeParam}`, {
          employeeId,
          workDate,
          overrideReason,
        });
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
      setDeletingRecord(null);
      setDeleteReason("");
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
    const recordType = (record as any).recordType;
    // Check if record is biometric or system-generated (legacy-only)
    const isBiometric = record.source === 'biometric' || 
                       !!record.deviceId ||
                       ((record as any).biometricStatus === 'success' && record.deviceId && (record as any).deviceLogHash);
    const isSystemGenerated = record.source === 'system';
    
    if (!recordType && (isBiometric || isSystemGenerated)) {
      // Legacy records use override modal
      setOverrideRecord(record);
    } else {
      // Day/session records are edited directly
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
        attendanceStatus: (record as any).attendanceStatus || 'present',
        reason: (record as any).overrideReason || '',
      });
    }
  };

  const handleEditSubmit = () => {
    if (!editingRecord || !editFormData) return;
    
    // Validate reason is provided
    if (!editFormData.reason || editFormData.reason.trim() === '') {
      toast({
        title: "Validation Error",
        description: "Reason is required for audit compliance",
        variant: "destructive",
      });
      return;
    }
    
    if (editFormData.attendanceStatus === "absent" && !isAdminOrSuperAdmin) {
      toast({
        title: "Access Denied",
        description: "Only Admin or Super Admin can mark attendance as absent.",
        variant: "destructive",
      });
      return;
    }

    let updateData: any;
    const workDateValue = (() => {
      const raw = (editingRecord as any).workDate;
      if (!raw) return undefined;
      if (raw instanceof Date) {
        return format(raw, "yyyy-MM-dd");
      }
      if (typeof raw === "string") {
        return raw.slice(0, 10);
      }
      return undefined;
    })();

    if (editFormData.attendanceStatus === "absent") {
      updateData = {
        clockIn: null,
        clockOut: null,
        attendanceStatus: "absent",
        overrideReason: editFormData.reason.trim(),
        employeeId: editingRecord.employeeId,
        workDate: workDateValue,
      };
    } else {
      // Parse local datetime strings and convert to UTC for storage
      const clockInCompanyTz = parseLocalDateTime(editFormData.clockIn);
      const clockOutCompanyTz = editFormData.clockOut ? parseLocalDateTime(editFormData.clockOut) : null;
      
      // Convert to UTC
      const clockInUTC = fromCompanyTimezone(clockInCompanyTz, companyTimezone);
      const clockOutUTC = clockOutCompanyTz ? fromCompanyTimezone(clockOutCompanyTz, companyTimezone) : null;
      
      updateData = {
        clockIn: clockInUTC.toISOString(),
        clockOut: clockOutUTC ? clockOutUTC.toISOString() : null,
        attendanceStatus: editFormData.attendanceStatus || 'present',
        overrideReason: editFormData.reason.trim(),
        employeeId: editingRecord.employeeId,
        workDate: workDateValue,
      };
    }
    
    const isBiometric = editingRecord.source === 'biometric' || 
                       !!editingRecord.deviceId ||
                       ((editingRecord as any).biometricStatus === 'success' && editingRecord.deviceId && (editingRecord as any).deviceLogHash);
    const isBiometricRecord = !((editingRecord as any).recordType) && !!isBiometric;
    const isOverride = (editingRecord as any).isOverride === true;
    
    const recordType = (editingRecord as any).recordType;
    editMutation.mutate({
      id: editingRecord.id,
      data: updateData,
      isBiometric: isBiometricRecord,
      isOverride,
      recordType,
    });
  };

  const handleDeleteConfirm = () => {
    if (deletingRecord) {
      const record = deletingRecord;
      const isOverride = (record as any).isOverride === true || (record as any).hasOverride === true;
      const recordType = (record as any)?.recordType;
      const workDateValue = (() => {
        const raw = (record as any)?.workDate;
        if (!raw) return undefined;
        if (raw instanceof Date) return format(raw, "yyyy-MM-dd");
        if (typeof raw === "string") return raw.slice(0, 10);
        return undefined;
      })();
      const isBiometric = record.source === 'biometric' || 
                         !!record.deviceId ||
                         ((record as any).biometricStatus === 'success' && record.deviceId && (record as any).deviceLogHash);
      const isManual = record.source === "manual";
      const requiresReason = !recordType && (isBiometric || isManual);
      if (requiresReason && deleteReason.trim().length < 5) {
        toast({
          title: "Reason Required",
          description: "Please provide a reason (min 5 characters) for deleting this record.",
          variant: "destructive",
        });
        return;
      }
      deleteMutation.mutate({
        id: record.id,
        isOverride,
        recordType,
        employeeId: record?.employeeId,
        workDate: workDateValue,
        overrideReason: deleteReason.trim() || undefined,
      });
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
        <div
          className="flex-1 relative rounded-[20px] border border-[rgba(38,52,83,0.6)] bg-[rgba(8,13,31,0.7)] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden min-w-0"
          style={{ height: '700px', minWidth: 0 }}
        >
        {/* Background blur effect */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-0 rounded-full w-[256px] h-[256px] top-[116px] pointer-events-none" />
        
        {/* Content Container */}
        <div className="relative flex flex-col gap-[16px] px-[20px] pt-[18px] pb-[16px] h-full overflow-hidden w-full">
          {/* Header Section */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 
              className="text-[16px] leading-[24px] text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Attendance Log
            </h2>
            
            {/* Filter Buttons */}
            <div className="flex items-center gap-[8px]">
              {/* Employee Filter Dropdown */}
              <Select
                value={filterEmployeeId ? String(filterEmployeeId) : "all"}
                onValueChange={(value) => setFilterEmployeeId(value === "all" ? null : parseInt(value, 10))}
              >
                <SelectTrigger
                  className="w-[220px] h-[40px] bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff] rounded-[14px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  <SelectValue placeholder="All employees" />
                </SelectTrigger>
                <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                  <SelectItem value="all" className="text-[#f9faff]">All employees</SelectItem>
                  {(employees || []).map((employee) => (
                    <SelectItem key={employee.id} value={String(employee.id)} className="text-[#f9faff]">
                      {employee.firstName} {employee.lastName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
                            onChange={(date: Date | null) => setCustomDateStart(date)}
                            dateFormat="yyyy/MM/dd"
                            className="w-full h-10 rounded-md border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.6)] text-[#f9faff] px-3"
                          />
                          <Label className="text-[12px] text-[#c3c8d9]">End Date</Label>
                          <DatePicker
                            selected={customDateEnd}
                            onChange={(date: Date | null) => setCustomDateEnd(date)}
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
                onClick={openExportDialog}
              />
            </div>
          </div>

          <Dialog open={isExportDialogOpen} onOpenChange={setIsExportDialogOpen}>
            <DialogContent className="max-w-[520px] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-visible">
              <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[520px] min-h-[360px] rounded-[14px] overflow-visible flex flex-col">
                <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
                <div className="relative w-full min-h-[360px] flex flex-col">
                  <div className="relative px-[32px] pt-[16px]">
                    <DialogHeader className="p-0">
                      <DialogTitle 
                        className="text-[22px] leading-[30px] text-[#f9faff]"
                        style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                      >
                        Export Attendance PDF
                      </DialogTitle>
                      <DialogDescription 
                        className="text-[13px] leading-[22px] text-[#c3c8d9] mt-2"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Choose a date range for the export.
                      </DialogDescription>
                    </DialogHeader>
                    <DialogClose className="absolute right-[20px] top-[20px] w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors z-10">
                      <X className="w-6 h-6" />
                    </DialogClose>
                  </div>

                  <div className="px-[32px] pt-[24px] flex flex-col gap-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="flex flex-col gap-2">
                        <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Start date
                        </Label>
                        <DatePicker
                          selected={exportStartDate}
                          onChange={(date) => setExportStartDate(date)}
                          dateFormat="yyyy-MM-dd"
                          className="w-full h-[42px] rounded-[10px] bg-[rgba(14,22,42,0.8)] text-[#f9faff] px-3 text-[12px]"
                        />
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          End date
                        </Label>
                        <DatePicker
                          selected={exportEndDate}
                          onChange={(date) => setExportEndDate(date)}
                          dateFormat="yyyy-MM-dd"
                          className="w-full h-[42px] rounded-[10px] bg-[rgba(14,22,42,0.8)] text-[#f9faff] px-3 text-[12px]"
                        />
                      </div>
                    </div>
                  </div>

                  <DialogFooter className="mt-auto px-[32px] pb-[24px]">
                    <div className="flex items-center justify-end gap-3 w-full">
                      <Button
                        variant="ghost"
                        className="text-[#c3c8d9] hover:text-[#f9faff]"
                        onClick={() => setIsExportDialogOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        className="h-[40px] px-4 rounded-[10px] bg-[#2f8cff] text-white hover:bg-[#256fd1]"
                        disabled={!exportStartDate || !exportEndDate || isExporting}
                        onClick={async () => {
                          if (!exportStartDate || !exportEndDate) return;
                          if (exportStartDate > exportEndDate) {
                            toast({
                              title: "Invalid Range",
                              description: "Start date must be before end date.",
                              variant: "destructive",
                            });
                            return;
                          }
                          await handleExportPDF({ startDate: exportStartDate, endDate: exportEndDate });
                          setIsExportDialogOpen(false);
                        }}
                      >
                        {isExporting ? "Exporting..." : "Export PDF"}
                      </Button>
                    </div>
                  </DialogFooter>
                </div>
              </div>
            </DialogContent>
          </Dialog>
          
          {/* Table Container */}
          <div className="relative rounded-[16px] border border-[rgba(38,52,83,0.6)] bg-[rgba(14,22,42,0.6)] overflow-hidden flex-1 min-h-0 flex flex-col w-full">
            {/* Unified Attendance Table */}
            <ErrorBoundary>
              <AttendanceTable
                records={filteredAttendance || []}
                isLoading={isLoading}
                variant="attendance"
                onEdit={handleEditClick}
                onDelete={(recordId) => {
                  const record = attendance.find((r) => r.id === recordId) || null;
                  setDeletingRecord(record);
                  setDeleteReason("");
                }}
                deviceMap={deviceMap}
              />
            </ErrorBoundary>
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
            {employeesWithRecentPunches.length > 0 ? (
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
                        {isExpanded && (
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
                    {editingRecord?.employee && (
                      <p
                        className="text-[12px] leading-[18px] text-[#8a90a3] mt-1"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        {editingRecord.employee.firstName} {editingRecord.employee.lastName}
                      </p>
                    )}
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

                  {(() => {
                    const isNoTimeStatus = editFormData.attendanceStatus === "absent" || editFormData.attendanceStatus === "paid_leave";
                    const clockInDateValue = editFormData.clockIn ? parseLocalDateTime(editFormData.clockIn) : null;
                    const clockOutDateValue = editFormData.clockOut ? parseLocalDateTime(editFormData.clockOut) : null;
                    return (
                      <>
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
                          selected={clockInDateValue}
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
                          selected={!isNoTimeStatus ? clockInDateValue : null}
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
                          disabled={isNoTimeStatus}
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
                          selected={!isNoTimeStatus ? clockOutDateValue : null}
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
                          disabled={isNoTimeStatus}
                        />
                        <Calendar 
                          className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                        />
                      </div>
                      {/* Time Input */}
                      <div className="relative">
                        <DatePicker
                          selected={!isNoTimeStatus ? clockOutDateValue : null}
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
                          disabled={isNoTimeStatus}
                        />
                        <Clock 
                          className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                        />
                      </div>
                    </div>
                  </div>
                  
                  {/* Attendance Status Field */}
                  <div className="mb-[15px]">
                    <Label 
                      htmlFor="edit-attendanceStatus"
                      className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Attendance Status
                    </Label>
                    <Select
                      value={editFormData.attendanceStatus || 'present'}
                      onValueChange={(value) => {
                        if (value === "absent" || value === "paid_leave") {
                          const existingDate = editFormData.clockIn
                            ? parseLocalDateTime(editFormData.clockIn)
                            : toCompanyTimezone(new Date(), companyTimezone);
                          existingDate.setHours(0, 0, 0, 0);
                          const dateOnly = formatLocalDateTime(existingDate);
                          setEditFormData({
                            ...editFormData,
                            attendanceStatus: value,
                            clockIn: dateOnly,
                            clockOut: "",
                          });
                        } else {
                          setEditFormData({ ...editFormData, attendanceStatus: value });
                        }
                      }}
                    >
                      <SelectTrigger className="w-full bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.5)] text-[#f9faff]">
                        <SelectValue placeholder="Select status" />
                      </SelectTrigger>
                      <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                        <SelectItem value="present" className="text-[#f9faff]">Present</SelectItem>
                        {isAdminOrSuperAdmin && (
                          <SelectItem value="absent" className="text-[#f9faff]">Absent</SelectItem>
                        )}
                        <SelectItem value="paid_leave" className="text-[#f9faff]">Paid Leave</SelectItem>
                        <SelectItem value="half_day" className="text-[#f9faff]">Half Day</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  </>
                    );
                  })()}

                  {/* Reason Field (Mandatory) */}
                  <div className="mb-[15px]">
                    <Label 
                      htmlFor="edit-reason"
                      className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Reason <span className="text-[#ff3e7a]">*</span>
                    </Label>
                    <textarea
                      id="edit-reason"
                      value={editFormData.reason || ''}
                      onChange={(e) => {
                        setEditFormData({ ...editFormData, reason: e.target.value });
                      }}
                      placeholder="Enter reason for this edit (required for audit)"
                      className="w-full min-h-[80px] px-3 py-2 bg-[rgba(14,22,42,0.8)] border border-[rgba(38,52,83,0.5)] rounded-[8px] text-[#f9faff] text-[14px] placeholder:text-[#8a90a3] focus:outline-none focus:ring-2 focus:ring-[rgba(178,76,255,0.5)] resize-none"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      required
                    />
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
        open={!!deletingRecord}
        onOpenChange={(open) => !open && setDeletingRecord(null)}
        onConfirm={handleDeleteConfirm}
        title="Delete Attendance Record"
        description="Are you sure you want to delete this attendance record? This action cannot be undone."
        reasonLabel="Reason for deletion"
        reasonValue={deleteReason}
        onReasonChange={setDeleteReason}
        reasonRequired={!((deletingRecord as any)?.recordType) && ((deletingRecord?.source === "biometric") || !!deletingRecord?.deviceId || (deletingRecord as any)?.biometricStatus === "success" || deletingRecord?.source === "manual")}
        confirmDisabled={!((deletingRecord as any)?.recordType) && ((deletingRecord?.source === "biometric") || !!deletingRecord?.deviceId || (deletingRecord as any)?.biometricStatus === "success" || deletingRecord?.source === "manual") && deleteReason.trim().length < 5}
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
          invalidateAttendanceEditQueries();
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
