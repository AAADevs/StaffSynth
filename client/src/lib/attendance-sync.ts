import { QueryClient } from "@tanstack/react-query";

export interface InvalidateOptions {
  refetch?: boolean;
  excludeKeys?: string[];
}

/**
 * Centralized utility for invalidating all attendance-related queries
 * Ensures Calendar, Logs, and Dashboard stay in sync
 */
export function invalidateAttendanceQueries(
  queryClient: QueryClient,
  options: InvalidateOptions = {}
): Promise<void> {
  const { refetch = false, excludeKeys = [] } = options;

  // Define all attendance-related query key patterns
  const queryKeys = [
    ["/api/attendance"], // Main attendance queries (all variations)
    ["/api/stats"], // Dashboard stats
    ["/api/attendance/recent"], // Recent attendance
    ["/api/attendance/active"], // Active sessions
    ["/api/attendance/heatmap"], // Heatmap data
  ];

  // Filter out excluded keys
  const keysToInvalidate = queryKeys.filter(
    (key) => !excludeKeys.some((excluded) => 
      Array.isArray(excluded) 
        ? key[0] === excluded[0]
        : key[0] === excluded
    )
  );

  // Invalidate all matching queries
  const invalidationPromises = keysToInvalidate.map((key) =>
    queryClient.invalidateQueries({
      queryKey: key,
      exact: false, // Match all queries that start with this key
    })
  );

  return Promise.all(invalidationPromises).then(() => {
    // Optionally refetch all invalidated queries
    if (refetch) {
      const refetchPromises = keysToInvalidate.map((key) =>
        queryClient.refetchQueries({
          queryKey: key,
          exact: false,
        })
      );
      return Promise.all(refetchPromises).then(() => {});
    }
  });
}

