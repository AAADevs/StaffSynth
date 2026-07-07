import { useMemo } from "react";
import { Link } from "wouter";
import { format } from "date-fns";
import { formatInCompanyTimezone } from "@/lib/timezone";
import { formatNaiveDateTimeTime } from "@/lib/shift-times";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { usePermissions } from "@/hooks/usePermissions";
import { Pencil, Trash2, Clock as ClockIcon, Fingerprint, PenLine, Flag } from "lucide-react";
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
    if (typeof value === "string") {
      const naiveTime = formatNaiveDateTimeTime(value);
      if (naiveTime) return naiveTime;
    }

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


function resolveWorkDate(record: AttendanceWithEmployee): string | null {
  const rec = record as unknown as {
    workDate?: string | null;
    clockIn?: string | Date | null;
    checkIn?: string | null;
  };
  if (rec.workDate) return String(rec.workDate).slice(0, 10);

  const clockInRaw = rec.clockIn ?? rec.checkIn;
  if (!clockInRaw) return null;

  if (typeof clockInRaw === "string") {
    const datePart = clockInRaw.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return datePart;
    const spaceMatch = clockInRaw.match(/^(\d{4}-\d{2}-\d{2})\s/);
    if (spaceMatch) return spaceMatch[1];
  }

  try {
    const parsed = clockInRaw instanceof Date ? clockInRaw : new Date(clockInRaw);
    if (!isNaN(parsed.getTime())) {
      return format(parsed, "yyyy-MM-dd");
    }
  } catch {
    // ignore
  }

  return null;
}

function isManualAttendanceRecord(record: any): boolean {
  const source = String(record?.source ?? "").toLowerCase();
  return (
    record?.isManual === true ||
    record?.isManualEdit === true ||
    source === "manual"
  );
}

function getDeviceTooltip(
  record: any,
  deviceMap: Map<string | number, string>,
): string {
  if (isManualAttendanceRecord(record)) {
    return "Manual attendance";
  }

  const deviceId = record?.deviceId?.toString();
  const deviceName =
    (deviceId ? deviceMap.get(deviceId) : null) ||
    record?.device ||
    record?.deviceName ||
    record?.deviceModel ||
    deviceId;

  return deviceName ? String(deviceName) : "Biometric device";
}

function getAttendanceFlag(record: any): {
  severity: "red" | "yellow";
  label: string;
} | null {
  if (record?.attendanceFlag) {
    return {
      severity: record.attendanceFlag.severity === "red" ? "red" : "yellow",
      label: record.attendanceFlag.label || "Attendance timing warning",
    };
  }

  const flags = record?.flags && typeof record.flags === "object" ? record.flags : {};
  if (flags.OFF_SHIFT_PUNCH || record?.biometricStatus === "off_shift") {
    return { severity: "red", label: "Biometric punch outside assigned shift" };
  }
  if (flags.SESSION_CONFLICT) {
    return { severity: "red", label: "Punch sequence conflict" };
  }
  if (flags.LATE_WAIVED) {
    if (flags.EARLY_EXIT || flags.OT) {
      return {
        severity: "yellow",
        code: flags.EARLY_EXIT ? "EARLY_EXIT" : "OT",
        label: flags.EARLY_EXIT ? "Early exit punch" : "Overtime punch",
      };
    }
    return null;
  }
  if (flags.LATE || flags.EARLY_EXIT || flags.OT) {
    return {
      severity: "yellow",
      label: flags.LATE
        ? "Late punch"
        : flags.EARLY_EXIT
          ? "Early exit punch"
          : "Overtime punch",
    };
  }

  return null;
}

// Format workDate (YYYY-MM-DD) without timezone shifting
function formatWorkDateDisplay(
  value?: string | Date | null,
  fallback: string = '-'
): string {
  if (!value) return fallback;

  try {
    if (typeof value === "string") {
      const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) {
        const [, year, month, day] = match;
        return `${month}/${day}/${year}`;
      }
    }

    const date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return fallback;
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    return `${month}/${day}/${year}`;
  } catch {
    return fallback;
  }
}

interface AttendanceTableProps {
  records: AttendanceWithEmployee[];
  isLoading?: boolean;
  isFetching?: boolean;
  variant: "dashboard" | "attendance";
  // Callbacks (only for attendance variant)
  onEdit?: (record: AttendanceWithEmployee) => void;
  onDelete?: (recordId: number) => void;
  // Device map for device names (deviceId -> deviceName)
  deviceMap?: Map<string | number, string>;
}

function SkeletonTableRow({
  gridTemplateColumns,
  isAttendanceVariant,
  rowIndex,
  compact = false,
  className = "",
}: {
  gridTemplateColumns: string;
  isAttendanceVariant: boolean;
  rowIndex: number;
  compact?: boolean;
  className?: string;
}) {
  const textHeight = compact ? "h-3" : "h-4";
  const avatarSize = compact ? "h-7 w-7" : "h-8 w-8";
  const actionSize = compact ? "h-7 w-7" : "h-8 w-8";
  const rowBg =
    rowIndex % 2 === 0 ? "bg-[rgba(38,52,83,0.7)]" : "bg-[rgba(20,27,43,0.7)]";

  return (
    <div
      className={`h-[44px] grid gap-x-2 px-3 sm:px-4 items-center w-full ${rowBg} ${className}`}
      style={{ gridTemplateColumns }}
    >
      <div className="flex items-center justify-center">
        <Skeleton className={`${avatarSize} rounded-full shrink-0`} />
      </div>
      <div className="min-w-0 flex items-center">
        <Skeleton className={`${textHeight} w-full max-w-[128px]`} />
      </div>
      <div className="min-w-0 flex items-center">
        <Skeleton className={`${textHeight} w-full max-w-[68px]`} />
      </div>
      <div className="min-w-0 flex items-center">
        <Skeleton className={`${textHeight} w-full max-w-[56px]`} />
      </div>
      <div className="min-w-0 flex items-center">
        <Skeleton className={`${textHeight} w-full max-w-[68px]`} />
      </div>
      <div className="min-w-0 flex items-center">
        <Skeleton className={`${textHeight} w-full max-w-[76px]`} />
      </div>
      <div className="min-w-0 flex items-center">
        <Skeleton className={`${compact ? "h-6" : "h-7"} w-full max-w-[92px] rounded-full`} />
      </div>
      {isAttendanceVariant && (
        <>
          <div className="flex items-center justify-center w-10 shrink-0">
            <Skeleton className={`${actionSize} rounded-full shrink-0`} />
          </div>
          <div className="flex items-center justify-center w-10 shrink-0">
            <Skeleton className={`${actionSize} rounded-full shrink-0`} />
          </div>
          <div className="min-w-0 flex items-center">
            <Skeleton className={`${textHeight} w-full max-w-[60px]`} />
          </div>
          <div className="flex items-center justify-center w-10 shrink-0">
            <Skeleton className={`${actionSize} rounded-full shrink-0`} />
          </div>
        </>
      )}
    </div>
  );
}

export function AttendanceTable({
  records,
  isLoading = false,
  isFetching = false,
  variant,
  onEdit,
  onDelete,
  deviceMap = new Map(),
}: AttendanceTableProps) {
  const companyTimezone = useCompanyTimezone();
  const { hasPermission } = usePermissions();
  const canEditAttendance = hasPermission("attendance", "edit");
  const canDeleteAttendance = hasPermission("attendance", "delete");

  // Calculate duration helper (safe parsing, returns null if > 24h — suspect timestamps)
  const calculateDuration = (clockIn: Date | string, clockOut: Date | string | null) => {
    if (!clockOut) return null;
    try {
      const start = clockIn instanceof Date ? clockIn : new Date(clockIn);
      const end = clockOut instanceof Date ? clockOut : new Date(clockOut);
      if (isNaN(start.getTime()) || isNaN(end.getTime())) return null;
      const diff = Math.abs(end.getTime() - start.getTime());
      // Clamp at 24 h — anything beyond is a corrupted/stuck timestamp pair
      const cappedDiff = Math.min(diff, 24 * 60 * 60 * 1000);
      const hours = Math.floor(cappedDiff / (1000 * 60 * 60));
      const minutes = Math.floor((cappedDiff % (1000 * 60 * 60)) / (1000 * 60));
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
      const capped = Math.min(diff, 24 * 60 * 60 * 1000);
      return capped / (1000 * 60 * 60);
    } catch {
      return 0;
    }
  };

  // STEP 4: Sort by workDate desc, clockIn asc, createdAt asc
  // Safe date parsing to prevent crashes
  const sortedRecords = useMemo(() => {
    const sorted = [...records].sort((a, b) => {
      // Primary: workDate (safe parsing)
      let workDateA = 0;
      let workDateB = 0;
      try {
        if ((a as any).workDate) {
          const raw = (a as any).workDate;
          if (typeof raw === "string") {
            const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
            if (match) {
              const [, year, month, day] = match;
              workDateA = Date.UTC(Number(year), Number(month) - 1, Number(day));
            } else {
              const dateA = new Date(raw);
              if (!isNaN(dateA.getTime())) {
                workDateA = Date.UTC(dateA.getUTCFullYear(), dateA.getUTCMonth(), dateA.getUTCDate());
              }
            }
          } else {
            const dateA = raw instanceof Date ? raw : new Date(raw);
            if (!isNaN(dateA.getTime())) {
              workDateA = Date.UTC(dateA.getUTCFullYear(), dateA.getUTCMonth(), dateA.getUTCDate());
            }
          }
        }
      } catch {}
      try {
        if ((b as any).workDate) {
          const raw = (b as any).workDate;
          if (typeof raw === "string") {
            const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
            if (match) {
              const [, year, month, day] = match;
              workDateB = Date.UTC(Number(year), Number(month) - 1, Number(day));
            } else {
              const dateB = new Date(raw);
              if (!isNaN(dateB.getTime())) {
                workDateB = Date.UTC(dateB.getUTCFullYear(), dateB.getUTCMonth(), dateB.getUTCDate());
              }
            }
          } else {
            const dateB = raw instanceof Date ? raw : new Date(raw);
            if (!isNaN(dateB.getTime())) {
              workDateB = Date.UTC(dateB.getUTCFullYear(), dateB.getUTCMonth(), dateB.getUTCDate());
            }
          }
        }
      } catch {}
      
      if (workDateA !== workDateB) {
        return workDateB - workDateA; // Descending (latest first)
      }
      
      // Secondary: clockIn (safe parsing, ascending)
      let clockInA: number | null = null;
      let clockInB: number | null = null;
      try {
        if (a.clockIn) {
          const dateA = a.clockIn instanceof Date ? a.clockIn : new Date(a.clockIn);
          if (!isNaN(dateA.getTime())) clockInA = dateA.getTime();
        }
      } catch {}
      try {
        if (b.clockIn) {
          const dateB = b.clockIn instanceof Date ? b.clockIn : new Date(b.clockIn);
          if (!isNaN(dateB.getTime())) clockInB = dateB.getTime();
        }
      } catch {}
      
      if (clockInA !== null && clockInB !== null && clockInA !== clockInB) {
        return clockInA - clockInB; // Ascending
      }
      if (clockInA !== null && clockInB === null) {
        return -1;
      }
      if (clockInA === null && clockInB !== null) {
        return 1;
      }
      
      // Fallback: createdAt (safe parsing, ascending)
      let createdA: number | null = null;
      let createdB: number | null = null;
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
      
      if (createdA !== null && createdB !== null && createdA !== createdB) {
        return createdA - createdB; // Ascending
      }
      if (createdA !== null && createdB === null) {
        return -1;
      }
      if (createdA === null && createdB !== null) {
        return 1;
      }
      return 0;
    });
    return sorted;
  }, [records]);

  // STEP 2: Fixed table layout with percentage widths
  // Dashboard: Avatar (32px) + Employee (26%) + Date (14%) + Clock In (12%) + Work Hours (14%) + Clock Out (12%) + Status (12%)
  // Attendance: Avatar + Employee + Clock In + Work Hours + Clock Out + Date + Status + Edit + Delete + Device + Flag
  const gridTemplateColumns = useMemo(() => {
    if (variant === "dashboard") {
      return "32px minmax(100px, 1.15fr) minmax(68px, 0.7fr) minmax(60px, 0.6fr) minmax(68px, 0.7fr) minmax(76px, 0.65fr) minmax(88px, 0.75fr)";
    } else {
      // Attendance: fixed widths for action columns; minmax so Status badge doesn't overlap Edit
      return "32px minmax(110px, 1.45fr) minmax(72px, 0.75fr) minmax(64px, 0.65fr) minmax(72px, 0.75fr) minmax(84px, 0.7fr) minmax(104px, 0.85fr) 40px 40px minmax(72px, 0.7fr) 40px";
    }
  }, [variant]);

  const isAttendanceVariant = variant === "attendance";

  return (
    <div className="relative w-full h-full flex flex-col min-h-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <div className="attendance-table-scroll flex-1 min-h-0">
        <div className="attendance-table-inner">
          {/* Table Header — sticky within unified scroll so header/body share one horizontal track */}
          <div className="attendance-table-header-sticky relative bg-[#080d1f] h-16">
            <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)]" />
            <div
              className="relative h-full grid gap-x-2 px-3 sm:px-4 items-center"
              style={{ gridTemplateColumns }}
            >
          {/* Avatar column header - empty (32px fixed) */}
          <div />
          
          {/* Employee Name */}
          <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Employee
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

          {/* Date */}
          <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Date
          </div>
          
          {/* Status - for both dashboard and attendance */}
          <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Status
          </div>
          
          {/* Edit - only for attendance */}
          {isAttendanceVariant && (
            <div className="text-[#c3c8d9] text-[14px] leading-[24px] w-10 shrink-0 text-center" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
              Edit
            </div>
          )}
          
          {/* Delete - only for attendance */}
          {isAttendanceVariant && (
            <div className="text-[#c3c8d9] text-[14px] leading-[24px] w-10 shrink-0 text-center" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
              Delete
            </div>
          )}
          
          {/* Device - only for attendance */}
          {isAttendanceVariant && (
            <div className="text-[#c3c8d9] text-[14px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 400 }}>
              Device
            </div>
          )}

          {/* Flag - only for attendance */}
          {isAttendanceVariant && (
            <div className="text-[#c3c8d9] text-[14px] leading-[24px] w-10 shrink-0 text-center" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 400 }}>
              Flag
            </div>
          )}
        </div>
      </div>

          {/* Table Body */}
          <div className="relative z-10 pb-4">
          {isLoading && sortedRecords.length === 0 ? (
            <div className="space-y-0">
              {[...Array(10)].map((_, i) => (
                <SkeletonTableRow
                  key={i}
                  gridTemplateColumns={gridTemplateColumns}
                  isAttendanceVariant={isAttendanceVariant}
                  rowIndex={i}
                />
              ))}
            </div>
          ) : sortedRecords.length > 0 ? (
            sortedRecords.map((record, index) => {
              const isEven = index % 2 === 0;
              const rawStatus = (record as any).status ?? (record as any).attendanceStatus ?? "Present";
              const normalizedStatus = String(rawStatus).toLowerCase().replace(/\s+/g, "_") || "present";
              const employeeName = ((record as any).employeeName as string | undefined)
                ?? `${record.employee?.firstName || ""} ${record.employee?.lastName || ""}`.trim()
                ?? "";
              const safeEmployeeName = employeeName.trim().length > 0 ? employeeName.trim() : `Employee ${record.employeeId}`;
              const initials = safeEmployeeName
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => part[0]?.toUpperCase() || "")
                .join("");
              
              // Active = no real clock-out yet (including bogus in/out at same time)
              const clockInValue = record.clockIn ?? (record as any).checkIn;
              const clockOutValue = record.clockOut ?? (record as any).checkOut;
              const hasPunchTimes = Boolean(clockInValue || clockOutValue);
              const isActive =
                !clockOutValue ||
                clockOutValue === null ||
                (clockInValue &&
                  clockOutValue &&
                  String(clockInValue) === String(clockOutValue));
              const isAbsentOrLeave = normalizedStatus === "absent" || normalizedStatus === "paid_leave";
              
              // Off-shift absent rows can still show biometric punch duration.
              const duration = !isActive && (!isAbsentOrLeave || hasPunchTimes) && clockInValue && clockOutValue
                ? calculateDuration(clockInValue, clockOutValue)
                : null;
              
              // Calculate hours worked for half day detection
              const hoursWorked = !isActive && (!isAbsentOrLeave || hasPunchTimes) && clockInValue && clockOutValue
                ? calculateHours(clockInValue, clockOutValue)
                : 0;
              const isHalfDay = normalizedStatus === "half_day" || (hoursWorked >= 4.5 && hoursWorked < 6);
              const isUrgency = normalizedStatus === "urgency";
              const isClockedOut = record.clockOut !== null && record.clockOut !== undefined;
              const workDateForDisplay = resolveWorkDate(record);
              const attendanceFlag = getAttendanceFlag(record);

              // Action button visibility (only for attendance variant)
              // STEP 6: Edit button visible only for admin/super-admin
              const isOverride = (record as any).isOverride === true;
              // Allow edit/delete for admins (override modal handles biometric cases)
              const canEdit = isAttendanceVariant && canEditAttendance && !!onEdit;
              const canDelete = isAttendanceVariant && canDeleteAttendance && !!onDelete;
              const workDateKey = String((record as any).workDate ?? "");
              const rowKey =
                (record as any)._id
                ?? `${String(record.id ?? "")}-${workDateKey}`;

              if (
                normalizedStatus === "holiday" ||
                (record as any).recordType === "holiday"
              ) {
                return (
                  <div
                    key={rowKey}
                    className="h-[44px] grid gap-x-2 px-3 sm:px-4 items-center bg-[rgba(20,27,43,0.7)] border-y border-[rgba(139,92,246,0.12)]"
                    style={{ gridTemplateColumns }}
                    data-testid={`row-holiday-${record.id}`}
                    data-record-id={record.id}
                  >
                    <div />
                    <div />
                    <div
                      className="flex items-center justify-center min-w-0"
                      style={{ gridColumn: "3 / 6" }}
                    >
                      <span className="text-[12px] font-bold tracking-[0.08em] text-[#d084ff] uppercase truncate">
                        {(record as any).holidayName || "HOLIDAY"}
                      </span>
                    </div>
                    <div className="flex items-center justify-start">
                      <p
                        className="text-[12px] leading-[24px] text-[#f9faff]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        {formatWorkDateDisplay(workDateForDisplay)}
                      </p>
                    </div>
                    <div className="flex items-center justify-start min-w-0 overflow-hidden">
                      <div className="relative h-[28px] inline-flex items-center justify-center max-w-full">
                        <div className="relative flex items-center justify-center px-[11px] py-[5px] rounded-full h-full max-w-full overflow-hidden bg-[rgba(107,114,128,0.55)] border border-[rgba(255,255,255,0.2)]">
                          <p
                            className="text-[11px] leading-none truncate text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                          >
                            Holiday
                          </p>
                        </div>
                      </div>
                    </div>
                    {isAttendanceVariant && (
                      <>
                        <div className="w-10" />
                        <div className="w-10" />
                        <div />
                        <div className="w-10" />
                      </>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={rowKey}
                  className={`h-[44px] grid gap-x-2 px-3 sm:px-4 items-center ${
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
                            {initials}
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
                        title={safeEmployeeName}
                      >
                        {safeEmployeeName}
                      </p>
                    </Link>
                  </div>

                  {/* Clock in Column - left aligned */}
                  <div className="flex items-center justify-start">
                    <p 
                      className="text-[12px] leading-[24px] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {isAbsentOrLeave && !clockInValue ? "—" : safeFormatTime(clockInValue, companyTimezone)}
                    </p>
                  </div>

                  {/* Work Hours Column - left aligned */}
                  <div className="flex items-center justify-start">
                    {(() => {
                      // STEP 3: Active or Absent/Leave show '—'
                      if (isActive || (isAbsentOrLeave && !duration)) {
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
                        // Fallback: use server-computed workHours if available
                        const serverWorkHours = (record as any).workHours;
                        if (typeof serverWorkHours === 'number' && serverWorkHours > 0) {
                          const h = Math.floor(serverWorkHours);
                          const m = Math.round((serverWorkHours - h) * 60);
                          return (
                            <p
                              className="text-[12px] leading-[24px] text-[#f9faff]"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                            >
                              {`${h}h ${m}m`}
                            </p>
                          );
                        }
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
                      {isActive || (isAbsentOrLeave && !clockOutValue)
                        ? "—"
                        : safeFormatTime(clockOutValue, companyTimezone)}
                    </p>
                  </div>

                  {/* Date Column */}
                  <div className="flex items-center justify-start">
                    <p
                      className="text-[12px] leading-[24px] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {formatWorkDateDisplay(workDateForDisplay)}
                    </p>
                  </div>

                  {/* Status Column - for both dashboard and attendance, no wrapping */}
                  <div className="flex items-center justify-start min-w-0 overflow-hidden">
                    <StatusBadge record={record} className="max-w-full shrink" />
                  </div>

                  {/* Edit Column - only for attendance */}
                  {isAttendanceVariant && (
                    <div className="flex items-center justify-center w-10 shrink-0">
                      <button
                        onClick={() => canEdit && onEdit?.(record)}
                        disabled={!canEdit}
                        className={`relative h-8 w-8 flex items-center justify-center rounded-full overflow-hidden bg-transparent transition-opacity ${
                          canEdit ? "hover:opacity-80 cursor-pointer" : "opacity-40 cursor-not-allowed"
                        }`}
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
                    </div>
                  )}

                  {/* Delete Column - only for attendance */}
                  {isAttendanceVariant && (
                    <div className="flex items-center justify-center w-10 shrink-0">
                      <button
                        onClick={() => canDelete && onDelete?.(record.id)}
                        disabled={!canDelete}
                        className={`relative h-8 w-8 flex items-center justify-center rounded-full overflow-hidden bg-transparent transition-opacity ${
                          canDelete ? "hover:opacity-80 cursor-pointer" : "opacity-40 cursor-not-allowed"
                        }`}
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
                    </div>
                  )}

                  {/* Device Column - only for attendance */}
                  {isAttendanceVariant && (
                    <div
                      className="flex items-center justify-center"
                      title={getDeviceTooltip(record, deviceMap)}
                    >
                      {isManualAttendanceRecord(record) ? (
                        <PenLine className="h-4 w-4 text-[#93c5fd]" aria-label="Manual attendance" />
                      ) : (
                        <Fingerprint className="h-4 w-4 text-[#10b981]" aria-label="Biometric punch" />
                      )}
                    </div>
                  )}

                  {/* Flag Column - only for attendance */}
                  {isAttendanceVariant && (
                    <div
                      className="flex items-center justify-center w-10 shrink-0"
                      title={attendanceFlag?.label ?? "No timing flag"}
                    >
                      {attendanceFlag ? (
                        <Flag
                          className={`h-4 w-4 ${
                            attendanceFlag.severity === "red"
                              ? "text-[#ef4444]"
                              : "text-[#facc15]"
                          }`}
                          aria-label={attendanceFlag.label}
                          fill="currentColor"
                        />
                      ) : (
                        <span className="text-[12px] leading-[24px] text-[#64748b]">—</span>
                      )}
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
          {/* show lightweight skeleton rows on top while fetching next page but keep existing rows */}
          {isFetching && sortedRecords.length > 0 && (
            <div className="space-y-0 opacity-60">
              {[...Array(2)].map((_, i) => (
                <SkeletonTableRow
                  key={`fetch-skel-${i}`}
                  gridTemplateColumns={gridTemplateColumns}
                  isAttendanceVariant={isAttendanceVariant}
                  rowIndex={i}
                  compact
                  className={i % 2 === 0 ? "!bg-[rgba(38,52,83,0.35)]" : "!bg-[rgba(20,27,43,0.35)]"}
                />
              ))}
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}

