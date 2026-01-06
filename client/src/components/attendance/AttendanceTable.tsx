import { useMemo } from "react";
import { Link } from "wouter";
import { format } from "date-fns";
import { formatInCompanyTimezone } from "@/lib/timezone";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { useAuth } from "@/hooks/useAuth";
import { Pencil, Trash2, Clock as ClockIcon } from "lucide-react";
import type { AttendanceWithEmployee } from "@shared/schema";
import { StatusBadge } from "@/components/attendance/StatusBadge";
import { Skeleton } from "@/components/ui/skeleton";

// STEP 1: Safe time formatter to prevent runtime crashes
function safeFormatTime(
  value?: string | Date | null,
  timezone?: string,
  fallback: string = '—'
): string {
  if (!value) return fallback;

  try {
    const date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return fallback;

    if (timezone) {
      return formatInCompanyTimezone(date, "hh:mm a", timezone);
    } else {
      return format(date, "hh:mm a");
    }
  } catch {
    return fallback;
  }
}

// Safe date formatter (for date-only formatting)
function safeFormatDate(
  value?: string | Date | null,
  timezone?: string,
  fallback: string = '—'
): string {
  if (!value) return fallback;
  
  try {
    const date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return fallback;
    
    if (timezone) {
      return formatInCompanyTimezone(date, "MM/dd/yyyy", timezone);
    } else {
      return format(date, "MM/dd/yyyy");
    }
  } catch {
    return fallback;
  }
}

// STEP 1: Normalize attendance rows - remove empty/fake rows
function normalizeAttendanceRows(data: unknown): AttendanceWithEmployee[] {
  if (!Array.isArray(data)) return [];
  return data.filter((r): r is AttendanceWithEmployee =>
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

interface AttendanceTableProps {
  records: AttendanceWithEmployee[];
  isLoading?: boolean;
  variant: "dashboard" | "attendance";
  // Callbacks (only for attendance variant)
  onEdit?: (record: AttendanceWithEmployee) => void;
  onDelete?: (recordId: number) => void;
  // Device map for device names (deviceId -> deviceName)
  deviceMap?: Map<string | number, string>;
}

export function AttendanceTable({
  records,
  isLoading = false,
  variant,
  onEdit,
  onDelete,
  deviceMap = new Map(),
}: AttendanceTableProps) {
  const companyTimezone = useCompanyTimezone();
  const { user } = useAuth();
  const normalizedRole = user?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isAdmin = normalizedRole === "admin" || normalizedRole === "super_admin" || normalizedRole === "super admin";

  // STEP 1: Normalize records - remove empty/fake rows
  const normalizedRecords = useMemo(() => {
    return normalizeAttendanceRows(records);
  }, [records]);

  // Calculate duration helper (safe parsing)
  const calculateDuration = (clockIn: Date | string, clockOut: Date | string | null) => {
    if (!clockOut) return null;
    try {
      const start = clockIn instanceof Date ? clockIn : new Date(clockIn);
      const end = clockOut instanceof Date ? clockOut : new Date(clockOut);
      if (isNaN(start.getTime()) || isNaN(end.getTime())) return null;
      const diff = Math.abs(end.getTime() - start.getTime());
      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      return `${hours}h ${minutes}m`;
    } catch {
      return null;
    }
  };

  // Calculate hours for half day detection (safe parsing)
  const calculateHours = (clockIn: Date | string, clockOut: Date | string | null): number => {
    if (!clockOut) return 0;
    try {
      const start = clockIn instanceof Date ? clockIn : new Date(clockIn);
      const end = clockOut instanceof Date ? clockOut : new Date(clockOut);
      if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
      const diff = Math.abs(end.getTime() - start.getTime());
      return diff / (1000 * 60 * 60);
    } catch {
      return 0;
    }
  };

  // STEP 4: Sort by latest first (descending by workDate, then clockIn, then createdAt)
  // Safe date parsing to prevent crashes
  const sortedRecords = useMemo(() => {
    const sorted = [...normalizedRecords].sort((a, b) => {
      // Primary: workDate (safe parsing)
      let workDateA = 0;
      let workDateB = 0;
      try {
        if ((a as any).workDate) {
          const dateA = (a as any).workDate instanceof Date ? (a as any).workDate : new Date((a as any).workDate);
          if (!isNaN(dateA.getTime())) workDateA = dateA.getTime();
        }
      } catch {}
      try {
        if ((b as any).workDate) {
          const dateB = (b as any).workDate instanceof Date ? (b as any).workDate : new Date((b as any).workDate);
          if (!isNaN(dateB.getTime())) workDateB = dateB.getTime();
        }
      } catch {}
      
      if (workDateA !== workDateB) {
        return workDateB - workDateA; // Descending (latest first)
      }
      
      // Secondary: clockIn (safe parsing)
      let clockInA = 0;
      let clockInB = 0;
      try {
        const dateA = a.clockIn instanceof Date ? a.clockIn : new Date(a.clockIn);
        if (!isNaN(dateA.getTime())) clockInA = dateA.getTime();
      } catch {}
      try {
        const dateB = b.clockIn instanceof Date ? b.clockIn : new Date(b.clockIn);
        if (!isNaN(dateB.getTime())) clockInB = dateB.getTime();
      } catch {}
      
      if (clockInA !== clockInB) {
        return clockInB - clockInA; // Descending (latest first)
      }
      
      // Fallback: createdAt (safe parsing)
      let createdA = 0;
      let createdB = 0;
      try {
        if ((a as any).createdAt) {
          const dateA = (a as any).createdAt instanceof Date ? (a as any).createdAt : new Date((a as any).createdAt);
          if (!isNaN(dateA.getTime())) createdA = dateA.getTime();
        }
      } catch {}
      try {
        if ((b as any).createdAt) {
          const dateB = (b as any).createdAt instanceof Date ? (b as any).createdAt : new Date((b as any).createdAt);
          if (!isNaN(dateB.getTime())) createdB = dateB.getTime();
        }
      } catch {}
      
      return createdB - createdA; // Descending
    });
    return sorted;
  }, [normalizedRecords]);

  // STEP 2: Fixed table layout with percentage widths
  // Dashboard: Avatar (32px) + Employee (26%) + Date (14%) + Clock In (12%) + Work Hours (14%) + Clock Out (12%) + Status (12%)
  // Attendance: Avatar (32px) + Employee (26%) + Date (14%) + Clock In (12%) + Work Hours (14%) + Clock Out (12%) + Status (12%) + Actions (10%)
  const gridTemplateColumns = useMemo(() => {
    if (variant === "dashboard") {
      return "32px 26% 14% 12% 14% 12% 12%";
    } else {
      // Attendance: Avatar, Employee, Date, Clock In, Work Hours, Clock Out, Status, Actions (Edit + Delete + Device)
      return "32px 26% 14% 12% 14% 12% 12% 10%";
    }
  }, [variant]);

  const isAttendanceVariant = variant === "attendance";

  return (
    <div className="relative w-full h-full flex flex-col" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Table Header */}
      <div className="relative bg-[#080d1f] h-16 z-10 flex-shrink-0">
        <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)]" />
        <div 
          className="relative h-full grid gap-0 px-4 items-center"
          style={{ gridTemplateColumns }}
        >
          {/* Avatar column header - empty (32px fixed) */}
          <div />
          
          {/* Employee Name */}
          <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Employee
          </div>
          
          {/* Date */}
          <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Date
          </div>
          
          {/* Clock In */}
          <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Clock in
          </div>
          
          {/* Work Hours */}
          <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Work Hours
          </div>
          
          {/* Clock Out */}
          <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Clock out
          </div>
          
          {/* Status - for both dashboard and attendance */}
          <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Status
          </div>
          
          {/* Edit - only for attendance */}
          {isAttendanceVariant && (
            <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
              Edit
            </div>
          )}
          
          {/* Delete - only for attendance */}
          {isAttendanceVariant && (
            <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
              Delete
            </div>
          )}
          
          {/* Device - only for attendance */}
          {isAttendanceVariant && (
            <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 400 }}>
              Device
            </div>
          )}
        </div>
      </div>

      {/* Table Body */}
      <div className="relative flex-1 min-h-0 flex flex-col z-10">
        <div className="flex-1 overflow-y-auto min-h-0 pb-4" style={{ scrollbarWidth: 'thin' }}>
          {isLoading ? (
            <div className="space-y-0">
              {[...Array(8)].map((_, i) => (
                <div 
                  key={i} 
                  className={`h-[44px] grid gap-0 px-4 items-center ${
                    i % 2 === 0 ? "bg-[rgba(38,52,83,0.7)]" : "bg-[rgba(20,27,43,0.7)]"
                  }`}
                  style={{ gridTemplateColumns }}
                >
                  <Skeleton className="h-8 w-8 rounded-full" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-4 w-20" />
                  {isAttendanceVariant && <Skeleton className="h-4 w-8" />}
                  {isAttendanceVariant && <Skeleton className="h-4 w-8" />}
                  {isAttendanceVariant && <Skeleton className="h-4 w-16" />}
                </div>
              ))}
            </div>
          ) : sortedRecords.length > 0 ? (
            sortedRecords.map((record, index) => {
              const isEven = index % 2 === 0;
              const attendanceStatus = (record as any).attendanceStatus || "present";
              const normalizedStatus = attendanceStatus?.toLowerCase() || "present";
              
              // STEP 3: Determine if record is Active (no clockOut)
              const isActive = !record.clockOut || record.clockOut === null;
              const isAbsentOrLeave = normalizedStatus === "absent" || normalizedStatus === "paid_leave";
              
              // Only calculate duration if clockOut exists and not absent/leave
              const duration = !isActive && !isAbsentOrLeave && record.clockOut
                ? calculateDuration(record.clockIn, record.clockOut)
                : null;
              
              // Calculate hours worked for half day detection
              const hoursWorked = !isActive && !isAbsentOrLeave && record.clockOut
                ? calculateHours(record.clockIn, record.clockOut)
                : 0;
              const isHalfDay = hoursWorked >= 4.4 && hoursWorked <= 4.6;
              const isClockedOut = record.clockOut !== null && record.clockOut !== undefined;

              // Action button visibility (only for attendance variant)
              // STEP 6: Edit button visible only for admin/super-admin
              const isOverride = (record as any).isOverride === true;
              const isBiometric = record.source === 'biometric';
              const isManual = record.source === 'manual' || !isBiometric;
              // Allow edit for: (override OR manual) AND (admin OR super-admin) AND not biometric
              const canEdit = isAttendanceVariant && (isOverride || isManual) && isAdmin && !isBiometric && onEdit;
              const canDelete = isAttendanceVariant && (isOverride || isManual) && isAdmin && !isBiometric && onDelete;

              return (
                <div
                  key={(record as any)._id || record.id}
                  className={`h-[44px] grid gap-0 px-4 items-center ${
                    isEven ? "bg-[rgba(38,52,83,0.7)]" : "bg-[rgba(20,27,43,0.7)]"
                  }`}
                  style={{ gridTemplateColumns }}
                  data-testid={`row-attendance-${record.id}`}
                  data-record-id={record.id}
                >
                  {/* Avatar Column - fixed 32px, center aligned */}
                  <div className="flex items-center justify-center">
                    <div className="relative w-[32px] h-[32px] rounded-full overflow-hidden flex-shrink-0">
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
                  </div>

                  {/* Employee Name Column - left aligned, with ellipsis */}
                  <div className="flex items-center justify-start min-w-0">
                    <Link href={`/employees?view=${record.employeeId}`}>
                      <p 
                        className="text-[12px] leading-[24px] text-[#f9faff] cursor-pointer hover:opacity-80 transition-opacity truncate"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                        title={`${record.employee?.firstName || ''} ${record.employee?.lastName || ''}`.trim()}
                      >
                        {record.employee?.firstName} {record.employee?.lastName}
                      </p>
                    </Link>
                  </div>

                  {/* Date Column - left aligned */}
                  <div className="flex items-center justify-start">
                    <p 
                      className="text-[12px] leading-[24px] text-[#f9faff] whitespace-nowrap"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {(() => {
                        const workDate = (record as any).workDate;
                        if (workDate) {
                          return safeFormatDate(workDate, companyTimezone);
                        }
                        return safeFormatDate(record.clockIn, companyTimezone);
                      })()}
                    </p>
                  </div>

                  {/* Clock in Column - left aligned */}
                  <div className="flex items-center justify-start">
                    <p 
                      className="text-[12px] leading-[24px] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {(() => {
                        // STEP 3: Absent/Paid Leave show '—'
                        if (isAbsentOrLeave) {
                          return "—";
                        }
                        return safeFormatTime(record.clockIn, companyTimezone);
                      })()}
                    </p>
                  </div>

                  {/* Work Hours Column - left aligned */}
                  <div className="flex items-center justify-start">
                    {(() => {
                      // STEP 3: Active or Absent/Leave show '—'
                      if (isActive || isAbsentOrLeave) {
                        return (
                          <p 
                            className="text-[12px] leading-[24px] text-[#c3c8d9]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            —
                          </p>
                        );
                      }
                      
                      const isOverride = (record as any).isOverride === true;
                      const overriddenWorkHours = (record as any).overriddenWorkHours;
                      
                      if (isOverride && overriddenWorkHours) {
                        return (
                          <p 
                            className="text-[12px] leading-[24px] text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {overriddenWorkHours}
                          </p>
                        );
                      } else if (duration) {
                        return (
                          <p 
                            className="text-[12px] leading-[24px] text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {duration}
                          </p>
                        );
                      } else {
                        return (
                          <p 
                            className="text-[12px] leading-[24px] text-[#c3c8d9]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            —
                          </p>
                        );
                      }
                    })()}
                  </div>

                  {/* Clock out Column - left aligned */}
                  <div className="flex items-center justify-start">
                    <p 
                      className="text-[12px] leading-[24px] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {(() => {
                        // STEP 3: Active or Absent/Leave show '—'
                        if (isActive || isAbsentOrLeave) {
                          return "—";
                        }
                        return safeFormatTime(record.clockOut, companyTimezone);
                      })()}
                    </p>
                  </div>

                  {/* Status Column - for both dashboard and attendance, no wrapping */}
                  <div className="flex items-center justify-start gap-2">
                    {(() => {
                      // Half Day - special case
                      if (isClockedOut && isHalfDay) {
                        return (
                          <div className="relative h-[28px] inline-flex items-center justify-center whitespace-nowrap">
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
                      }
                      return <StatusBadge record={record} />;
                    })()}
                  </div>

                  {/* Edit Column - only for attendance, fixed 48px */}
                  {isAttendanceVariant && (
                    <div className="flex items-center justify-center">
                      {canEdit ? (
                        <button
                          onClick={() => onEdit?.(record)}
                          className="relative h-8 w-8 flex items-center justify-center rounded-full overflow-hidden hover:opacity-80 transition-opacity bg-transparent"
                          data-testid={`button-edit-${record.id}`}
                          title={isOverride ? "Edit Override" : "Edit"}
                        >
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
                          <div className="absolute inset-[1px] bg-[rgba(16,23,43,0.8)] z-0 rounded-full" />
                          <Pencil className="h-4 w-4 text-[#c3c8d9] relative z-10" />
                        </button>
                      ) : (
                        <div />
                      )}
                    </div>
                  )}

                  {/* Delete Column - only for attendance, fixed 48px */}
                  {isAttendanceVariant && (
                    <div className="flex items-center justify-center">
                      {canDelete ? (
                        <button
                          onClick={() => onDelete?.(record.id)}
                          className="relative h-8 w-8 flex items-center justify-center rounded-full overflow-hidden hover:opacity-80 transition-opacity bg-transparent"
                          data-testid={`button-delete-${record.id}`}
                          title={isOverride ? "Revoke Override" : "Delete"}
                        >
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
                          <div className="absolute inset-[1px] bg-[rgba(16,23,43,0.8)] z-0 rounded-full" />
                          <Trash2 className="h-4 w-4 text-[#ef4444] relative z-10" />
                        </button>
                      ) : (
                        <div />
                      )}
                    </div>
                  )}

                  {/* Device Column - only for attendance, 1fr */}
                  {isAttendanceVariant && (
                    <div className="flex items-center justify-start overflow-hidden">
                      <p 
                        className="text-[12px] leading-[24px] text-[#f9faff] truncate"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                        title={(() => {
                          if (record.source === 'biometric') {
                            const deviceId = record.deviceId?.toString();
                            const deviceName = deviceId ? deviceMap.get(deviceId) : null;
                            const deviceModel = (record as any).deviceModel;
                            return deviceName || deviceModel || deviceId || "Manual";
                          }
                          return "Manual";
                        })()}
                      >
                        {(() => {
                          if (record.source === 'biometric') {
                            const deviceId = record.deviceId?.toString();
                            const deviceName = deviceId ? deviceMap.get(deviceId) : null;
                            const deviceModel = (record as any).deviceModel;
                            return deviceName || deviceModel || deviceId || "Manual";
                          }
                          return "Manual";
                        })()}
                      </p>
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="text-center py-12">
              <div className="w-16 h-16 rounded-full bg-[rgba(38,52,83,0.5)] mx-auto mb-4 flex items-center justify-center">
                <ClockIcon className="h-8 w-8 text-[#c3c8d9]" />
              </div>
              <p className="text-[14px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                No attendance records found
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
