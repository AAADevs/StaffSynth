import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { usePermissions } from "@/hooks/usePermissions";

type Role = {
  id: string;
  name: string;
  description?: string;
  isSystem: boolean;
};

type UserRole = {
  id: string;
  name: string;
  isSystemRole?: boolean;
};

interface UserRoleAssignmentProps {
  userId: string;
}

export function UserRoleAssignment({ userId }: UserRoleAssignmentProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedRoleIds, setSelectedRoleIds] = useState<Set<string>>(new Set());
  const { hasPermission } = usePermissions();
  const canEditUsers = hasPermission("users", "edit");

  // Fetch all roles
  const { data: allRoles = [], isLoading: rolesLoading } = useQuery<Role[]>({
    queryKey: ["/api/roles"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/roles");
      if (!res.ok) throw new Error("Failed to fetch roles");
      return await res.json();
    },
  });

  // Fetch user roles
  const { data: userRoles = [], isLoading: userRolesLoading } = useQuery<UserRole[]>({
    queryKey: ["/api/users", userId, "roles"],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/users/${userId}/roles`);
      if (!res.ok) throw new Error("Failed to fetch user roles");
      return await res.json();
    },
    enabled: !!userId,
  });

  // Update selected roles when user roles load
  useEffect(() => {
    if (userRoles.length > 0) {
      setSelectedRoleIds(new Set(userRoles.filter((ur) => !ur.isSystemRole).map((ur) => ur.id)));
    } else {
      setSelectedRoleIds(new Set());
    }
  }, [userRoles]);

  const saveMutation = useMutation({
    mutationFn: async (roleIds: string[]) => {
      const res = await apiRequest("PUT", `/api/users/${userId}/roles`, {
        roleIds,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to save user roles");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users", userId, "roles"] });
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      toast({
        title: "Success",
        description: "User roles updated successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to save user roles",
        variant: "destructive",
      });
    },
  });

  const toggleRole = (roleId: string) => {
    const newSet = new Set(selectedRoleIds);
    if (newSet.has(roleId)) {
      newSet.delete(roleId);
    } else {
      newSet.add(roleId);
    }
    setSelectedRoleIds(newSet);
  };

  const handleSave = () => {
    if (!canEditUsers) {
      toast({
        title: "Access denied",
        description: "You do not have permission to assign roles.",
        variant: "destructive",
      });
      return;
    }
    saveMutation.mutate(Array.from(selectedRoleIds));
  };

  if (rolesLoading || userRolesLoading) {
    return (
      <div className="space-y-2">
        <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Custom Roles</Label>
        <Skeleton className="h-32 w-full bg-[rgba(8,13,31,0.6)]" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <Label className="text-base font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Custom Roles</Label>
          <p className="text-xs text-[#c3c8d9] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Assign custom roles to this user. Roles define what permissions the user has.
          </p>
        </div>
        <PurpleLiquidButton
          onClick={handleSave}
          disabled={saveMutation.isPending || !canEditUsers}
        >
          {saveMutation.isPending ? "Saving..." : "Save Roles"}
        </PurpleLiquidButton>
      </div>

      <ScrollArea className="h-48 border border-[rgba(38,52,83,0.5)] rounded-md p-3 bg-[rgba(14,22,42,0.6)]">
        {allRoles.length === 0 ? (
          <p className="text-sm text-[#c3c8d9] text-center py-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            No custom roles available. Create roles in the Roles & Permissions tab.
          </p>
        ) : (
          <div className="space-y-2">
            {allRoles.map((role) => (
              <div key={role.id} className="flex items-center space-x-2">
                <Checkbox
                  id={`role-${role.id}`}
                  checked={selectedRoleIds.has(role.id)}
                  onCheckedChange={() => toggleRole(role.id)}
                  className="border-[rgba(38,52,83,0.5)] data-[state=checked]:bg-[rgba(178,76,255,0.3)] data-[state=checked]:border-[rgba(178,76,255,0.5)]"
                />
                <Label
                  htmlFor={`role-${role.id}`}
                  className="text-sm font-normal cursor-pointer flex-1 text-[#c3c8d9]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[#f9faff]">{role.name}</span>
                    {role.isSystem && (
                      <span className="text-xs text-[#c3c8d9]">(System)</span>
                    )}
                  </div>
                  {role.description && (
                    <p className="text-xs text-[#c3c8d9] mt-0.5">
                      {role.description}
                    </p>
                  )}
                </Label>
              </div>
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

