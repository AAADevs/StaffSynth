import type { AttendanceWithEmployee } from "@/types";

function toStatusToken(value: unknown): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

/** Apply employee/status filters to an attendance list (UI safety net). */
export function filterAttendanceRecords(
  records: AttendanceWithEmployee[],
  filters: { employeeId?: string | null; status?: string },
): AttendanceWithEmployee[] {
  return records.filter((record) => {
    if (
      filters.employeeId &&
      String(record.employeeId) !== String(filters.employeeId)
    ) {
      return false;
    }

    if (filters.status && filters.status !== "all") {
      const status = toStatusToken(
        (record as any).status ?? (record as any).attendanceStatus,
      );
      if (status !== filters.status) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Extract distinct attendance statuses from attendance records
 * Returns a sorted list with "all" as the first option
 */
export function getDistinctAttendanceStatuses(
  records: AttendanceWithEmployee[]
): string[] {
  if (!records || records.length === 0) {
    return ["all"];
  }

  // Extract unique attendanceStatus values ONLY (not stateMachineState)
  // State machine states are internal and should not be exposed in filters
  const statusSet = new Set<string>();
  
  records.forEach((record) => {
    const status = toStatusToken((record as any).status ?? (record as any).attendanceStatus);
    // Only include attendanceStatus, ignore stateMachineState
    if (status && typeof status === "string" && status.trim() !== "") {
      statusSet.add(status);
    }
  });

  // Define the order of attendanceStatus values
  const statusOrder = ["present", "half_day", "absent", "paid_leave", "active"];
  
  // Sort statuses according to the defined order
  const sortedStatuses = Array.from(statusSet).sort((a, b) => {
    const indexA = statusOrder.indexOf(a);
    const indexB = statusOrder.indexOf(b);
    
    // If both are in the order, sort by index
    if (indexA !== -1 && indexB !== -1) {
      return indexA - indexB;
    }
    // If only one is in the order, prioritize it
    if (indexA !== -1) return -1;
    if (indexB !== -1) return 1;
    // If neither is in the order, sort alphabetically
    return a.localeCompare(b);
  });

  // Always include "all" as the first option
  return ["all", ...sortedStatuses];
}

/**
 * Get human-readable label for attendance status or state
 */
export function getAttendanceStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    all: "All Statuses",
    present: "Present",
    half_day: "Half Day",
    absent: "Absent",
    paid_leave: "Paid Leave",
    active: "Active",
    // State machine states
    NO_RECORD: "No Record",
    PRESENT: "Present",
    ABSENT: "Absent",
    INCOMPLETE: "Incomplete",
    AUTO_CLOSED: "Auto-Closed",
    ADJUSTED: "Adjusted",
    LEAVE: "Leave",
    HOLIDAY_DAYOFF: "Holiday/Day-Off",
  };
  
  return labels[status] || status;
}

