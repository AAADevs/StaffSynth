import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Save, RefreshCw, Check, X, Briefcase, Sun, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { fromCompanyTimezone, toCompanyTimezone } from "@/lib/timezone";
import type { EmployeeWithDepartment, AttendanceRecord } from "@shared/schema";
import { ConfirmDialog } from "@/components/confirm-dialog";

// Figma asset URLs
const imgIcon = "https://www.figma.com/api/mcp/asset/c9114dd7-c0d1-48e8-9b69-923b38311121";
const imgIcon1 = "https://www.figma.com/api/mcp/asset/55a42409-258e-4b8c-ac2e-802bf7126fe3";
const imgIcon2 = "https://www.figma.com/api/mcp/asset/09cb25ec-3f92-432d-b858-88b98ca7aed4";
const imgIcon3 = "https://www.figma.com/api/mcp/asset/4658668f-bdc9-4765-a73e-699f04b46544";
const imgIcon4 = "https://www.figma.com/api/mcp/asset/a9e0d15a-8241-4369-a789-d3efd04eb0c6";
const imgIcon5 = "https://www.figma.com/api/mcp/asset/82453b6a-218e-418c-8b88-1bbe011a7099";
const imgIcon6 = "https://www.figma.com/api/mcp/asset/f090e537-f427-485d-9599-3e5f439b3800";
const imgIcon17 = "https://www.figma.com/api/mcp/asset/95389a67-4196-4ef3-8d7c-1113a64cd6b2";
const imgIcon18 = "https://www.figma.com/api/mcp/asset/0b3f5b7d-14e5-4870-8e2c-a7c73387e45a";

type AttendanceStatus = "present" | "absent" | "half_day" | "paid_leave" | null;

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

export default function BulkCalendar() {
  const { toast } = useToast();
  const { user } = useAuth();
  const companyTimezone = useCompanyTimezone();
  const today = new Date();
  
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  const [currentMonth, setCurrentMonth] = useState(today.getMonth());
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [attendanceData, setAttendanceData] = useState<Map<string, DayAttendance>>(new Map());
  const [showSyncConfirm, setShowSyncConfirm] = useState(false);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);
  const [selectedBulkStatus, setSelectedBulkStatus] = useState<AttendanceStatus | null>(null);
  const [iconErrors, setIconErrors] = useState<Record<string, boolean>>({});

  // Fetch current user to check if super admin
  const { data: currentUser } = useQuery<any>({
    queryKey: ["/api/auth/user"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/auth/user");
      if (!res.ok) return null;
      return await res.json();
    },
  });

  const isSuperAdmin = currentUser?.role === "super_admin";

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
  useMemo(() => {
    if (!existingAttendance || !Array.isArray(existingAttendance) || !selectedEmployeeId) return;
    
    // First, group records by date to handle duplicates
    const recordsByDate = new Map<string, AttendanceRecord[]>();
    
    existingAttendance.forEach((record) => {
      // Convert UTC date back to company timezone to get the correct local date
      const clockInUTC = new Date(record.clockIn);
      const clockInLocal = companyTimezone !== "UTC" 
        ? toCompanyTimezone(clockInUTC, companyTimezone)
        : clockInUTC;
      
      const dateKey = getDateKey(clockInLocal);
      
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
      
      // Convert UTC date back to company timezone
      const clockInUTC = new Date(record.clockIn);
      const clockInLocal = companyTimezone !== "UTC" 
        ? toCompanyTimezone(clockInUTC, companyTimezone)
        : clockInUTC;
      
      // Map attendanceStatus from record - check multiple possible field names
      const status: AttendanceStatus = (record as any).attendanceStatus || 
                                       (record as any).attendance_status || 
                                       "present";
      
      // For absent/paid_leave, they might have clockIn at 00:00, so handle time display
      let timeIn = "";
      let timeOut = "";
      
      if (status === "absent" || status === "paid_leave") {
        // For absent/paid_leave, times are not meaningful, but we need to show something
        // Use empty strings to match the UI behavior
        timeIn = "";
        timeOut = "";
      } else {
        // For present/half_day, show actual times in company timezone
        timeIn = clockInLocal.toTimeString().substring(0, 5);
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
        date: clockInLocal,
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
      isPresent: null,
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
          // Prepare time values
          let timeIn: string;
          let timeOut: string | null = null;
          
          if (data.status === "absent" || data.status === "paid_leave") {
            timeIn = "00:00";
            timeOut = null;
          } else if (data.status === "half_day") {
            timeIn = data.timeIn || "09:00";
            timeOut = data.timeOut || "13:30";
          } else {
            // present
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
          
          const recordData = {
            employeeId: selectedEmployeeId,
            clockIn: clockInUTC.toISOString(),
            clockOut: clockOutUTC ? clockOutUTC.toISOString() : null,
            biometricStatus: "manual",
            attendanceStatus: data.status || "present",
          };
          
          // If recordId exists, update the record; otherwise create new
          if (data.recordId) {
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
      await queryClient.invalidateQueries({ 
        queryKey: ["/api/attendance"],
        exact: false, // Match all queries that start with this key
      });
      await queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/attendance/recent"] });
      await queryClient.invalidateQueries({ 
        queryKey: ["/api/attendance", selectedEmployeeId, currentMonth, currentYear] 
      });
      
      // Force refetch of the calendar's own query to show updated data immediately
      await queryClient.refetchQueries({ 
        queryKey: ["/api/attendance", selectedEmployeeId, currentMonth, currentYear],
        exact: true,
      });
      
      // Force refetch of all attendance queries
      await queryClient.refetchQueries({ 
        queryKey: ["/api/attendance"],
        exact: false,
      });
      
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
              <div className="flex gap-3 items-start">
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
                                  src={imgIcon}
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
                        setSelectedBulkStatus("absent");
                        const newMap = new Map(attendanceData);
                        calendarDays.forEach((day) => {
                          if (day && (!isWeekend(day) || isSuperAdmin)) {
                            const dateKey = day.toISOString().split('T')[0];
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
                      className="relative h-[112px] overflow-clip rounded-[14px] flex-1"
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
                                  src={imgIcon1}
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
                            const dateKey = day.toISOString().split('T')[0];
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
                                  src={imgIcon2}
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
                            const dateKey = day.toISOString().split('T')[0];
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
                                  src={imgIcon3}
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
                              src={imgIcon4}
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
                              src={imgIcon5}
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
                              src={imgIcon6}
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

                          // Get button styling based on current status
                          const getButtonStyle = () => {
                            const status = dayData?.status;
                            if (!status) {
                              return {
                                className: `relative overflow-clip rounded-[14px] h-[154px] ${
                                  isWeekendDay ? "bg-[rgba(255,63,191,0.05)]" : "bg-[rgba(14,22,42,0.6)]"
                                } border border-[rgba(38,52,83,0.5)] hover:opacity-80 transition-opacity`,
                                text: day.getDate().toString(),
                                textColor: "text-[#8a90a3]",
                              };
                            }
                            if (status === "present") {
                              return {
                                className: "relative overflow-clip rounded-[14px] h-[154px] bg-[rgba(14,22,42,0.6)] border border-[rgba(38,52,83,0.5)] hover:opacity-80 transition-opacity",
                                text: "Present",
                                textColor: "text-green-400",
                              };
                            }
                            if (status === "absent") {
                              return {
                                className: "relative overflow-clip rounded-[14px] h-[154px] bg-[rgba(14,22,42,0.6)] border border-[rgba(38,52,83,0.5)] hover:opacity-80 transition-opacity",
                                text: "Absent",
                                textColor: "text-red-400",
                              };
                            }
                            if (status === "paid_leave") {
                              return {
                                className: "relative overflow-clip rounded-[14px] h-[154px] bg-[rgba(14,22,42,0.6)] border border-[rgba(38,52,83,0.5)] hover:opacity-80 transition-opacity",
                                text: "PL",
                                textColor: "text-purple-400",
                              };
                            }
                            if (status === "half_day") {
                              return {
                                className: "relative overflow-clip rounded-[14px] h-[154px] bg-[rgba(14,22,42,0.6)] border border-[rgba(38,52,83,0.5)] hover:opacity-80 transition-opacity",
                                text: "HD",
                                textColor: "text-yellow-400",
                              };
                            }
                            return {
                              className: "relative overflow-clip rounded-[14px] h-[154px] bg-[rgba(14,22,42,0.6)] border border-[rgba(38,52,83,0.5)]",
                              text: day.getDate().toString(),
                              textColor: "text-[#8a90a3]",
                            };
                    };

                          const buttonStyle = getButtonStyle();

                    return (
                            <button
                        key={dateKey}
                              onClick={() => cycleStatus(day)}
                              disabled={!canEdit}
                              className={buttonStyle.className}
                              data-testid={`button-status-${dateKey}`}
                          >
                              <p className={`absolute font-['Aeonik',sans-serif] leading-7 left-1/2 not-italic text-lg text-center top-[63px] translate-x-[-50%] ${buttonStyle.textColor}`}>
                                {buttonStyle.text}
                              </p>
                        {(dayData?.status === "present" || dayData?.status === "half_day") && (
                                <div className="absolute bottom-2 left-2 right-2 space-y-1">
                            <Input
                              type="time"
                              value={dayData.timeIn}
                              onChange={(e) => handleTimeChange(day, 'timeIn', e.target.value)}
                                    className="h-6 text-xs bg-[rgba(8,13,31,0.8)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                              placeholder="Time In"
                              disabled={!canEdit}
                                    onClick={(e) => e.stopPropagation()}
                              data-testid={`input-timein-${dateKey}`}
                            />
                            <Input
                              type="time"
                              value={dayData.timeOut}
                              onChange={(e) => handleTimeChange(day, 'timeOut', e.target.value)}
                                    className="h-6 text-xs bg-[rgba(8,13,31,0.8)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                              placeholder="Time Out"
                              disabled={!canEdit}
                                    onClick={(e) => e.stopPropagation()}
                              data-testid={`input-timeout-${dateKey}`}
                            />
                          </div>
                        )}
                            </button>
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
    </div>
  );
}
