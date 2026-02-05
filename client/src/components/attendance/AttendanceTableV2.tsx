/**
 * PHASE 8: ATTENDANCE TABLE COMPONENT - Fixed & Responsive
 * 
 * Improvements:
 * 1. Single header row (no wrapping)
 * 2. Fixed column widths with proper proportions
 * 3. Responsive grid layout
 * 4. Clean visual hierarchy
 * 5. No text overflow or wrapping
 * 6. Proper alignment and spacing
 * 
 * Layout:
 * Avatar | Employee Name | Clock In | Work Hours | Clock Out | Status | Actions | Device
 * 
 * @author Backend Architect
 * @version 1.0.0
 */

import { useMemo } from "react";
import { format } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { useAuth } from "@/hooks/useAuth";
import { Pencil, Trash2 } from "lucide-react";
import type { AttendanceWithEmployee } from "@shared/schema";
import { StatusBadge } from "@/components/attendance/StatusBadge";
import { Skeleton } from "@/components/ui/skeleton";

// ============================================================================
// TYPES
// ============================================================================

interface AttendanceTableProps {
  records: AttendanceWithEmployee[];
  isLoading?: boolean;
  variant: "dashboard" | "attendance";
  onEdit?: (record: AttendanceWithEmployee) => void;
  onDelete?: (recordId: number) => void;
  deviceMap?: Map<string | number, string>;
}

// ============================================================================
// CONSTANTS
// ============================================================================

const COLUMN_CONFIG = {
  // Grid: avatar | name | clockIn | hours | clockOut | status | actions | device
  // Proportions:
  DASHBOARD: "40px 1fr 120px 110px 120px 100px",
  ATTENDANCE: "40px 1fr 120px 110px 120px 100px 70px 140px",
} as const;

const HEADER_LABELS = {
  avatar: "",
  employee: "Employee",
  clockIn: "Clock In",
  workHours: "Work Hours",
  clockOut: "Clock Out",
  status: "Status",
  actions: "Actions",
  device: "Device",
} as const;

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Safely format time to HH:MM in company timezone
 */
function formatTime(
  date: Date | string | null | undefined,
  timezone?: string
): string {
  if (!date) return "—";

  try {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return "—";

    if (!timezone) {
      return format(d, "HH:mm");
    }

    return formatInTimeZone(d, timezone, "HH:mm");
  } catch {
    return "—";
  }
}

/**
 * Calculate work duration in hours and minutes
 */
function calculateDuration(
  clockIn: Date | string | null | undefined,
  clockOut: Date | string | null | undefined
): string {
  if (!clockIn || !clockOut) return "—";

  try {
    const start = clockIn instanceof Date ? clockIn : new Date(clockIn);
    const end = clockOut instanceof Date ? clockOut : new Date(clockOut);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) return "—";

    const diffMs = Math.max(0, end.getTime() - start.getTime());
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

    return `${hours}h ${minutes}m`;
  } catch {
    return "—";
  }
}

/**
 * Determine attendance status
 */
function getAttendanceStatus(
  record: AttendanceWithEmployee
): string {
  const status = (record as any).attendanceStatus ||
    (record as any).status ||
    "present";

  return String(status).toLowerCase();
}

/**
 * Get device name from ID
 */
function getDeviceName(
  deviceId: string | null | undefined,
  deviceMap: Map<string | number, string>
): string {
  if (!deviceId) return "—";
  return deviceMap.get(deviceId) || deviceId;
}

// ============================================================================
// HEADER COMPONENT
// ============================================================================

interface TableHeaderProps {
  variant: "dashboard" | "attendance";
  gridColumns: string;
}

function TableHeader({ variant, gridColumns }: TableHeaderProps) {
  const isAttendanceVariant = variant === "attendance";

  return (
    <div
      className="sticky top-0 z-20 bg-[#080d1f] border-b border-[#2a3450] px-4 h-14 flex items-center"
      style={{
        display: "grid",
        gridTemplateColumns: gridColumns,
        gap: "0",
      }}
    >
      {/* Avatar Column */}
      <div className="flex items-center" />

      {/* Employee */}
      <div className="text-[#a0aec0] text-sm font-semibold truncate">
        {HEADER_LABELS.employee}
      </div>

      {/* Clock In */}
      <div className="text-[#a0aec0] text-sm font-semibold truncate">
        {HEADER_LABELS.clockIn}
      </div>

      {/* Work Hours */}
      <div className="text-[#a0aec0] text-sm font-semibold truncate">
        {HEADER_LABELS.workHours}
      </div>

      {/* Clock Out */}
      <div className="text-[#a0aec0] text-sm font-semibold truncate">
        {HEADER_LABELS.clockOut}
      </div>

      {/* Status */}
      <div className="text-[#a0aec0] text-sm font-semibold truncate">
        {HEADER_LABELS.status}
      </div>

      {/* Actions (attendance only) */}
      {isAttendanceVariant && (
        <div className="text-[#a0aec0] text-sm font-semibold truncate">
          {HEADER_LABELS.actions}
        </div>
      )}

      {/* Device (attendance only) */}
      {isAttendanceVariant && (
        <div className="text-[#a0aec0] text-sm font-semibold truncate">
          {HEADER_LABELS.device}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// ROW COMPONENT
// ============================================================================

interface TableRowProps {
  record: AttendanceWithEmployee;
  variant: "dashboard" | "attendance";
  gridColumns: string;
  isEven: boolean;
  timezone?: string;
  isAdmin?: boolean;
  deviceMap?: Map<string | number, string>;
  onEdit?: (record: AttendanceWithEmployee) => void;
  onDelete?: (recordId: number) => void;
}

function TableRow({
  record,
  variant,
  gridColumns,
  isEven,
  timezone,
  isAdmin,
  deviceMap = new Map(),
  onEdit,
  onDelete,
}: TableRowProps) {
  const isAttendanceVariant = variant === "attendance";
  const status = getAttendanceStatus(record);
  const isClockedIn = !!record.clockIn;
  const isClockedOut = !!record.clockOut;
  const deviceId = (record as any).deviceId;

  return (
    <div
      className={`h-12 px-4 flex items-center border-b border-[#2a3450] transition-colors hover:bg-[rgba(76,110,166,0.1)]`}
      style={{
        display: "grid",
        gridTemplateColumns: gridColumns,
        gap: "0",
        backgroundColor: isEven
          ? "rgba(38, 52, 83, 0.3)"
          : "rgba(20, 27, 43, 0.3)",
      }}
    >
      {/* Avatar */}
      <div className="flex items-center justify-center">
        <div className="w-8 h-8 rounded-full bg-[#4a5f8f] flex items-center justify-center flex-shrink-0 text-xs font-medium text-[#e2e8f0]">
          {record.employee?.firstName?.charAt(0) || "?"}
        </div>
      </div>

      {/* Employee Name */}
      <div className="flex items-center truncate">
        <span className="text-[#cbd5e1] text-sm truncate">
          {record.employee?.firstName || `Emp ${record.employeeId}`}
        </span>
      </div>

      {/* Clock In Time */}
      <div className="flex items-center">
        <span className="text-[#cbd5e1] text-sm">
          {isClockedIn ? formatTime(record.clockIn, timezone) : "—"}
        </span>
      </div>

      {/* Work Hours */}
      <div className="flex items-center">
        <span className="text-[#cbd5e1] text-sm font-medium">
          {isClockedOut
            ? calculateDuration(record.clockIn, record.clockOut)
            : isClockedIn
              ? "Active"
              : "—"}
        </span>
      </div>

      {/* Clock Out Time */}
      <div className="flex items-center">
        <span className="text-[#cbd5e1] text-sm">
          {isClockedOut ? formatTime(record.clockOut, timezone) : "—"}
        </span>
      </div>

      {/* Status Badge */}
      <div className="flex items-center">
        <StatusBadge record={record} />
      </div>

      {/* Actions (attendance only) */}
      {isAttendanceVariant && (
        <div className="flex items-center gap-2">
          {isAdmin && onEdit && (
            <button
              onClick={() => onEdit(record)}
              className="p-1.5 text-[#94a3b8] hover:text-[#cbd5e1] hover:bg-[#334155] rounded transition-colors"
              title="Edit record"
            >
              <Pencil className="w-4 h-4" />
            </button>
          )}
          {isAdmin && onDelete && (
            <button
              onClick={() => onDelete(record.id)}
              className="p-1.5 text-[#94a3b8] hover:text-[#ef4444] hover:bg-[#7f1d1d] rounded transition-colors"
              title="Delete record"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Device (attendance only) */}
      {isAttendanceVariant && (
        <div className="flex items-center truncate">
          <span className="text-[#94a3b8] text-sm truncate">
            {getDeviceName(deviceId, deviceMap)}
          </span>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================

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
  const isAdmin = (user?.role || "").toLowerCase().includes("admin");

  // Determine grid columns based on variant
  const gridColumns = useMemo(() => {
    return variant === "dashboard"
      ? COLUMN_CONFIG.DASHBOARD
      : COLUMN_CONFIG.ATTENDANCE;
  }, [variant]);

  // Normalize and sort records
  const sortedRecords = useMemo(() => {
    if (!Array.isArray(records)) return [];

    return records
      .filter(
        (r): r is AttendanceWithEmployee =>
          r != null &&
          typeof r === "object" &&
          "employeeId" in r &&
          r.employeeId != null
      )
      .sort((a, b) => {
        // Sort by clockIn descending (most recent first)
        const timeA = a.clockIn
          ? new Date(a.clockIn).getTime()
          : 0;
        const timeB = b.clockIn
          ? new Date(b.clockIn).getTime()
          : 0;
        return timeB - timeA;
      });
  }, [records]);

  // Render loading state
  if (isLoading) {
    return (
      <div className="flex flex-col h-full bg-[#0f1729] rounded-lg border border-[#2a3450] overflow-hidden">
        <TableHeader variant={variant} gridColumns={gridColumns} />

        <div className="flex-1 overflow-y-auto">
          {[...Array(8)].map((_, idx) => (
            <div
              key={idx}
              className="h-12 px-4 flex items-center border-b border-[#2a3450]"
              style={{
                display: "grid",
                gridTemplateColumns: gridColumns,
                gap: "0",
                backgroundColor:
                  idx % 2 === 0
                    ? "rgba(38, 52, 83, 0.3)"
                    : "rgba(20, 27, 43, 0.3)",
              }}
            >
              <Skeleton className="h-6 w-6 rounded-full" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-14" />
              {variant === "attendance" && (
                <>
                  <Skeleton className="h-4 w-8" />
                  <Skeleton className="h-4 w-20" />
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Render empty state
  if (sortedRecords.length === 0) {
    return (
      <div className="flex flex-col h-full bg-[#0f1729] rounded-lg border border-[#2a3450] overflow-hidden">
        <TableHeader variant={variant} gridColumns={gridColumns} />

        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <p className="text-[#94a3b8] text-sm">No attendance records found</p>
          </div>
        </div>
      </div>
    );
  }

  // Render table
  return (
    <div className="flex flex-col h-full bg-[#0f1729] rounded-lg border border-[#2a3450] overflow-hidden">
      <TableHeader variant={variant} gridColumns={gridColumns} />

      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        {sortedRecords.map((record, idx) => (
          <TableRow
            key={record.id || idx}
            record={record}
            variant={variant}
            gridColumns={gridColumns}
            isEven={idx % 2 === 0}
            timezone={companyTimezone}
            isAdmin={isAdmin}
            deviceMap={deviceMap}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ))}
      </div>
    </div>
  );
}
