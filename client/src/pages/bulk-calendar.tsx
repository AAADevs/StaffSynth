import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Save, RefreshCw, Check, X, Briefcase, Sun, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { invalidateAttendanceQueries } from "@/lib/attendance-sync";
import { useAuth } from "@/hooks/useAuth";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { fromCompanyTimezone, toCompanyTimezone } from "@/lib/timezone";
import type { EmployeeWithDepartment, AttendanceRecord } from "@shared/schema";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AttendanceOverrideModal } from "@/components/attendance-override-modal";
import type { AttendanceWithEmployee } from "@shared/schema";

// Figma asset URLs - Updated from design context
const imgIcon = "https://www.figma.com/api/mcp/asset/fd8d7eb8-a749-4247-816d-68e96f3898bc"; // Calendar prev icon
const imgIcon1 = "https://www.figma.com/api/mcp/asset/02579a4f-6817-49fc-9d6b-899b4d8aa705"; // Calendar next icon
const imgIcon2 = "https://www.figma.com/api/mcp/asset/e18b46e1-f069-4dc4-84b7-19dcd3c54bf2"; // Calendar next small icon
const imgIcon3 = "https://www.figma.com/api/mcp/asset/d0a99359-d30e-4af5-ad06-65a45c10778d"; // Present/Check icon
const imgIcon4 = "https://www.figma.com/api/mcp/asset/ca367846-f4e4-48d8-a9d2-2a78056e8773"; // Half Day icon
const imgIcon5 = "https://www.figma.com/api/mcp/asset/df9e888f-c4f5-407d-8886-b6a0355b9adb"; // Absent icon
const imgIcon6 = "https://www.figma.com/api/mcp/asset/293b3c3c-9db6-4eb7-a7e1-d960abe44e0e"; // Paid Leave icon
const imgIcon17 = "https://www.figma.com/api/mcp/asset/95389a67-4196-4ef3-8d7c-1113a64cd6b2";
const imgIcon18 = "https://www.figma.com/api/mcp/asset/0b3f5b7d-14e5-4870-8e2c-a7c73387e45a";
const imgVector762 = "https://www.figma.com/api/mcp/asset/34297eae-4a39-4faf-9b05-2aed7690a776"; // Divider line

type AttendanceStatus = "present" | "absent" | "half_day" | "paid_leave" | null;

/** Map GET list values ("Half Day", "Present", …) to calendar status keys. */
function normalizeApiAttendanceStatus(raw: unknown): AttendanceStatus {
  if (raw == null || raw === "") return null;
  const normalized = String(raw).toLowerCase().trim().replace(/\s+/g, "_");
  if (normalized === "present") return "present";
  if (normalized === "half_day" || normalized === "halfday") return "half_day";
  if (normalized === "absent") return "absent";
  if (normalized === "paid_leave" || normalized === "paidleave") return "paid_leave";
  return null;
}

interface DayAttendance {
  date: Date;
  status: AttendanceStatus;
  timeIn: string;
  timeOut: string;
  recordId?: number;
}

// Helper function to generate consistent date keys (avoid timezone issues)
function getDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getWorkDateKey(record: AttendanceRecord, companyTimezone: string): string | null {
  const rawWorkDate = (record as any).workDate;
  if (rawWorkDate) {
    if (typeof rawWorkDate === "string") {
      const match = rawWorkDate.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(match)) {
        return match;
      }
    }
    if (rawWorkDate instanceof Date) {
      const year = rawWorkDate.getUTCFullYear();
      const month = String(rawWorkDate.getUTCMonth() + 1).padStart(2, '0');
      const day = String(rawWorkDate.getUTCDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
  }

  if (record.clockIn) {
    const clockInUTC = new Date(record.clockIn);
    const clockInLocal = companyTimezone !== "UTC"
      ? toCompanyTimezone(clockInUTC, companyTimezone)
      : clockInUTC;
    return getDateKey(clockInLocal);
  }

  return null;
}

// Helper function to convert 24-hour time to 12-hour AM/PM format
function formatTime12Hour(time24: string): string {
  if (!time24) return "";
  const [hours, minutes] = time24.split(':');
  const hour = parseInt(hours, 10);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 || 12;
  return `${hour12}:${minutes} ${ampm}`;
}

export default function BulkCalendar() {
  const { toast } = useToast();
  const { user } = useAuth();
  const companyTimezone = useCompanyTimezone();
  const today = toCompanyTimezone(new Date(), companyTimezone);
  
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  const [currentMonth, setCurrentMonth] = useState(today.getMonth());
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  useEffect(() => {
    const zonedToday = toCompanyTimezone(new Date(), companyTimezone);
    setCurrentMonth(zonedToday.getMonth());
    setCurrentYear(zonedToday.getFullYear());
  }, [companyTimezone]);
  const [attendanceData, setAttendanceData] = useState<Map<string, DayAttendance>>(new Map());
  const [showSyncConfirm, setShowSyncConfirm] = useState(false);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);
  const [showRepairConfirm, setShowRepairConfirm] = useState(false);
  const [selectedBulkStatus, setSelectedBulkStatus] = useState<AttendanceStatus | null>(null);
  const [iconErrors, setIconErrors] = useState<Record<string, boolean>>({});
  const [overrideRecord, setOverrideRecord] = useState<AttendanceWithEmployee | null>(null);
  const [bulkReason, setBulkReason] = useState<string>("");

  // Fetch current user to check if super admin
  const { data: currentUser } = useQuery<any>({
    queryKey: ["/api/auth/user"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/auth/user");
      if (!res.ok) return null;
      return await res.json();
    },
  });

  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = normalizedRole === "super_admin";
  const isAdminOrSuperAdmin = normalizedRole === "admin" || normalizedRole === "company_admin" || normalizedRole === "super_admin";

  const { data: employees, isLoading: employeesLoading } = useQuery<EmployeeWithDepartment[]>({
    queryKey: ["/api/employees"],
  });

  const { data: existingAttendance, isLoading: attendanceLoading } = useQuery<AttendanceRecord[]>({
    queryKey: ["/api/attendance", selectedEmployeeId, currentMonth, currentYear],
    queryFn: async () => {
      if (!selectedEmployeeId) return [];
      
      const response = await apiRequest(
        "GET",
        `/api/attendance?employeeId=${selectedEmployeeId}&month=${currentMonth}&year=${currentYear}`
      );
      
      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: "Failed to fetch attendance records" }));
        throw new Error(error.error || "Failed to fetch attendance records");
      }
      
      const data = await response.json();
      // Handle paginated response - extract records array if it exists
      return Array.isArray(data) ? data : (data.records || []);
    },
    enabled: !!selectedEmployeeId,
  });

  // Generate calendar days for the selected month
  const calendarDays = useMemo(() => {
    const firstDay = new Date(currentYear, currentMonth, 1);
    const lastDay = new Date(currentYear, currentMonth + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay();

    const days: (Date | null)[] = [];
    
    // Add empty cells for days before month starts
    for (let i = 0; i < startingDayOfWeek; i++) {
      days.push(null);
    }
    
    // Add all days of the month
    for (let day = 1; day <= daysInMonth; day++) {
      days.push(new Date(currentYear, currentMonth, day));
    }
    
    return days;
  }, [currentMonth, currentYear]);

  // Load existing attendance data when employee/month changes
  useEffect(() => {
    if (!existingAttendance || !Array.isArray(existingAttendance) || !selectedEmployeeId) return;
    
    // First, group records by date to handle duplicates
    const recordsByDate = new Map<string, AttendanceRecord[]>();
    
    existingAttendance.forEach((record) => {
      const dateKey = getWorkDateKey(record, companyTimezone);
      if (!dateKey) return;
      
      if (!recordsByDate.has(dateKey)) {
        recordsByDate.set(dateKey, []);
      }
      recordsByDate.get(dateKey)!.push(record);
    });
    
    // Process each date, keeping only one record (prefer the one with the most recent clockIn or has recordId)
    const newData = new Map<string, DayAttendance>();
    
    recordsByDate.forEach((records, dateKey) => {
      // If multiple records for same date, keep the most recent one (by clockIn time)
      // Prefer records with recordId (saved records) over unsaved ones
      const sortedRecords = records.sort((a, b) => {
        // First, prefer records with IDs
        if (a.id && !b.id) return -1;
        if (!a.id && b.id) return 1;
        // Then, prefer most recent clockIn
        const timeA = new Date(a.clockIn).getTime();
        const timeB = new Date(b.clockIn).getTime();
        return timeB - timeA;
      });
      
      const record = sortedRecords[0]; // Keep only the first (best) record
      
      const dateKeyParts = dateKey.split("-");
      const dateForCalendar = dateKeyParts.length === 3
        ? new Date(Number(dateKeyParts[0]), Number(dateKeyParts[1]) - 1, Number(dateKeyParts[2]))
        : new Date(record.clockIn);
      
      // Map API status (title case or snake_case) to calendar keys
      const status: AttendanceStatus =
        normalizeApiAttendanceStatus(
          (record as any).attendanceStatus ??
            (record as any).attendance_status ??
            (record as any).status,
        ) ?? "present";
      
      // CRITICAL: "absent" should not exist in records (absence is derived at query-time)
      // Only show times for present/half_day/paid_leave
      let timeIn = "";
      let timeOut = "";
      
      if (status === "paid_leave" || status === "absent") {
        // For paid_leave, times are not meaningful, but we need to show something
        // Use empty strings to match the UI behavior
        timeIn = "";
        timeOut = "";
      } else {
        // For present/half_day, show actual times in company timezone
        if (record.clockIn) {
          const clockInUTC = new Date(record.clockIn);
          const clockInLocal = companyTimezone !== "UTC"
            ? toCompanyTimezone(clockInUTC, companyTimezone)
            : clockInUTC;
          timeIn = clockInLocal.toTimeString().substring(0, 5);
        }
        if (record.clockOut) {
          const clockOutUTC = new Date(record.clockOut);
          const clockOutLocal = companyTimezone !== "UTC"
            ? toCompanyTimezone(clockOutUTC, companyTimezone)
            : clockOutUTC;
          timeOut = clockOutLocal.toTimeString().substring(0, 5);
        } else {
          timeOut = "";
        }
      }
      
      newData.set(dateKey, {
        date: dateForCalendar,
        status,
        timeIn,
        timeOut,
        recordId: record.id,
      });
    });
    
    setAttendanceData(newData);
  }, [existingAttendance, selectedEmployeeId, companyTimezone]);

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear(currentYear - 1);
    } else {
      setCurrentMonth(currentMonth - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear(currentYear + 1);
    } else {
      setCurrentMonth(currentMonth + 1);
    }
  };

  // Check if date is weekend (Saturday or Sunday)
  const isWeekend = (date: Date): boolean => {
    const day = date.getDay();
    return day === 0 || day === 6; // 0 = Sunday, 6 = Saturday
  };

  const cycleStatus = (date: Date) => {
    // Check if weekend and user is not super admin
    if (isWeekend(date) && !isSuperAdmin) {
      toast({
        title: "Weekend Editing Restricted",
        description: "Only super admins can edit weekend attendance. Please contact your administrator.",
        variant: "destructive",
      });
      return;
    }

    const dateKey = getDateKey(date);
    const currentData = attendanceData.get(dateKey);
    const currentStatus = currentData?.status || null;
    
    // Define the cycle order: empty -> present -> absent -> paid_leave -> half_day -> empty
    const statusCycle: (AttendanceStatus | null)[] = [null, "present", "absent", "paid_leave", "half_day"];
    const currentIndex = statusCycle.indexOf(currentStatus);
    const nextIndex = (currentIndex + 1) % statusCycle.length;
    const nextStatus = statusCycle[nextIndex];

    if (nextStatus === "absent" && !isAdminOrSuperAdmin) {
      toast({
        title: "Access Restricted",
        description: "Only Admin or Super Admin can mark attendance as absent.",
        variant: "destructive",
      });
      return;
    }
    
    const newMap = new Map(attendanceData);
    
    if (nextStatus === null) {
      // Empty - remove the entry
      newMap.delete(dateKey);
    } else if (nextStatus === "absent" || nextStatus === "paid_leave") {
      // No time tracking for absent or paid leave
      newMap.set(dateKey, {
        date,
        status: nextStatus,
        timeIn: "",
        timeOut: "",
        recordId: currentData?.recordId,
      });
    } else if (nextStatus === "half_day") {
      // Half day - keep existing times or set defaults
      newMap.set(dateKey, {
        date,
        status: nextStatus,
        timeIn: currentData?.timeIn || "09:00",
        timeOut: currentData?.timeOut || "13:30", // 4.5 hours default
        recordId: currentData?.recordId,
      });
    } else {
      // Present - full day
      newMap.set(dateKey, {
        date,
        status: "present",
        timeIn: currentData?.timeIn || "09:00",
        timeOut: currentData?.timeOut || "17:00",
        recordId: currentData?.recordId,
      });
    }
    
    setAttendanceData(newMap);
  };

  const handleTimeChange = (date: Date, field: 'timeIn' | 'timeOut', value: string) => {
    const dateKey = getDateKey(date);
    const currentData = attendanceData.get(dateKey) || {
      date,
      status: null,
      timeIn: "",
      timeOut: "",
    };
    
    const newMap = new Map(attendanceData);
    newMap.set(dateKey, {
      ...currentData,
      [field]: value,
    });
    setAttendanceData(newMap);
  };

  const autoSyncMutation = useMutation({
    mutationFn: async () => {
      if (!selectedEmployeeId) throw new Error("No employee selected");
      
      const response = await apiRequest("POST", `/api/device/sync-month`, {
        employeeId: selectedEmployeeId,
        month: currentMonth,
        year: currentYear,
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to sync attendance");
      }
      
      return response.json();
    },
    onSuccess: () => {
      void invalidateAttendanceQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["/api/attendance", selectedEmployeeId, currentMonth, currentYear] });
      toast({
        title: "Success",
        description: "Attendance synced from biometric device",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Sync Failed",
        description: error.message || "Could not sync attendance from device",
        variant: "destructive",
      });
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedEmployeeId) throw new Error("No employee selected");
      
      const allData = Array.from(attendanceData.values());
      
      // Filter and deduplicate by date to prevent multiple entries for the same day
      const dataByDate = new Map<string, DayAttendance>();
      allData.forEach((data) => {
        if (!data.status) return; // Skip entries without status
        
        const dateKey = getDateKey(data.date);
        
        // Only keep the most recent entry for each date (in case of duplicates)
        if (!dataByDate.has(dateKey) || (dataByDate.get(dateKey)?.recordId && !data.recordId)) {
          dataByDate.set(dateKey, data);
        }
      });
      
      const recordsToSave = Array.from(dataByDate.values());
      
      if (recordsToSave.length === 0) {
        throw new Error("No attendance records to save. Please mark days with any status.");
      }

      const requiresReason = recordsToSave.some((data) => data.recordId || data.status === "absent");
      if (requiresReason && bulkReason.trim().length < 5) {
        throw new Error("Reason is required (min 5 chars) for audit compliance.");
      }
      
      // Save each record individually using the single record endpoint
      const results = {
        created: 0,
        updated: 0,
        failed: 0,
        errors: [] as string[],
      };
      
      // Sort by date for consistent processing
      recordsToSave.sort((a, b) => a.date.getTime() - b.date.getTime());
      
      for (const data of recordsToSave) {
        try {
          if (data.status === "absent" && !isAdminOrSuperAdmin) {
            results.failed++;
            results.errors.push(`Only Admin or Super Admin can mark absent for ${getDateKey(data.date)}.`);
            continue;
          }
          
          // Prepare time values
          let timeIn: string;
          let timeOut: string | null = null;
          
          if (data.status === "absent") {
            timeIn = "00:00";
            timeOut = null;
          } else if (data.status === "paid_leave") {
            timeIn = "00:00";
            timeOut = null;
          } else if (data.status === "half_day") {
            timeIn = data.timeIn || "09:00";
            timeOut = data.timeOut || "13:30";
          } else {
            // present (default)
            timeIn = data.timeIn || "09:00";
            timeOut = data.timeOut || "17:00";
          }
          
          // Use local date components to create date in company timezone
          const date = data.date;
          const year = date.getFullYear();
          const month = date.getMonth();
          const day = date.getDate();
          
          // Parse time components
          const [hours, minutes] = timeIn.split(':');
          
          // Create date in company timezone
          const clockInDate = new Date(year, month, day, parseInt(hours), parseInt(minutes), 0);
          const clockOutDate = timeOut 
            ? (() => {
                const [outHours, outMinutes] = timeOut.split(':');
                return new Date(year, month, day, parseInt(outHours), parseInt(outMinutes), 0);
              })()
            : null;
          
          // Convert from company timezone to UTC for storage
          const clockInUTC = companyTimezone !== "UTC" 
            ? fromCompanyTimezone(clockInDate, companyTimezone)
            : clockInDate;
          const clockOutUTC = clockOutDate && companyTimezone !== "UTC"
            ? fromCompanyTimezone(clockOutDate, companyTimezone)
            : clockOutDate;
          
          // CRITICAL: Remove attendanceStatus from payload - it will be derived from clockIn/clockOut duration
          // Only allow paid_leave to be explicitly set (manual-only status)
          const recordData: any = {
            employeeId: selectedEmployeeId,
            workDate: getDateKey(data.date),
            clockIn: data.status === "absent" ? null : clockInUTC.toISOString(),
            clockOut: data.status === "absent" ? null : (clockOutUTC ? clockOutUTC.toISOString() : null),
            biometricStatus: "manual",
            overrideReason: bulkReason.trim(),
          };
          
          if (data.status === "paid_leave") {
            recordData.attendanceStatus = "paid_leave";
          } else if (data.status === "absent") {
            recordData.attendanceStatus = "absent";
          } else if (data.status === "half_day") {
            recordData.attendanceStatus = "half_day";
          } else if (data.status === "present") {
            recordData.attendanceStatus = "present";
          }
          // For absent, it cannot be created (absence is derived at query-time)
          
          // If recordId exists, update the record; otherwise create new
          if (data.recordId) {
            // Check if existing record is biometric or system-generated - if so, require override modal
            // First, fetch the existing record to check if it's biometric/system
            const existingRecordResponse = await apiRequest("GET", `/api/attendance?employeeId=${selectedEmployeeId}`);
            if (existingRecordResponse.ok) {
              const existingRecords = await existingRecordResponse.json();
              const existingRecord = existingRecords.records?.find((r: any) => r.id === data.recordId);
              
              if (existingRecord) {
                const isBiometric = existingRecord.source === 'biometric' || 
                                   (existingRecord.biometricStatus === 'success' && existingRecord.deviceId && existingRecord.deviceLogHash);
                const isSystemGenerated = existingRecord.source === 'system';
                
                if (isBiometric || isSystemGenerated) {
                  results.failed++;
                  results.errors.push(`Record ${data.recordId} requires override. Use the attendance log edit to create an override.`);
                  continue;
                }
              }
            }
            
            const response = await apiRequest("PUT", `/api/attendance/${data.recordId}`, recordData);
            if (response.ok) {
              results.updated++;
            } else {
              const error = await response.json();
              results.failed++;
              results.errors.push(`Failed to update record ${data.recordId}: ${error.error || "Unknown error"}`);
            }
          } else {
            const response = await apiRequest("POST", "/api/attendance", recordData);
            if (response.ok) {
              results.created++;
            } else {
              const error = await response.json();
              results.failed++;
              results.errors.push(`Failed to create record for ${getDateKey(data.date)}: ${error.error || "Unknown error"}`);
            }
          }
        } catch (error: any) {
          results.failed++;
          results.errors.push(`Error saving ${getDateKey(data.date)}: ${error.message || "Unknown error"}`);
        }
      }
      
      if (results.failed > 0) {
        throw new Error(`Failed to save ${results.failed} record(s). ${results.errors.join("; ")}`);
      }
      
      return results;
    },
    onSuccess: async (response: any) => {
      // Invalidate all attendance-related queries to ensure sync across the system
      await invalidateAttendanceQueries(queryClient);
      
      const createdCount = response?.created || 0;
      const updatedCount = response?.updated || 0;
      
      let description = "";
      if (createdCount > 0 && updatedCount > 0) {
        description = `${createdCount} record(s) created, ${updatedCount} record(s) updated`;
      } else if (createdCount > 0) {
        description = `${createdCount} record(s) created successfully`;
      } else if (updatedCount > 0) {
        description = `${updatedCount} record(s) updated successfully`;
      } else {
        description = "Records processed";
      }
      
      toast({
        title: "Success",
        description,
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Save Failed",
        description: error.message || "Could not save attendance records",
        variant: "destructive",
      });
    },
  });

  const repairMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/attendance/repair", { daysBack: 30, dryRun: false });
      if (!res.ok) {
        const error = await res.json().catch(() => ({ error: "Failed to repair attendance" }));
        throw new Error(error.error || "Failed to repair attendance");
      }
      return await res.json();
    },
    onSuccess: () => {
      toast({
        title: "Repair Completed",
        description: "Recomputed last 30 days for your company.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
    },
    onError: (error: Error) => {
      toast({
        title: "Repair Failed",
        description: error.message || "Could not repair attendance",
        variant: "destructive",
      });
    },
  });

  const monthName = new Date(currentYear, currentMonth).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const selectedEmployee = employees?.find(e => e.id === selectedEmployeeId);

  return (
    <div className="h-full w-full bg-[#050814] relative overflow-hidden">
      {/* Background gradient blurs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute bg-[rgba(47,140,255,0.2)] blur-[120px] rounded-full w-[384px] h-[384px] -left-48 top-60" />
        <div className="absolute bg-[rgba(178,76,255,0.2)] blur-[120px] rounded-full w-[384px] h-[384px] right-48 top-80" />
        <div className="absolute bg-[rgba(255,63,191,0.1)] blur-[150px] rounded-full w-[600px] h-[600px] left-1/4 top-44" />
      </div>

      {/* Main Content */}
      <div className="relative h-full w-full flex flex-col">

        {/* Content Area */}
        <div className="flex-1 overflow-auto px-8 pt-8 pb-8">
          <div className="space-y-6 w-full relative bg-transparent">
            {/* Action Buttons */}
            {selectedEmployeeId && (
              <div className="flex gap-3 items-start flex-wrap">
                <Button
                  variant="outline"
                  onClick={() => setShowSyncConfirm(true)}
                  disabled={!selectedEmployeeId || autoSyncMutation.isPending}
                  className="bg-[rgba(14,22,42,0.6)] border-[rgba(38,52,83,0.5)] !text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                  data-testid="button-auto-sync"
                >
                  <RefreshCw className={`w-4 h-4 mr-2 ${autoSyncMutation.isPending ? "animate-spin" : ""}`} />
                  Auto Sync
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setShowRepairConfirm(true)}
                  disabled={repairMutation.isPending}
                  className="bg-[rgba(14,22,42,0.6)] border-[rgba(38,52,83,0.5)] !text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                  data-testid="button-repair-attendance"
                >
                  <RefreshCw className={`w-4 h-4 mr-2 ${repairMutation.isPending ? "animate-spin" : ""}`} />
                  Recompute Last 30 Days
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setShowSaveConfirm(true)}
                  disabled={!selectedEmployeeId || saveMutation.isPending || attendanceData.size === 0}
                  className="bg-[rgba(14,22,42,0.6)] border-[rgba(38,52,83,0.5)] !text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                  data-testid="button-save"
                >
                  <Save className="w-4 h-4 mr-2" />
                  Save All Changes
                </Button>
              </div>
            )}
            {selectedEmployeeId && (
              <div className="relative rounded-[16px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.6)] px-6 py-4">
                <p className="text-sm text-[#f9faff] mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Reason for changes (required for updates/absent)
                </p>
                <textarea
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  placeholder="Enter reason (min 5 characters)"
                  className="w-full min-h-[70px] px-3 py-2 bg-[rgba(8,13,31,0.8)] border border-[rgba(38,52,83,0.5)] rounded-[10px] text-[#f9faff] text-[13px] placeholder:text-[#8a90a3] focus:outline-none focus:ring-2 focus:ring-[rgba(178,76,255,0.5)] resize-none"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
              </div>
            )}
            {/* Employee Selector */}
            <div className="relative h-[130px] overflow-clip rounded-2xl shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
              <div className="absolute bg-[rgba(8,13,31,0.6)] h-full left-0 top-0 w-full" />
              <div className="absolute border border-[rgba(38,52,83,0.5)] border-solid h-full left-0 rounded-2xl top-0 w-full" />
              <div className="absolute flex flex-col gap-3 h-[82px] items-start left-6 right-6 top-6">
                <p className="text-sm text-[#f9faff] tracking-[0.7px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Employee
                </p>
          <Select
            value={selectedEmployeeId?.toString() || ""}
            onValueChange={(value) => setSelectedEmployeeId(parseInt(value))}
            data-testid="select-employee"
          >
                  <SelectTrigger className="bg-[rgba(14,22,42,0.6)] h-[50px] rounded-[10px] border-[rgba(38,52,83,0.5)] text-[#f9faff] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
                    <SelectValue placeholder="Select employee to manage attendance" />
            </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
              {employeesLoading ? (
                <SelectItem value="loading" disabled>Loading...</SelectItem>
              ) : (
                employees?.map((employee) => (
                        <SelectItem key={employee.id} value={employee.id.toString()} className="text-[#f9faff]">
                          {employee.firstName} {employee.lastName} - {employee.department?.name || "N/A"}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
              </div>
            </div>

            {/* Mark As Section */}
            {selectedEmployeeId && (
              <div className="relative h-[196px] overflow-clip rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
                <div className="absolute bg-[rgba(8,13,31,0.6)] h-full left-0 top-0 w-full" />
                <div className="absolute border border-[rgba(38,52,83,0.5)] border-solid h-full left-0 rounded-[16px] top-0 w-full" />
                <div className="absolute flex flex-col gap-4 h-[148px] items-start left-6 right-6 top-6">
                  <div className="h-[20px] relative w-full">
                  <p className="text-sm text-[#f9faff] tracking-[0.7px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Mark As
                  </p>
                  </div>
                  <div className="h-[112px] relative w-full flex gap-3">
                    {/* Present Button */}
                    <button
                      onClick={() => {
                        setSelectedBulkStatus("present");
                        // Apply to all calendar days
                        const newMap = new Map(attendanceData);
                        calendarDays.forEach((day) => {
                          if (day && (!isWeekend(day) || isSuperAdmin)) {
                            const dateKey = getDateKey(day);
                            const currentData = attendanceData.get(dateKey);
                            newMap.set(dateKey, {
                              date: day,
                              status: "present",
                              timeIn: currentData?.timeIn || "09:00",
                              timeOut: currentData?.timeOut || "17:00",
                              recordId: currentData?.recordId,
                            });
                          }
                        });
                        setAttendanceData(newMap);
                      }}
                      className="relative h-[112px] overflow-clip rounded-[14px] flex-1"
                    >
                      <div className="absolute bg-[rgba(14,22,42,0.6)] h-full left-0 rounded-[14px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] top-0 w-full" />
                      {selectedBulkStatus === "present" && (
                        <div className="absolute bg-gradient-to-b from-[rgba(47,140,255,0.5)] h-full left-0 opacity-20 rounded-[14px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] to-[rgba(118,180,255,0.5)] top-0 w-full" />
                      )}
                      <div className="absolute flex flex-col gap-[12px] h-[80px] items-center left-[16px] top-[16px] w-full">
                        <div className="bg-gradient-to-b flex-1 from-[rgba(47,140,255,0.5)] min-h-0 min-w-0 relative rounded-[10px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] w-[48.96px]">
                          <div className="bg-clip-padding border-0 border-transparent border-solid flex flex-col h-full items-start pb-0 pt-[2.04px] px-[2.04px] relative w-full">
                            <div className="bg-[rgba(8,13,31,0.8)] flex h-[44.88px] items-center justify-center relative rounded-[10px] w-full">
                              {!iconErrors["present"] ? (
                                <img
                                  src={imgIcon3}
                                  alt="Present"
                                  className="block size-[24.48px]"
                                  onError={() => setIconErrors((prev) => ({ ...prev, present: true }))}
                                />
                              ) : (
                                <Check className="w-5 h-5 text-white" />
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="h-[20px] relative w-full">
                          <p className="absolute text-sm text-[#f9faff] text-center left-1/2 top-[-1px] translate-x-[-50%] whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Present
                        </p>
                        </div>
                      </div>
                    </button>

                    {/* Absent Button */}
                    <button
                      onClick={() => {
                        if (!isAdminOrSuperAdmin) {
                          toast({
                            title: "Access Restricted",
                            description: "Only Admin or Super Admin can mark attendance as absent.",
                            variant: "destructive",
                          });
                          return;
                        }
                        setSelectedBulkStatus("absent");
                        const newMap = new Map(attendanceData);
                        calendarDays.forEach((day) => {
                          if (day && (!isWeekend(day) || isSuperAdmin)) {
                            const dateKey = getDateKey(day);
                            newMap.set(dateKey, {
                              date: day,
                              status: "absent",
                              timeIn: "",
                              timeOut: "",
                              recordId: attendanceData.get(dateKey)?.recordId,
                            });
                          }
                        });
                        setAttendanceData(newMap);
                      }}
                      className={`relative h-[112px] overflow-clip rounded-[14px] flex-1 ${!isAdminOrSuperAdmin ? "opacity-60 cursor-not-allowed" : ""}`}
                      disabled={!isAdminOrSuperAdmin}
                    >
                      <div className="absolute bg-[rgba(14,22,42,0.6)] h-full left-0 rounded-[14px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] top-0 w-full" />
                      {selectedBulkStatus === "absent" && (
                        <div className="absolute bg-gradient-to-b from-[rgba(255,63,191,0.2)] h-full left-0 opacity-20 rounded-[14px] to-[rgba(255,123,212,0.2)] top-0 w-full" />
                      )}
                      <div className="absolute flex flex-col gap-[12px] h-[80px] items-center left-[16px] top-[16px] w-full">
                        <div className="bg-gradient-to-b flex-1 from-[rgba(255,63,191,0.5)] min-h-0 min-w-0 relative rounded-[10px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] w-[48px]">
                          <div className="bg-clip-padding border-0 border-transparent border-solid flex flex-col h-full items-start pb-0 pt-[2px] px-[2px] relative w-full">
                            <div className="bg-[rgba(8,13,31,0.8)] flex h-[44px] items-center justify-center relative rounded-[10px] w-full">
                              {!iconErrors["absent"] ? (
                                <img
                                  src={imgIcon5}
                                  alt="Absent"
                                  className="block size-[24px]"
                                  onError={() => setIconErrors((prev) => ({ ...prev, absent: true }))}
                                />
                              ) : (
                                <X className="w-5 h-5 text-white" />
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="h-[20px] relative w-full">
                          <p className="absolute text-sm text-[#c3c8d9] text-center left-1/2 top-[-1px] translate-x-[-50%] whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Absent
                        </p>
                        </div>
                      </div>
                    </button>

                    {/* Paid Leave Button */}
                    <button
                      onClick={() => {
                        setSelectedBulkStatus("paid_leave");
                        const newMap = new Map(attendanceData);
                        calendarDays.forEach((day) => {
                          if (day && (!isWeekend(day) || isSuperAdmin)) {
                            const dateKey = getDateKey(day);
                            newMap.set(dateKey, {
                              date: day,
                              status: "paid_leave",
                              timeIn: "",
                              timeOut: "",
                              recordId: attendanceData.get(dateKey)?.recordId,
                            });
                          }
                        });
                        setAttendanceData(newMap);
                      }}
                      className="relative h-[112px] overflow-clip rounded-[14px] flex-1"
                    >
                      <div className="absolute bg-[rgba(14,22,42,0.6)] h-full left-0 rounded-[14px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] top-0 w-full" />
                      {selectedBulkStatus === "paid_leave" && (
                        <div className="absolute bg-gradient-to-b from-[rgba(178,76,255,0.2)] h-full left-0 opacity-20 rounded-[14px] to-[rgba(208,140,255,0.2)] top-0 w-full" />
                      )}
                      <div className="absolute flex flex-col gap-[12px] h-[80px] items-center left-[16px] top-[16px] w-full">
                        <div className="bg-gradient-to-b flex-1 from-[rgba(178,76,255,0.5)] min-h-0 min-w-0 relative rounded-[10px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] w-[48px]">
                          <div className="bg-clip-padding border-0 border-transparent border-solid flex flex-col h-full items-start pb-0 pt-[2px] px-[2px] relative w-full">
                            <div className="bg-[rgba(8,13,31,0.8)] flex h-[44px] items-center justify-center relative rounded-[10px] w-full">
                              {!iconErrors["paid_leave"] ? (
                                <img
                                  src={imgIcon6}
                                  alt="Paid leave"
                                  className="block size-[24px]"
                                  onError={() => setIconErrors((prev) => ({ ...prev, paid_leave: true }))}
                                />
                              ) : (
                                <Briefcase className="w-5 h-5 text-white" />
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="h-[20px] relative w-full">
                          <p className="absolute text-sm text-[#c3c8d9] text-center left-1/2 top-[-1px] translate-x-[-50%] whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Paid Leave
                        </p>
                        </div>
                      </div>
                    </button>

                    {/* Half Day Button */}
                    <button
                      onClick={() => {
                        setSelectedBulkStatus("half_day");
                        const newMap = new Map(attendanceData);
                        calendarDays.forEach((day) => {
                          if (day && (!isWeekend(day) || isSuperAdmin)) {
                            const dateKey = getDateKey(day);
                            const currentData = attendanceData.get(dateKey);
                            newMap.set(dateKey, {
                              date: day,
                              status: "half_day",
                              timeIn: currentData?.timeIn || "09:00",
                              timeOut: currentData?.timeOut || "13:00",
                              recordId: currentData?.recordId,
                            });
                          }
                        });
                        setAttendanceData(newMap);
                      }}
                      className="relative h-[112px] overflow-clip rounded-[14px] flex-1"
                    >
                      <div className="absolute bg-[rgba(14,22,42,0.6)] h-full left-0 rounded-[14px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] top-0 w-full" />
                      {selectedBulkStatus === "half_day" && (
                        <div className="absolute bg-gradient-to-b from-[rgba(234,179,8,0.2)] h-full left-0 opacity-20 rounded-[14px] to-[rgba(250,204,21,0.2)] top-0 w-full" />
                      )}
                      <div className="absolute flex flex-col gap-[12px] h-[80px] items-center left-[16px] top-[16px] w-full">
                        <div className="bg-gradient-to-b flex-1 from-[rgba(234,179,8,0.5)] min-h-0 min-w-0 relative rounded-[10px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] w-[48px]">
                          <div className="bg-clip-padding border-0 border-transparent border-solid flex flex-col h-full items-start pb-0 pt-[2px] px-[2px] relative w-full">
                            <div className="bg-[rgba(8,13,31,0.8)] flex h-[44px] items-center justify-center relative rounded-[10px] w-full">
                              {!iconErrors["half_day"] ? (
                                <img
                                  src={imgIcon4}
                                  alt="Half day"
                                  className="block size-[24px]"
                                  onError={() => setIconErrors((prev) => ({ ...prev, half_day: true }))}
                                />
                              ) : (
                                <Sun className="w-5 h-5 text-yellow-300" />
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="h-[20px] relative w-full">
                          <p className="absolute text-sm text-[#c3c8d9] text-center left-1/2 top-[-1px] translate-x-[-50%] whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Half Day
                        </p>
                        </div>
                      </div>
                    </button>

                  </div>
                </div>
              </div>
            )}

            {/* Calendar */}
            {selectedEmployeeId && (
              <div className="relative overflow-clip rounded-2xl">
                <div className="absolute bg-[rgba(8,13,31,0.6)] h-full left-0 top-0 w-full" />
                <div className="absolute border border-[rgba(38,52,83,0.5)] border-solid h-full left-0 rounded-2xl top-0 w-full" />
                <div className="relative flex flex-col gap-8 p-8">
                  {/* Calendar Header */}
                  <div className="flex items-center justify-between h-10">
                    <div className="flex items-center gap-3 h-10">
                      <button
                        onClick={handlePrevMonth}
                        className="bg-gradient-to-b flex flex-col from-[rgba(47,140,255,0.2)] items-start pb-0 pt-[2px] px-[2px] rounded-[10px] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)] size-10 to-[rgba(178,76,255,0.2)]"
                      >
                        <div className="bg-[#050814] flex h-9 items-center justify-center rounded-[10px] w-full">
                          {!iconErrors["calendarPrev"] ? (
                            <img
                              src={imgIcon}
                              alt="Previous month"
                              className="block size-5"
                              onError={() => setIconErrors((prev) => ({ ...prev, calendarPrev: true }))}
                            />
                          ) : (
                            <ChevronLeft className="w-5 h-5 text-[#76b4ff]" />
                          )}
                        </div>
                      </button>
                      <h2 className="text-xl text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {monthName}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2 h-10">
                      <button
                        onClick={handlePrevMonth}
                        className="overflow-clip rounded-[10px] size-10 relative"
                      >
                        <div className="absolute bg-[rgba(8,13,31,0.6)] left-0 size-10 top-0" />
                        <div className="absolute border border-[rgba(47,140,255,0.2)] border-solid left-0 size-10 top-0" />
                        <div className="absolute flex items-center justify-center left-0 size-10 top-0">
                          {!iconErrors["calendarPrevSmall"] ? (
                            <img
                              src={imgIcon1}
                              alt="Previous month"
                              className="block size-5"
                              onError={() => setIconErrors((prev) => ({ ...prev, calendarPrevSmall: true }))}
                            />
                          ) : (
                            <ChevronLeft className="w-5 h-5 text-[#76b4ff]" />
                          )}
                        </div>
                      </button>
                      <button
                        onClick={handleNextMonth}
                        className="overflow-clip rounded-[10px] size-10 relative"
                      >
                        <div className="absolute bg-[rgba(8,13,31,0.6)] left-0 size-10 top-0" />
                        <div className="absolute border border-[rgba(47,140,255,0.2)] border-solid left-0 size-10 top-0" />
                        <div className="absolute flex items-center justify-center left-0 size-10 top-0">
                          {!iconErrors["calendarNextSmall"] ? (
                            <img
                              src={imgIcon2}
                              alt="Next month"
                              className="block size-5"
                              onError={() => setIconErrors((prev) => ({ ...prev, calendarNextSmall: true }))}
                            />
                          ) : (
                            <ChevronRight className="w-5 h-5 text-[#76b4ff]" />
                          )}
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Calendar Grid */}
                  {attendanceLoading ? (
                    <div className="text-center py-8 text-[#c3c8d9]">Loading attendance...</div>
                  ) : (
                    <div className="flex flex-col gap-4">
                      {/* Week Days Header */}
                      <div className="grid grid-cols-7 gap-3 h-8">
                        {weekDays.map((day) => (
                          <div key={day} className="relative">
                            <p className="absolute font-['Aeonik',sans-serif] leading-4 left-1/2 not-italic text-xs text-[rgba(118,180,255,0.7)] text-center top-2 tracking-[0.6px] uppercase translate-x-[-50%]">
                              {day}
                            </p>
                    </div>
                  ))}
                </div>

                      {/* Calendar Days */}
                      <div className="grid grid-cols-7 gap-3">
                  {calendarDays.map((day, index) => {
                    if (!day) {
                      return <div key={`empty-${index}`} className="aspect-square" />;
                    }

                    const dateKey = getDateKey(day);
                    const dayData = attendanceData.get(dateKey);
                    const isWeekendDay = isWeekend(day);
                    const canEdit = !isWeekendDay || isSuperAdmin;
                    const status = dayData?.status;

                    // Get status badge info
                    const getStatusBadge = () => {
                      const effectiveStatus = status?.toLowerCase() || (!isWeekendDay ? "absent" : null);

                      console.log({status})
                      if (!effectiveStatus) return null;
                      
                      if (effectiveStatus.toLocaleLowerCase() === "present") {
                        return {
                          icon: imgIcon3,
                          iconFallback: <Check className="w-4 h-4 text-white" />,
                          text: "Present",
                          gradient: "bg-gradient-to-b from-[rgba(47,140,255,0.5)] to-[rgba(118,180,255,0.5)] opacity-50",
                          showTimes: true,
                        };
                      }
                      if (effectiveStatus.toLocaleLowerCase() === "active") {
                        return {
                          icon: imgIcon3,
                          iconFallback: <Check className="w-4 h-4 text-white" />,
                          text: "Active",
                          gradient: "bg-gradient-to-b from-[rgba(208,202,231,0.5)] to-[rgba(118,180,255,0.5)] opacity-50",
                          showTimes: true,
                        };
                      }
                      if (effectiveStatus.toLowerCase() === "absent") {
                        return {
                          icon: imgIcon5,
                          iconFallback: <X className="w-4 h-4 text-white" />,
                          text: "Absent",
                          gradient: "bg-gradient-to-b from-[rgba(255,63,191,0.5)] to-[rgba(255,123,212,0.5)] opacity-50",
                          showTimes: true,
                        };
                      }
                      if (effectiveStatus.toLocaleLowerCase() === "paid_leave") {
                        return {
                          icon: imgIcon6,
                          iconFallback: <Briefcase className="w-4 h-4 text-white" />,
                          text: "Paid Leave",
                          gradient: "bg-gradient-to-b from-[rgba(178,76,255,0.5)] to-[rgba(208,140,255,0.5)] opacity-50",
                          showTimes: false,
                        };
                      }
                      if (effectiveStatus.toLocaleLowerCase() === "half_day") {
                        return {
                          icon: imgIcon4,
                          iconFallback: <Sun className="w-4 h-4 text-yellow-300" />,
                          text: "Half Day",
                          gradient: "bg-gradient-to-b from-[rgba(217,172,49,0.5)] to-[rgba(255,232,54,0.5)] opacity-50",
                          showTimes: true,
                        };
                      }
                      return null;
                    };

                    const statusBadge = getStatusBadge();
                    const dayNumber = day.getDate();

                    return (
                      <div className="group relative overflow-visible" key={dateKey}>
                        <button
                          onClick={() => cycleStatus(day)}
                          disabled={!canEdit}
                          className="relative overflow-hidden rounded-[14px] h-[154px] w-full border border-[rgba(38,52,83,0.5)] hover:opacity-80 transition-opacity"
                          data-testid={`button-status-${dateKey}`}
                        >
                          {/* Base background */}
                          <div className="absolute bg-[rgba(14,22,42,0.6)] left-0 rounded-[14px] size-[154px] top-0" />
                        
                        {/* Subtle gradient for default days */}
                        {!status && (
                          <div 
                            className="absolute left-0 rounded-[14px] size-[154px] top-0" 
                            style={{ backgroundImage: "linear-gradient(135deg, rgba(47, 140, 255, 0.01) 0%, rgba(0, 0, 0, 0) 100%)" }}
                          />
                        )}
                        
                        {/* Weekend overlay */}
                        {isWeekendDay && (
                          <div className="absolute bg-[rgba(255,63,191,0.05)] left-0 rounded-[14px] size-[154px] top-0" />
                        )}
                        
                        {/* Status gradient overlay */}
                        {statusBadge && (
                          <div className={`absolute ${statusBadge.gradient} left-0 rounded-[14px] size-[154px] top-0`} />
                        )}
                        
                        {/* Status badge - different layout for Present/Half Day vs Absent/Paid Leave */}
                        {statusBadge ? (
                          <>
                            {statusBadge.showTimes ? (
                              /* Top-left badge for Present and Half Day */
                              <>
                                <div className="absolute content-stretch flex gap-[15px] items-center justify-center left-[15px] top-[14px]">
                                  <div className="bg-[rgba(0,0,0,0)] content-stretch flex flex-col items-center justify-center p-[2.04px] relative rounded-[8px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] shrink-0 size-[32px]">
                                    <div className="content-stretch flex items-center justify-center relative rounded-[8px] shrink-0 size-[30px]">
                                      {status && !iconErrors[status] ? (
                                        <img
                                          alt={statusBadge.text}
                                          className="block max-w-none size-[18px]"
                                          src={statusBadge.icon}
                                          onError={() => status && setIconErrors((prev) => ({ ...prev, [status]: true }))}
                                        />
                                      ) : (
                                        <div className="size-[18px] flex items-center justify-center">
                                          {statusBadge.iconFallback}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                  <p className="font-['Aeonik',sans-serif] leading-[28px] not-italic relative shrink-0 text-[#f9faff] text-[16px] text-center">
                                    {statusBadge.text}
                                  </p>
                                </div>
                                
                                {/* Clock-in/Clock-out times (for Present and Half Day) - hide on hover when inputs show */}
                                <div className="absolute content-stretch flex flex-col gap-[10px] items-start left-1/2 top-[66px] translate-x-[-50%] w-[125px] opacity-100 group-hover:opacity-0 group-hover:pointer-events-none transition-opacity duration-200">
                                  <div className="content-stretch flex flex-col font-['Aeonik',sans-serif] items-start leading-[16px] not-italic relative shrink-0 w-[58px] whitespace-pre-wrap">
                                    <p className="relative shrink-0 text-[#c4ffd0] text-[10px] w-full">
                                      Clock-in
                                    </p>
                                    <p className="relative shrink-0 text-[#f9faff] text-[14px] w-full">
                                      {dayData?.timeIn ? formatTime12Hour(dayData.timeIn) : "--:-- --"}
                                    </p>
                                  </div>
                                  <div className="content-stretch flex flex-col font-['Aeonik',sans-serif] items-start leading-[16px] not-italic relative shrink-0 w-[56px] whitespace-pre-wrap">
                                    <p className="relative shrink-0 text-[#92c3ff] text-[10px] w-full">
                                      Clock-out
                                    </p>
                                    <p className="relative shrink-0 text-[#f9faff] text-[14px] w-full">
                                      {dayData?.timeOut ? formatTime12Hour(dayData.timeOut) : "--:-- --"}
                                    </p>
                                  </div>
                                </div>
                              </>
                            ) : (
                              /* Centered badge for Absent/Paid Leave - single display */
                              <div className="absolute content-stretch flex gap-[10px] items-center justify-center left-1/2 top-1/2 translate-x-[-50%] translate-y-[-50%]">
                                <div className="bg-[rgba(0,0,0,0)] content-stretch flex flex-col items-center justify-center p-[2.4px] relative rounded-[10px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] shrink-0 size-[32px]">
                                  <div className="content-stretch flex items-center justify-center relative rounded-[10px] shrink-0 size-[30px]">
                                    {status && !iconErrors[status] ? (
                                      <img
                                        alt={statusBadge.text}
                                        className="block max-w-none size-[16px]"
                                        src={statusBadge.icon}
                                        onError={() => status && setIconErrors((prev) => ({ ...prev, [status]: true }))}
                                      />
                                    ) : (
                                      <div className="size-[16px] flex items-center justify-center">
                                        {statusBadge.iconFallback}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <p className="font-['Aeonik',sans-serif] leading-[28px] not-italic relative shrink-0 text-[#f9faff] text-[16px] text-center">
                                  {statusBadge.text}
                                </p>
                              </div>
                            )}
                          </>
                        ) : (
                          /* Default day number display */
                          <div className="absolute h-[28px] left-1/2 top-[63px] translate-x-[-50%]">
                            <p className="absolute font-['Aeonik',sans-serif] leading-[28px] left-1/2 not-italic text-[#8a90a3] text-[18px] text-center top-0 translate-x-[-50%]">
                              {dayNumber}
                            </p>
                          </div>
                        )}
                      </button>
                      
                      {/* Time input fields (editable) - shown on hover/click for Present/Half Day, replaces formatted display */}
                      {statusBadge?.showTimes && dayData && (
                        <div className="absolute content-stretch flex flex-col gap-[10px] items-start left-1/2 top-[66px] translate-x-[-50%] w-[125px] opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-20 pointer-events-none group-hover:pointer-events-auto">
                          <div className="content-stretch flex flex-col font-['Aeonik',sans-serif] items-start leading-[16px] not-italic relative shrink-0 w-[58px] whitespace-pre-wrap">
                            <p className="relative shrink-0 text-[#c4ffd0] text-[10px] w-full">
                              Clock-in
                            </p>
                            <Input
                              type="time"
                              value={dayData.timeIn || ""}
                              onChange={(e) => handleTimeChange(day, 'timeIn', e.target.value)}
                              className="h-[28px] w-[58px] text-xs bg-[rgba(8,13,31,0.98)] border-[rgba(38,52,83,0.6)] text-[#f9faff] rounded-md px-2 shadow-xl border"
                              placeholder="09:00"
                              disabled={!canEdit}
                              onClick={(e) => {
                                e.stopPropagation();
                                const inputContainer = e.currentTarget.parentElement?.parentElement;
                                if (inputContainer) {
                                  inputContainer.classList.remove('opacity-0');
                                  inputContainer.classList.add('opacity-100', 'pointer-events-auto');
                                }
                              }}
                              onFocus={(e) => {
                                e.stopPropagation();
                                const inputContainer = e.currentTarget.parentElement?.parentElement;
                                if (inputContainer) {
                                  inputContainer.classList.remove('opacity-0');
                                  inputContainer.classList.add('opacity-100', 'pointer-events-auto');
                                }
                              }}
                              data-testid={`input-timein-${dateKey}`}
                            />
                          </div>
                          <div className="content-stretch flex flex-col font-['Aeonik',sans-serif] items-start leading-[16px] not-italic relative shrink-0 w-[56px] whitespace-pre-wrap">
                            <p className="relative shrink-0 text-[#92c3ff] text-[10px] w-full">
                              Clock-out
                            </p>
                            <Input
                              type="time"
                              value={dayData.timeOut || ""}
                              onChange={(e) => handleTimeChange(day, 'timeOut', e.target.value)}
                              className="h-[28px] w-[56px] text-xs bg-[rgba(8,13,31,0.98)] border-[rgba(38,52,83,0.6)] text-[#f9faff] rounded-md px-2 shadow-xl border"
                              placeholder="17:00"
                              disabled={!canEdit}
                              onClick={(e) => {
                                e.stopPropagation();
                                const inputContainer = e.currentTarget.parentElement?.parentElement;
                                if (inputContainer) {
                                  inputContainer.classList.remove('opacity-0');
                                  inputContainer.classList.add('opacity-100', 'pointer-events-auto');
                                }
                              }}
                              onFocus={(e) => {
                                e.stopPropagation();
                                const inputContainer = e.currentTarget.parentElement?.parentElement;
                                if (inputContainer) {
                                  inputContainer.classList.remove('opacity-0');
                                  inputContainer.classList.add('opacity-100', 'pointer-events-auto');
                                }
                              }}
                              data-testid={`input-timeout-${dateKey}`}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                    );
                  })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      
      <ConfirmDialog
        open={showSyncConfirm}
        onOpenChange={setShowSyncConfirm}
        onConfirm={() => autoSyncMutation.mutate()}
        title="Auto Sync Attendance"
        description={`Are you sure you want to sync attendance data from the biometric device for ${employees?.find(e => e.id === selectedEmployeeId)?.firstName} ${employees?.find(e => e.id === selectedEmployeeId)?.lastName} for ${new Date(currentYear, currentMonth).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}? This will fetch all records from the device.`}
        confirmText="Sync Now"
      />
      
      <ConfirmDialog
        open={showSaveConfirm}
        onOpenChange={setShowSaveConfirm}
        onConfirm={() => saveMutation.mutate()}
        title="Save Bulk Attendance"
        description={`Are you sure you want to save ${Array.from(attendanceData.values()).filter(d => d.status).length} attendance records for ${employees?.find(e => e.id === selectedEmployeeId)?.firstName} ${employees?.find(e => e.id === selectedEmployeeId)?.lastName}? This will create or update multiple attendance records.`}
        confirmText="Save Records"
      />

      <ConfirmDialog
        open={showRepairConfirm}
        onOpenChange={setShowRepairConfirm}
        onConfirm={() => repairMutation.mutate()}
        title="Recompute Attendance (Last 30 Days)"
        description="This will recompute attendance days from biometric logs for the last 30 days. Manual overrides are preserved."
        confirmText="Recompute Now"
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
          void invalidateAttendanceQueries(queryClient);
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
