import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { AttendanceWithEmployee } from "@shared/schema";

export type AttendanceFilters = {
  employeeId?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  month?: number | null;
  year?: number | null;
  activeOnly?: boolean;
};

export function useAttendanceList(filters: AttendanceFilters, page: number, pageSize: number) {
  const queryKey = ["attendance", filters, page, pageSize] as const;

  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const params: string[] = [];
      params.push(`limit=${pageSize}`);
      params.push(`page=${page}`);
      if (filters.employeeId !== undefined && filters.employeeId !== null) params.push(`employeeId=${filters.employeeId}`);
      if (filters.startDate) params.push(`startDate=${encodeURIComponent(filters.startDate)}`);
      if (filters.endDate) params.push(`endDate=${encodeURIComponent(filters.endDate)}`);
      if (filters.month !== undefined && filters.month !== null) params.push(`month=${filters.month}`);
      if (filters.year !== undefined && filters.year !== null) params.push(`year=${filters.year}`);
      if (filters.activeOnly) params.push(`activeOnly=true`);

      const url = `/api/attendance?${params.join("&")}`;
      const res = await apiRequest("GET", url);
      if (!res.ok) throw new Error("Failed to fetch attendance list");
      return await res.json();
    },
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
