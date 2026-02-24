import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { AttendanceWithEmployee } from "@shared/schema";
import type { QueryClient } from "@tanstack/react-query";

export type AttendanceFilters = {
  employeeId?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  month?: number | null;
  year?: number | null;
  activeOnly?: boolean;
};

export type AttendanceListQueryOptions = {
  filters?: AttendanceFilters;
  page?: number;
  limit?: number;
  source?: string;
};

export type AttendanceListResponse = {
  records: AttendanceWithEmployee[];
  total?: number;
  page?: number;
  limit?: number;
  totalPages?: number;
  hasMore?: boolean;
};

export function buildAttendanceListUrl(options: AttendanceListQueryOptions = {}) {
  const {
    filters = {},
    page,
    limit,
    source,
  } = options;

  const params = new URLSearchParams();

  if (typeof limit === "number" && Number.isFinite(limit) && limit > 0) {
    params.set("limit", String(limit));
  }

  if (typeof page === "number" && Number.isFinite(page) && page > 0) {
    params.set("page", String(page));
  }

  if (filters.employeeId !== undefined && filters.employeeId !== null) {
    params.set("employeeId", String(filters.employeeId));
  }

  if (filters.startDate) {
    params.set("startDate", filters.startDate);
  }

  if (filters.endDate) {
    params.set("endDate", filters.endDate);
  }

  if (filters.month !== undefined && filters.month !== null) {
    params.set("month", String(filters.month));
  }

  if (filters.year !== undefined && filters.year !== null) {
    params.set("year", String(filters.year));
  }

  if (filters.activeOnly) {
    params.set("activeOnly", "true");
  }

  if (source) {
    params.set("source", source);
  }

  const query = params.toString();
  return query ? `/api/attendance?${query}` : "/api/attendance";
}

export function buildAttendanceListQueryKey(options: AttendanceListQueryOptions = {}) {
  const { filters = {}, page, limit, source } = options;
  return [
    "/api/attendance",
    filters.employeeId ?? null,
    filters.startDate ?? null,
    filters.endDate ?? null,
    filters.month ?? null,
    filters.year ?? null,
    filters.activeOnly ?? null,
    page ?? null,
    limit ?? null,
    source ?? null,
  ] as const;
}

export async function fetchAttendanceList(options: AttendanceListQueryOptions = {}): Promise<AttendanceListResponse> {
  const url = buildAttendanceListUrl(options);
  const res = await apiRequest("GET", url);
  if (!res.ok) throw new Error("Failed to fetch attendance list");
  return (await res.json()) as AttendanceListResponse;
}

export async function prefetchAttendanceList(
  queryClient: QueryClient,
  options: AttendanceListQueryOptions = {}
): Promise<void> {
  await queryClient.prefetchQuery({
    queryKey: buildAttendanceListQueryKey(options),
    queryFn: () => fetchAttendanceList(options),
  });
}

export function useAttendanceList(filters: AttendanceFilters, page: number, pageSize: number) {
  const options: AttendanceListQueryOptions = {
    filters,
    page,
    limit: pageSize,
    source: "dashboard",
  };
  const queryKey = buildAttendanceListQueryKey(options);

  const query = useQuery({
    queryKey,
    queryFn: () => fetchAttendanceList(options),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const data: any = query.data ?? { records: [], total: 0, page, pageSize };
  return {
    records: (data.records || []) as AttendanceWithEmployee[],
    total: data.total ?? 0,
    page: data.page ?? page,
    pageSize: data.limit ?? pageSize,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
}

export function useAttendanceCursorList(options: {
  filters: AttendanceFilters;
  limit: number;
  page: number;
  source?: string;
  enabled?: boolean;
}) {
  const queryOptions: AttendanceListQueryOptions = {
    filters: options.filters,
    limit: options.limit,
    page: options.page,
    source: options.source ?? "attendance",
  };

  return useQuery<AttendanceListResponse>({
    queryKey: buildAttendanceListQueryKey(queryOptions),
    queryFn: () => fetchAttendanceList(queryOptions),
    enabled: options.enabled ?? true,
    staleTime: 30_000,
    // Removed refetchInterval: 30_000 — SSE events via attendance-events.ts handle
    // real-time invalidation so background polling is unnecessary and wasteful
    refetchOnWindowFocus: false,
  });
}
