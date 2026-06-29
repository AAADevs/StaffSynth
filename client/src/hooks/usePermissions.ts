import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "./useAuth";
import { getUserPermissions } from "@/lib/permissions-utils";
import {
  allPermissionsMatch,
  anyPermissionMatches,
  permissionMatches,
  type PermissionInput,
} from "@/lib/rbac";

export function usePermissions() {
  const { user } = useAuth();

  const { data: permissions = [], isLoading } = useQuery<string[]>({
    queryKey: ["/api/user/permissions"],
    queryFn: async () => {
      if (!user) return [];
      try {
        // Get user permissions from server (includes custom role permissions)
        const res = await apiRequest("GET", "/api/user/permissions");
        return await res.json();
      } catch {
        // Fallback to legacy role system if API fails
        return getUserPermissions(user);
      }
    },
    enabled: !!user,
  });

  const hasPermission = (resource: string, action: string): boolean => {
    if (!user) return false;
    return permissionMatches(permissions, `${resource}:${action}` as PermissionInput);
  };

  const hasAnyPermission = (required: PermissionInput[]): boolean => {
    if (!user) return false;
    return anyPermissionMatches(permissions, required);
  };

  const hasAllPermissions = (required: PermissionInput[]): boolean => {
    if (!user) return false;
    return allPermissionsMatch(permissions, required);
  };

  return {
    permissions,
    isLoading,
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
  };
}

