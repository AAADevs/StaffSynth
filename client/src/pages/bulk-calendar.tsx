import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Save, RefreshCw, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Link } from "wouter";
import type { Employee, AttendanceRecord } from "@shared/schema";
import { ConfirmDialog } from "@/components/confirm-dialog";

interface DayAttendance {
  date: Date;
  isPresent: boolean | null;
  timeIn: string;
  timeOut: string;
  recordId?: number;
}

export default function BulkCalendar() {
  const { toast } = useToast();
  const today = new Date();
  
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  const [currentMonth, setCurrentMonth] = useState(today.getMonth());
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [attendanceData, setAttendanceData] = useState<Map<string, DayAttendance>>(new Map());
  const [showSyncConfirm, setShowSyncConfirm] = useState(false);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);

  const { data: employees, isLoading: employeesLoading } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  const { data: existingAttendance, isLoading: attendanceLoading } = useQuery<AttendanceRecord[]>({
    queryKey: ["/api/attendance", selectedEmployeeId, currentMonth, currentYear],
    queryFn: async () => {
      if (!selectedEmployeeId) return [];
      
      const response = await fetch(
        `/api/attendance?employeeId=${selectedEmployeeId}&month=${currentMonth}&year=${currentYear}`
      );
      
      if (!response.ok) {
        throw new Error("Failed to fetch attendance records");
      }
      
      return response.json();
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
    if (!existingAttendance || !selectedEmployeeId) return;
    
    const newData = new Map<string, DayAttendance>();
    
    existingAttendance.forEach((record) => {
      const clockInDate = new Date(record.clockIn);
      const dateKey = clockInDate.toISOString().split('T')[0];
      
      newData.set(dateKey, {
        date: clockInDate,
        isPresent: true,
        timeIn: clockInDate.toTimeString().substring(0, 5),
        timeOut: record.clockOut ? new Date(record.clockOut).toTimeString().substring(0, 5) : "",
        recordId: record.id,
      });
    });
    
    setAttendanceData(newData);
  }, [existingAttendance, selectedEmployeeId]);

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

  const handlePresent = (date: Date) => {
    const dateKey = date.toISOString().split('T')[0];
    const currentData = attendanceData.get(dateKey);
    
    const newMap = new Map(attendanceData);
    newMap.set(dateKey, {
      date,
      isPresent: true,
      timeIn: currentData?.timeIn || "09:00",
      timeOut: currentData?.timeOut || "17:00",
      recordId: currentData?.recordId,
    });
    setAttendanceData(newMap);
  };

  const handleAbsent = (date: Date) => {
    const dateKey = date.toISOString().split('T')[0];
    const currentData = attendanceData.get(dateKey);
    
    const newMap = new Map(attendanceData);
    newMap.set(dateKey, {
      date,
      isPresent: false,
      timeIn: currentData?.timeIn || "",
      timeOut: currentData?.timeOut || "",
      recordId: currentData?.recordId,
    });
    setAttendanceData(newMap);
  };

  const handleTimeChange = (date: Date, field: 'timeIn' | 'timeOut', value: string) => {
    const dateKey = date.toISOString().split('T')[0];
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
      
      const bulkData = Array.from(attendanceData.values())
        .filter((data) => data.isPresent && data.timeIn)
        .map((data) => ({
          employeeId: selectedEmployeeId,
          clockIn: new Date(`${data.date.toISOString().split('T')[0]}T${data.timeIn}:00`),
          clockOut: data.timeOut 
            ? new Date(`${data.date.toISOString().split('T')[0]}T${data.timeOut}:00`)
            : null,
          biometricStatus: "manual",
        }));
      
      if (bulkData.length === 0) {
        throw new Error("No attendance records to save");
      }
      
      const response = await apiRequest("POST", `/api/attendance/bulk`, { records: bulkData });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to save attendance records");
      }
      
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      toast({
        title: "Success",
        description: "Bulk attendance records saved successfully",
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-4">
            <Link href="/attendance">
              <Button variant="ghost" size="icon" data-testid="button-back">
                <ArrowLeft className="w-5 h-5" />
              </Button>
            </Link>
            <div>
              <h1 className="text-3xl font-semibold text-foreground" data-testid="heading-bulk-calendar">
                Bulk Attendance Calendar
              </h1>
              <p className="text-sm text-muted-foreground mt-1">
                Manage attendance for an entire month
              </p>
            </div>
          </div>
        </div>
        <div className="flex gap-3">
          <Button
            variant="outline"
            onClick={() => setShowSyncConfirm(true)}
            disabled={!selectedEmployeeId || autoSyncMutation.isPending}
            data-testid="button-auto-sync"
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${autoSyncMutation.isPending ? "animate-spin" : ""}`} />
            Auto Sync
          </Button>
          <Button
            onClick={() => setShowSaveConfirm(true)}
            disabled={!selectedEmployeeId || saveMutation.isPending || attendanceData.size === 0}
            data-testid="button-save"
          >
            <Save className="w-4 h-4 mr-2" />
            Save All Changes
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-semibold">Select Employee</CardTitle>
          <CardDescription>Choose an employee to manage their attendance</CardDescription>
        </CardHeader>
        <CardContent>
          <Select
            value={selectedEmployeeId?.toString() || ""}
            onValueChange={(value) => setSelectedEmployeeId(parseInt(value))}
            data-testid="select-employee"
          >
            <SelectTrigger>
              <SelectValue placeholder="Select employee..." />
            </SelectTrigger>
            <SelectContent>
              {employeesLoading ? (
                <SelectItem value="loading" disabled>Loading...</SelectItem>
              ) : (
                employees?.map((employee) => (
                  <SelectItem key={employee.id} value={employee.id.toString()}>
                    {employee.firstName} {employee.lastName} ({employee.employeeId})
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {selectedEmployeeId && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg font-semibold">{monthName}</CardTitle>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={handlePrevMonth}
                  data-testid="button-prev-month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={handleNextMonth}
                  data-testid="button-next-month"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {attendanceLoading ? (
              <div className="text-center py-8 text-muted-foreground">Loading attendance...</div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-7 gap-2 mb-4">
                  {weekDays.map((day) => (
                    <div
                      key={day}
                      className="text-center text-xs font-semibold text-muted-foreground py-2"
                    >
                      {day}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-2">
                  {calendarDays.map((day, index) => {
                    if (!day) {
                      return <div key={`empty-${index}`} className="aspect-square" />;
                    }

                    const dateKey = day.toISOString().split('T')[0];
                    const dayData = attendanceData.get(dateKey);
                    const isToday = day.toDateString() === today.toDateString();
                    const isPast = day < new Date(today.getFullYear(), today.getMonth(), today.getDate());

                    return (
                      <Card
                        key={dateKey}
                        className={`p-3 space-y-2 ${isToday ? "border-primary" : ""}`}
                        data-testid={`day-${dateKey}`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-sm font-semibold text-foreground">
                            {day.getDate()}
                          </span>
                          {dayData?.isPresent !== null && (
                            <Badge
                              variant={dayData?.isPresent ? "default" : "secondary"}
                              className="text-xs"
                            >
                              {dayData?.isPresent ? "P" : "A"}
                            </Badge>
                          )}
                        </div>

                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            variant={dayData?.isPresent === true ? "default" : "outline"}
                            className="flex-1 text-xs h-7"
                            onClick={() => handlePresent(day)}
                            data-testid={`button-present-${dateKey}`}
                          >
                            Present
                          </Button>
                          <Button
                            size="sm"
                            variant={dayData?.isPresent === false ? "destructive" : "outline"}
                            className="flex-1 text-xs h-7"
                            onClick={() => handleAbsent(day)}
                            data-testid={`button-absent-${dateKey}`}
                          >
                            Absent
                          </Button>
                        </div>

                        {dayData?.isPresent && (
                          <div className="space-y-1">
                            <Input
                              type="time"
                              value={dayData.timeIn}
                              onChange={(e) => handleTimeChange(day, 'timeIn', e.target.value)}
                              className="h-7 text-xs"
                              placeholder="Time In"
                              data-testid={`input-timein-${dateKey}`}
                            />
                            <Input
                              type="time"
                              value={dayData.timeOut}
                              onChange={(e) => handleTimeChange(day, 'timeOut', e.target.value)}
                              className="h-7 text-xs"
                              placeholder="Time Out"
                              data-testid={`input-timeout-${dateKey}`}
                            />
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
      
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
        description={`Are you sure you want to save ${Array.from(attendanceData.values()).filter(d => d.isPresent && d.timeIn).length} attendance records for ${employees?.find(e => e.id === selectedEmployeeId)?.firstName} ${employees?.find(e => e.id === selectedEmployeeId)?.lastName}? This will create or update multiple attendance records.`}
        confirmText="Save Records"
      />
    </div>
  );
}
