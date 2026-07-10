import { useQuery } from "@tanstack/react-query";
import type { User } from "@/types";

const SUPER_ADMIN_SESSION_POLL_MS = 30_000;

function isSuperAdminRole(role: string | null | undefined) {
  return String(role ?? "").toLowerCase().replace(/\s+/g, "_") === "super_admin";
}

export function useAuth() {
  const { data: user, isLoading } = useQuery<User | null>({
    queryKey: ["/api/auth/user"],
    retry: false,
    refetchInterval: (query) =>
      query.state.data && isSuperAdminRole(query.state.data.role)
        ? SUPER_ADMIN_SESSION_POLL_MS
        : false,
    queryFn: async () => {
      const res = await fetch("/api/auth/user", { credentials: "include" });
      if (res.status === 401) return null;
      if (!res.ok) throw new Error("Failed to fetch user");
      return await res.json();
    },
  });

  return {
    user,
    isLoading,
    isAuthenticated: !!user,
  };
}
