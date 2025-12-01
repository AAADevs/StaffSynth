import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "./useAuth";
import { getUserPermissions } from "@/lib/permissions-utils";

export function usePermissions() {
  const { user } = useAuth();

  const { data: permissions = [], isLoading } = useQuery<string[]>({
    queryKey: ["/api/user/permissions"],
    queryFn: async () => {
      if (!user) return [];
      // Get user permissions from server (includes custom role permissions)
      const res = await apiRequest("GET", "/api/user/permissions");
      if (!res.ok) {
        // Fallback to legacy role system if API fails
        return getUserPermissions(user);
      }
      return await res.json();
    },
    enabled: !!user,
  });

  const hasPermission = (resource: string, action: string): boolean => {
    if (!user) return false;
    const permission = `${resource}:${action}`;
    return permissions.includes(permission);
  };

  return {
    permissions,
    isLoading,
    hasPermission,
  };
}

