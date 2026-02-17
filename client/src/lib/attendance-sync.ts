import { QueryClient } from "@tanstack/react-query";

/**
 * Centralized utility for invalidating all attendance-related queries
 * Ensures Calendar, Logs, and Dashboard stay in sync
 */
export function invalidateAttendanceQueries(
  queryClient: QueryClient,
) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["/api/attendance"] }),
    queryClient.invalidateQueries({ queryKey: ["/api/attendance/recent"] }),
    queryClient.invalidateQueries({ queryKey: ["/api/attendance/active"] }),
    queryClient.invalidateQueries({ queryKey: ["/api/attendance/heatmap"] }),
    queryClient.invalidateQueries({ queryKey: ["/api/stats"] }),
  ]);
}

