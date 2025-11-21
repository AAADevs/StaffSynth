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

type Role = {
  id: number;
  name: string;
  description?: string;
  isSystem: boolean;
};

type UserRole = {
  id: number;
  userId: string;
  roleId: number;
};

interface UserRoleAssignmentProps {
  userId: string;
}

export function UserRoleAssignment({ userId }: UserRoleAssignmentProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedRoleIds, setSelectedRoleIds] = useState<Set<number>>(new Set());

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
      setSelectedRoleIds(new Set(userRoles.map((ur) => ur.roleId)));
    } else {
      setSelectedRoleIds(new Set());
    }
  }, [userRoles]);

  const saveMutation = useMutation({
    mutationFn: async (roleIds: number[]) => {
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

  const toggleRole = (roleId: number) => {
    const newSet = new Set(selectedRoleIds);
    if (newSet.has(roleId)) {
      newSet.delete(roleId);
    } else {
      newSet.add(roleId);
    }
    setSelectedRoleIds(newSet);
  };

  const handleSave = () => {
    saveMutation.mutate(Array.from(selectedRoleIds));
  };

  if (rolesLoading || userRolesLoading) {
    return (
      <div className="space-y-2">
        <Label>Custom Roles</Label>
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <Label className="text-base font-semibold">Custom Roles</Label>
          <p className="text-xs text-muted-foreground mt-1">
            Assign custom roles to this user. Roles define what permissions the user has.
          </p>
        </div>
        <Button
          size="sm"
          onClick={handleSave}
          disabled={saveMutation.isPending}
        >
          {saveMutation.isPending ? "Saving..." : "Save Roles"}
        </Button>
      </div>

      <ScrollArea className="h-48 border rounded-md p-3">
        {allRoles.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">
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
                />
                <Label
                  htmlFor={`role-${role.id}`}
                  className="text-sm font-normal cursor-pointer flex-1"
                >
                  <div className="flex items-center justify-between">
                    <span>{role.name}</span>
                    {role.isSystem && (
                      <span className="text-xs text-muted-foreground">(System)</span>
                    )}
                  </div>
                  {role.description && (
                    <p className="text-xs text-muted-foreground mt-0.5">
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

