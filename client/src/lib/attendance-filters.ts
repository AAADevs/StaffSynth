import type { AttendanceWithEmployee } from "@shared/schema";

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

  // Extract unique attendanceStatus values
  const statusSet = new Set<string>();
  
  records.forEach((record) => {
    const status = (record as any).attendanceStatus;
    const state = (record as any).stateMachineState;
    if (status && typeof status === "string") {
      statusSet.add(status);
    }
    if (state && typeof state === "string") {
      statusSet.add(state);
    }
  });

  // Define the order of statuses (both attendanceStatus and stateMachineState)
  const statusOrder = ["present", "half_day", "absent", "paid_leave"];
  const stateOrder = ["PRESENT", "INCOMPLETE", "ABSENT", "AUTO_CLOSED", "ADJUSTED", "LEAVE", "HOLIDAY_DAYOFF"];
  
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

