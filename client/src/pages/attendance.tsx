import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Calendar, Download, Filter, Clock, User, ChevronUp, ChevronDown, Pencil, Trash2, ArrowRight, ArrowLeft, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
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
import { formatInCompanyTimezone, toCompanyTimezone, fromCompanyTimezone } from "@/lib/timezone";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import type { AttendanceWithEmployee } from "@shared/schema";
import { ManualAttendanceForm } from "@/components/manual-attendance-form";

export default function Attendance() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [location, setLocation] = useLocation();
  const companyTimezone = useCompanyTimezone();
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterPeriod, setFilterPeriod] = useState<string>("all");
  const [filterEmployeeId, setFilterEmployeeId] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [sortField, setSortField] = useState<'employee' | 'clockIn' | 'clockOut' | 'duration' | 'status' | 'date' | 'device' | null>('clockIn');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [editingRecord, setEditingRecord] = useState<AttendanceWithEmployee | null>(null);
  const [deletingRecordId, setDeletingRecordId] = useState<number | null>(null);
  const [editFormData, setEditFormData] = useState<{
    clockIn: string;
    clockOut: string;
  } | null>(null);
  
  // Refs for time inputs to programmatically open time picker
  const clockInTimeInputRef = useRef<HTMLInputElement>(null);
  const clockOutTimeInputRef = useRef<HTMLInputElement>(null);
  
  // Handler to open time picker
  const openTimePicker = (inputRef: React.RefObject<HTMLInputElement>) => {
    if (inputRef.current) {
      // Try modern showPicker API first (supported in Chrome/Edge)
      if (typeof inputRef.current.showPicker === 'function') {
        inputRef.current.showPicker();
      } else {
        // Fallback: focus and click to trigger time picker
        inputRef.current.focus();
        inputRef.current.click();
      }
    }
  };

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
    mutationFn: async ({ id, data }: { id: number; data: { clockIn?: string; clockOut?: string | null } }) => {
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
  };

  const handleEditSubmit = () => {
    if (!editingRecord || !editFormData) return;
    
    // Parse local datetime strings and convert to UTC for storage
    const clockInCompanyTz = parseLocalDateTime(editFormData.clockIn);
    const clockOutCompanyTz = editFormData.clockOut ? parseLocalDateTime(editFormData.clockOut) : null;
    
    // Convert to UTC
    const clockInUTC = fromCompanyTimezone(clockInCompanyTz, companyTimezone);
    const clockOutUTC = clockOutCompanyTz ? fromCompanyTimezone(clockOutCompanyTz, companyTimezone) : null;
    
    editMutation.mutate({
      id: editingRecord.id,
      data: {
        clockIn: clockInUTC.toISOString(),
        clockOut: clockOutUTC ? clockOutUTC.toISOString() : null,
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
      {/* Manual Attendance Container */}
      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-x-hidden overflow-y-visible">
        {/* Blue blur effect */}
        <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter left-[958px] rounded-full w-[256px] h-[256px] top-0 pointer-events-none" />
        
        {/* Header Section */}
        <div className="relative px-[24px] pt-[24px] pb-[24px] flex items-center justify-between">
          {/* Left side - Icon and Title */}
          <div className="flex items-center gap-[28px]">
            {/* Icon Container */}
            <div className="relative w-[40px] h-[40px] flex-shrink-0">
              <div className="absolute inset-0 bg-gradient-to-b from-[rgba(47,140,255,0.2)] to-[rgba(178,76,255,0.2)] rounded-[10px] shadow-[0px_10px_15px_-3px_rgba(47,140,255,0.5),0px_4px_6px_-4px_rgba(47,140,255,0.5)] p-[2px]">
                <div className="w-full h-full bg-[#050814] rounded-[10px] flex items-center justify-center">
                  <Clock className="w-5 h-5 text-[#c3c8d9]" />
                </div>
              </div>
            </div>
            
            {/* Title and Description */}
            <div className="flex flex-col gap-1">
              <h2 
                className="text-[16px] leading-[24px] text-[#f9faff]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Manual Attendance Entry
              </h2>
              <p 
                className="text-[14px] leading-[20px] text-[#c3c8d9]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Create attendance records manually if the biometric device is offline
              </p>
            </div>
          </div>
          
          {/* Right side - Action Buttons */}
          <div className="flex gap-[10px] items-center">
            <PurpleLiquidButton
              icon={Calendar}
              iconSize={16}
              width={276}
              height={40}
              borderRadius={14}
              data-testid="button-bulk-calendar"
              onClick={() => setLocation("/bulk-calendar")}
            >
              Add/Edit Bulk Attendance Calendar
            </PurpleLiquidButton>
            <PurpleLiquidButton
              icon={Download}
              iconSize={16}
              width={97}
              height={40}
              borderRadius={14}
              data-testid="button-export"
            >
            Export
            </PurpleLiquidButton>
          </div>
        </div>
        
        {/* Form Content */}
        <div className="relative px-[24px] pb-[16px] overflow-visible">
          <ManualAttendanceForm />
        </div>
      </div>

      {/* Attendance Log Container - Figma Design */}
      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden min-h-[372px]">
        {/* Background blur effect */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-0 rounded-full w-[256px] h-[256px] top-[116px] pointer-events-none" />
        
        {/* Content Container */}
        <div className="relative flex flex-col gap-[24px] px-[24px] pt-[24px] pb-[24px]">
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
              {/* Today Button */}
              <div className="relative">
                <Select value={filterPeriod} onValueChange={setFilterPeriod}>
                  <SelectTrigger 
                    className="relative w-[118px] h-[36px] bg-transparent border-0 rounded-[10px] text-[14px] text-[#f9faff] px-[12px] overflow-hidden shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    data-testid="select-period"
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
                    
                    <div className="relative z-10 flex items-center">
                      <Calendar className="w-4 h-4 mr-2 text-[#f9faff]" />
                      <SelectValue placeholder="Today" className="text-[#f9faff]" />
            </div>
                </SelectTrigger>
                  <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    <SelectItem value="today" className="text-[#c3c8d9]">Today</SelectItem>
                    <SelectItem value="week" className="text-[#c3c8d9]">This Week</SelectItem>
                    <SelectItem value="month" className="text-[#c3c8d9]">This Month</SelectItem>
                    <SelectItem value="all" className="text-[#c3c8d9]">All Time</SelectItem>
                </SelectContent>
              </Select>
              </div>
              
              {/* All Status Button */}
              <div className="relative">
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                  <SelectTrigger 
                    className="relative w-[114px] h-[36px] bg-transparent border-0 rounded-[10px] text-[14px] text-[#f9faff] px-[12px] overflow-hidden shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    data-testid="select-status-filter"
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
                    
                    <div className="relative z-10 flex items-center">
                      <SelectValue placeholder="All Status" className="text-[#f9faff]" />
                    </div>
                </SelectTrigger>
                  <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    <SelectItem value="all" className="text-[#c3c8d9]">All Status</SelectItem>
                    <SelectItem value="success" className="text-[#c3c8d9]">Success</SelectItem>
                    <SelectItem value="failed" className="text-[#c3c8d9]">Failed</SelectItem>
                    <SelectItem value="manual" className="text-[#c3c8d9]">Manual</SelectItem>
                </SelectContent>
              </Select>
              </div>
            </div>
          </div>
          
          {/* Table Container */}
          <div className="relative rounded-[14px] overflow-hidden">
            {/* Table Header */}
            <div className="relative bg-[rgba(14,22,42,0.6)] h-[64px] rounded-tl-[14px] rounded-tr-[14px] overflow-hidden">
              <div className="relative h-full grid grid-cols-[minmax(200px,2fr)_minmax(100px,1fr)_minmax(120px,1.2fr)_minmax(100px,1fr)_minmax(90px,0.9fr)_minmax(120px,1.2fr)_minmax(100px,1fr)_minmax(250px,2.5fr)] gap-4 px-6 items-center">
                <button
                  onClick={() => handleSort('employee')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[16px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Employee
                  <SortArrow field="employee" />
                </button>
                <button
                  onClick={() => handleSort('clockIn')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[16px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Clock in
                  <SortArrow field="clockIn" />
                </button>
                <button
                  onClick={() => handleSort('duration')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[16px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start whitespace-nowrap"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Work Hours
                  <SortArrow field="duration" />
                </button>
                <button
                  onClick={() => handleSort('clockOut')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[16px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Clock out
                  <SortArrow field="clockOut" />
                </button>
                <button
                  onClick={() => handleSort('status')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[16px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Status
                  <SortArrow field="status" />
                </button>
                <button
                  onClick={() => handleSort('date')}
                  className="flex items-center gap-1 text-[#c3c8d9] text-[16px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Date
                  <SortArrow field="date" />
                </button>
                {canEditDelete && (
                  <div className="flex items-center gap-6 justify-start">
                    <p
                      className="text-[#c3c8d9] text-[16px] leading-[24px]"
                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                    >
                      Edit
                    </p>
                    <p
                      className="text-[#c3c8d9] text-[16px] leading-[24px]"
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
                    className="flex items-center gap-1 text-[#c3c8d9] text-[16px] leading-[24px] hover:text-[#f9faff] transition-colors justify-start"
                    style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                  >
                    Device
                    <SortArrow field="device" />
                  </button>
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
                <div className="space-y-0">
                  {filteredAttendance.map((record, index) => {
                    const isEven = index % 2 === 0;
                    const attendanceStatus = (record as any).attendanceStatus || "present";
                    const duration = record.clockOut 
                      ? calculateDuration(record.clockIn, record.clockOut)
                      : attendanceStatus === "absent" || attendanceStatus === "paid_leave"
                        ? attendanceStatus
                        : "Active";
                    
                    return (
                      <div
                      key={record.id} 
                        className={`h-[44px] grid grid-cols-[minmax(200px,2fr)_minmax(100px,1fr)_minmax(120px,1.2fr)_minmax(100px,1fr)_minmax(90px,0.9fr)_minmax(120px,1.2fr)_minmax(100px,1fr)_minmax(250px,2.5fr)] gap-4 px-6 items-center ${
                          isEven ? "bg-[rgba(38,52,83,0.7)]" : "bg-[rgba(20,27,43,0.7)]"
                        }`}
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
                              className="text-[14px] leading-[24px] text-[#f9faff] cursor-pointer hover:opacity-80 transition-opacity"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                            >
                              {record.employee?.firstName} {record.employee?.lastName}
                            </p>
                        </Link>
                        </div>
                        
                        {/* Clock in Column */}
                        <div className="flex items-center gap-[8px] justify-start">
                          <p 
                            className="text-[14px] leading-[24px] text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {formatInCompanyTimezone(new Date(record.clockIn), "hh:mm a", companyTimezone)}
                          </p>
                        </div>
                        
                        {/* Duration Column */}
                        <div className="flex items-center justify-start">
                        {(() => {
                            const attendanceStatus = (record as any).attendanceStatus || "present";
                            
                            // Show Absent or Paid Leave badge if status is absent or paid_leave (regardless of clockOut)
                            if (attendanceStatus === "absent") {
                              return (
                                <div className="relative h-[20px] px-2 overflow-hidden rounded-md">
                                  <div 
                                    className="absolute inset-0 z-0 rounded-md"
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
                                  <div className="absolute inset-0 bg-transparent z-0 rounded-md" />
                                  <div className="relative flex items-center justify-center h-[20px] px-2 z-10">
                                    <p 
                                      className="text-[12px] leading-[16px] text-[#ff3e7a] relative z-10 capitalize"
                                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                                    >
                                      Absent
                                    </p>
                                  </div>
                                </div>
                              );
                            } else if (attendanceStatus === "paid_leave") {
                              return (
                                <div className="relative h-[20px] px-2 overflow-hidden rounded-md">
                                  <div 
                                    className="absolute inset-0 z-0 rounded-md"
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
                                  <div className="absolute inset-0 bg-transparent z-0 rounded-md" />
                                  <div className="relative flex items-center justify-center h-[20px] px-2 z-10">
                                    <p 
                                      className="text-[12px] leading-[16px] text-[#a855f7] relative z-10 capitalize"
                                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                                    >
                                      Paid Leave
                                    </p>
                                  </div>
                                </div>
                              );
                            } else if (record.clockOut) {
                              // Show duration for present/half_day with clockOut
                              return (
                                <p 
                                  className="text-[14px] leading-[24px] text-[#f9faff]"
                                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                                >
                                  {duration}
                                </p>
                              );
                            } else {
                              // Default "Active" badge for present/half_day without clockOut
                              return (
                                <div className="relative h-[20px] px-2 overflow-hidden rounded-md">
                                  <div 
                                    className="absolute inset-0 z-0 rounded-md"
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
                                  <div className="absolute inset-0 bg-transparent z-0 rounded-md" />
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
                            className="text-[14px] leading-[24px] text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {record.clockOut ? formatInCompanyTimezone(new Date(record.clockOut), "hh:mm a", companyTimezone) : "—"}
                          </p>
                        </div>
                        
                        {/* Status Column */}
                        <div className="flex items-center justify-start">
                          {(() => {
                            const isClockedIn = record.biometricStatus === "success" && !record.clockOut;
                            const isClockedOut = record.clockOut !== null && record.clockOut !== undefined;
                            
                            if (isClockedIn) {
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
                              // Manual - Plain liquid-button style
                              return (
                                <div className="relative bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center justify-center px-[13px] py-[7px] rounded-full h-[28px] overflow-hidden">
                                  {/* Liquid-button border effect */}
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
                                  <p className="text-xs text-[#c3c8d9] relative z-10 capitalize" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                    {record.biometricStatus || "manual"}
                                  </p>
                                </div>
                              );
                            }
                          })()}
                        </div>
                        
                        {/* Date Column */}
                        <div className="flex items-center justify-start">
                          <p 
                            className="text-[14px] leading-[24px] text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {formatInCompanyTimezone(new Date(record.clockIn), "MM/dd/yyyy", companyTimezone)}
                          </p>
                        </div>
                        
                        {/* Actions Column (if canEditDelete) */}
                        {canEditDelete ? (
                          <div className="flex items-center gap-4 justify-start">
                            <button
                              onClick={() => handleEditClick(record)}
                              className="relative h-8 w-8 flex items-center justify-center rounded-full overflow-hidden hover:opacity-80 transition-opacity bg-transparent"
                              data-testid={`button-edit-${record.id}`}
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
                            <button
                              onClick={() => setDeletingRecordId(record.id)}
                              className="relative h-8 w-8 flex items-center justify-center rounded-full overflow-hidden hover:opacity-80 transition-opacity bg-transparent"
                              data-testid={`button-delete-${record.id}`}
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
                          </div>
                        ) : (
                          <div />
                        )}
                        
                        {/* Device Column */}
                        <div className="pr-8 overflow-hidden">
                          <p 
                            className="text-[14px] leading-[24px] text-[#f9faff] break-words"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {record.deviceId ? (deviceMap.get(record.deviceId) || record.deviceId) : "N/A"}
                          </p>
                        </div>
            </div>
                    );
                  })}
                </div>
                
                {/* Pagination */}
              {attendanceData && attendanceData.totalPages > 1 && (
                  <div className="mt-4 flex items-center justify-between flex-wrap gap-4 px-[24px]">
                    <div className="text-[14px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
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
                <div className="w-16 h-16 rounded-full bg-[rgba(38,52,83,0.5)] mx-auto mb-4 flex items-center justify-center">
                  <Clock className="h-8 w-8 text-[#c3c8d9]" />
                </div>
                <p className="text-[14px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  No attendance records found
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Edit Attendance Dialog */}
      <Dialog open={!!editingRecord} onOpenChange={(open) => !open && setEditingRecord(null)}>
        <DialogContent className="max-w-[524px] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden">
          <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[524px] min-h-[454px] rounded-[14px] overflow-hidden flex flex-col">
            {/* Background layers */}
            <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
            
            {/* Blue blur effect */}
            <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter left-[488px] rounded-full w-[256px] h-[256px] top-[580px] pointer-events-none" />
            
            {/* Content */}
            <div className="relative w-full min-h-[454px] flex flex-col">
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
                <div className="relative flex-1 flex flex-col px-[32px] pt-[21px] pb-[23px]">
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
                        <Input
                          ref={clockInTimeInputRef}
                          type="time"
                          value={extractTimeString(editFormData.clockIn)}
                          onChange={(e) => {
                            const timeValue = e.target.value;
                            if (timeValue && timeValue.match(/^\d{2}:\d{2}$/)) {
                              const [hours, minutes] = timeValue.split(':').map(Number);
                              const updated = updateTimeOnly(editFormData.clockIn, hours, minutes);
                              setEditFormData({ ...editFormData, clockIn: updated });
                            }
                          }}
                          onClick={() => {
                            // Ensure time picker opens on click
                            if (clockInTimeInputRef.current) {
                              clockInTimeInputRef.current.showPicker?.();
                            }
                          }}
                          className="w-full h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-[14px] text-[#c3c8d9] px-[15px] pr-[50px] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 edit-attendance-time-input relative z-20"
                          placeholder="HH:MM"
                          data-testid="edit-input-clock-in-time"
                          style={{ cursor: 'pointer' }}
                        />
                        <Clock 
                          className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white cursor-pointer z-30" 
                          onClick={() => openTimePicker(clockInTimeInputRef)}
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
                          popperPlacement="bottom-start"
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
                        <Input
                          ref={clockOutTimeInputRef}
                          type="time"
                          value={extractTimeString(editFormData.clockOut)}
                          onChange={(e) => {
                            const timeValue = e.target.value;
                            if (timeValue && timeValue.match(/^\d{2}:\d{2}$/)) {
                              const [hours, minutes] = timeValue.split(':').map(Number);
                              const updated = updateTimeOnly(editFormData.clockOut, hours, minutes);
                              setEditFormData({ ...editFormData, clockOut: updated });
                            }
                          }}
                          onClick={() => {
                            // Ensure time picker opens on click
                            if (clockOutTimeInputRef.current) {
                              clockOutTimeInputRef.current.showPicker?.();
                            }
                          }}
                          className="w-full h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-[14px] text-[#c3c8d9] px-[15px] pr-[50px] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 edit-attendance-time-input relative z-20"
                          placeholder="HH:MM"
                          data-testid="edit-input-clock-out-time"
                          style={{ cursor: 'pointer' }}
                        />
                        <Clock 
                          className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white cursor-pointer z-30" 
                          onClick={() => openTimePicker(clockOutTimeInputRef)}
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
                      onClick={() => setEditingRecord(null)}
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
    </div>
  );
}
