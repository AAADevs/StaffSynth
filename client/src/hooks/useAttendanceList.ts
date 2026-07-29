import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { AttendanceWithEmployee } from "@/types";
import type { QueryClient } from "@tanstack/react-query";

export type AttendanceFilters = {
  employeeId?: string | null;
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

  if (
    filters.employeeId !== undefined &&
    filters.employeeId !== null &&
    String(filters.employeeId).trim() !== "" &&
    String(filters.employeeId) !== "all"
  ) {
    params.set("employeeId", String(filters.employeeId).trim());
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

export function attendanceListOptionsFromQueryKey(
  queryKey: readonly unknown[],
): AttendanceListQueryOptions {
  const [
    ,
    employeeId,
    startDate,
    endDate,
    month,
    year,
    activeOnly,
    page,
    limit,
    source,
  ] = queryKey;

  return {
    filters: {
      employeeId: (employeeId as string | null) ?? null,
      startDate: (startDate as string | null) ?? null,
      endDate: (endDate as string | null) ?? null,
      month: (month as number | null) ?? null,
      year: (year as number | null) ?? null,
      activeOnly: activeOnly === true,
    },
    page: typeof page === "number" ? page : undefined,
    limit: typeof limit === "number" ? limit : undefined,
    source: typeof source === "string" ? source : undefined,
  };
}

function normalizeAttendanceRecord(record: Record<string, unknown>): AttendanceWithEmployee {
  const employee = record.employee as AttendanceWithEmployee["employee"] | undefined;
  const nestedEmployee = record.employee as { firstName?: string; lastName?: string } | undefined;
  const clockInRaw = record.clockIn ?? record.checkIn;
  const clockOutRaw = record.clockOut ?? record.checkOut;

  return {
    ...(record as unknown as AttendanceWithEmployee),
    clockIn: clockInRaw == null ? null : String(clockInRaw),
    clockOut: clockOutRaw == null ? null : String(clockOutRaw),
    workDate: String(record.workDate ?? ""),
    attendanceStatus: (record.attendanceStatus as string | undefined) ?? (record.status as string | undefined) ?? "",
    employee: employee ?? (nestedEmployee
      ? {
          firstName: nestedEmployee.firstName ?? "",
          lastName: nestedEmployee.lastName ?? "",
        } as AttendanceWithEmployee["employee"]
      : undefined),
    employeeName: (record.employeeName as string | undefined)
      ?? (nestedEmployee ? `${nestedEmployee.firstName ?? ""} ${nestedEmployee.lastName ?? ""}`.trim() : undefined),
  };
}

export async function fetchAttendanceList(options: AttendanceListQueryOptions = {}): Promise<AttendanceListResponse> {
  const url = buildAttendanceListUrl(options);
  const res = await apiRequest("GET", url);
  if (!res.ok) throw new Error("Failed to fetch attendance list");

  const raw = await res.json();
  const list = Array.isArray(raw)
    ? raw
    : (raw.records ?? raw.data ?? []);
  const records = list.map((record: Record<string, unknown>) =>
    normalizeAttendanceRecord(record),
  );

  return {
    records,
    total: raw.total ?? raw.meta?.total ?? records.length,
    page: raw.page ?? raw.meta?.page,
    limit: raw.limit ?? raw.meta?.limit,
    totalPages: raw.totalPages ?? raw.meta?.totalPages,
    hasMore: raw.hasMore,
  };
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
    queryFn: ({ queryKey: currentKey }) =>
      fetchAttendanceList(attendanceListOptionsFromQueryKey(currentKey)),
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

  const queryKey = buildAttendanceListQueryKey(queryOptions);

  return useQuery<AttendanceListResponse>({
    queryKey,
    queryFn: ({ queryKey: currentKey }) =>
      fetchAttendanceList(attendanceListOptionsFromQueryKey(currentKey)),
    enabled: options.enabled ?? true,
    staleTime: 30_000,
    // Removed refetchInterval: 30_000 — SSE events via attendance-events.ts handle
    // real-time invalidation so background polling is unnecessary and wasteful
    refetchOnWindowFocus: false,
  });
}
