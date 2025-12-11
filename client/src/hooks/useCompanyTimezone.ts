import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

export function useCompanyTimezone() {
  const { data: timezone = "UTC" } = useQuery<string>({
    queryKey: ["/api/settings/company", "timezone"],
    queryFn: async () => {
      try {
        const res = await apiRequest("GET", "/api/settings/company");
        if (!res.ok) return "UTC";
        const settings = await res.json();
        return settings?.timezone || "UTC";
      } catch {
        return "UTC";
      }
    },
    staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    retry: false,
  });

  return timezone;
}

