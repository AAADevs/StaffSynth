import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

export function useCompanyTimezone() {
  const { data: timezone = "Asia/Karachi" } = useQuery<string>({
    queryKey: ["/api/settings/timezone"],
    queryFn: async () => {
      try {
        const res = await apiRequest("GET", "/api/settings/timezone");
        if (!res.ok) return "Asia/Karachi";
        const data = await res.json();
        return data?.timezone || "Asia/Karachi";
      } catch {
        return "Asia/Karachi";
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  return timezone;
}

