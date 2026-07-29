import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { RESOURCES, ACTIONS } from "@/lib/permissions";
import type { Resource, Action } from "@/lib/permissions";
import { Skeleton } from "@/components/ui/skeleton";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { usePermissions } from "@/hooks/usePermissions";

type Permission = {
  id: number;
  resource: string;
  action: string;
  description?: string;
};

interface PermissionAssignmentProps {
  roleId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PermissionAssignment({
  roleId,
  open,
  onOpenChange,
}: PermissionAssignmentProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedPermissions, setSelectedPermissions] = useState<Set<number>>(new Set());
  const { hasAnyPermission } = usePermissions();
  const canEditPermissions = hasAnyPermission(["roles:edit", "permissions:edit"]);

  // Fetch all permissions
  const { data: allPermissions = [], isLoading: permissionsLoading } = useQuery<Permission[]>({
    queryKey: ["/api/permissions"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/permissions");
      if (!res.ok) throw new Error("Failed to fetch permissions");
      return await res.json();
    },
    enabled: open,
  });

  // Fetch role permissions
  const { data: rolePermissions = [], isLoading: rolePermissionsLoading } = useQuery<Permission[]>({
    queryKey: ["/api/roles", roleId, "permissions"],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/roles/${roleId}/permissions`);
      if (!res.ok) throw new Error("Failed to fetch role permissions");
      return await res.json();
    },
    enabled: open && !!roleId,
  });

  // Update selected permissions when role permissions load
  useEffect(() => {
    if (rolePermissions.length > 0) {
      setSelectedPermissions(new Set(rolePermissions.map((p) => p.id)));
    } else {
      setSelectedPermissions(new Set());
    }
  }, [rolePermissions]);

  const saveMutation = useMutation({
    mutationFn: async (permissionIds: number[]) => {
      const res = await apiRequest("PUT", `/api/roles/${roleId}/permissions`, {
        permissionIds,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to save permissions");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/roles", roleId, "permissions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/roles"] });
      toast({
        title: "Success",
        description: "Permissions updated successfully",
      });
      onOpenChange(false);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to save permissions",
        variant: "destructive",
      });
    },
  });

  const togglePermission = (permissionId: number) => {
    const newSet = new Set(selectedPermissions);
    if (newSet.has(permissionId)) {
      newSet.delete(permissionId);
    } else {
      newSet.add(permissionId);
    }
    setSelectedPermissions(newSet);
  };

  const toggleResource = (resource: Resource, checked: boolean) => {
    const newSet = new Set(selectedPermissions);
    const resourcePermissions = allPermissions.filter(
      (p) => p.resource === resource
    );
    
    resourcePermissions.forEach((p) => {
      if (checked) {
        newSet.add(p.id);
      } else {
        newSet.delete(p.id);
      }
    });
    
    setSelectedPermissions(newSet);
  };

  const handleSave = () => {
    if (!canEditPermissions) {
      toast({
        title: "Access denied",
        description: "You do not have permission to update role permissions.",
        variant: "destructive",
      });
      return;
    }
    saveMutation.mutate(Array.from(selectedPermissions));
  };

  // Group permissions by resource
  const permissionsByResource = RESOURCES.map((resource) => {
    const resourcePermissions = allPermissions.filter((p) => p.resource === resource);
    const allSelected = resourcePermissions.length > 0 && 
      resourcePermissions.every((p) => selectedPermissions.has(p.id));
    const someSelected = resourcePermissions.some((p) => selectedPermissions.has(p.id));

    return {
      resource,
      permissions: resourcePermissions,
      allSelected,
      someSelected,
    };
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
        <DialogHeader>
          <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Assign Permissions</DialogTitle>
          <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Select which permissions this role should have. Permissions control what users with this role can do.
          </DialogDescription>
        </DialogHeader>

        {permissionsLoading || rolePermissionsLoading ? (
          <div className="space-y-4">
            {[...Array(5)].map((_, i) => (
              <Skeleton key={i} className="h-32 w-full bg-[rgba(8,13,31,0.6)]" />
            ))}
          </div>
        ) : (
          <ScrollArea className="h-[60vh] pr-4">
            <div className="space-y-6">
              {permissionsByResource.map(({ resource, permissions, allSelected, someSelected }) => (
                <div key={resource} className="border border-[rgba(38,52,83,0.5)] rounded-lg p-4 bg-[rgba(14,22,42,0.6)]">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={allSelected}
                        onCheckedChange={(checked) =>
                          toggleResource(resource, checked === true)
                        }
                        className="border-[rgba(38,52,83,0.5)] data-[state=checked]:bg-[rgba(178,76,255,0.3)] data-[state=checked]:border-[rgba(178,76,255,0.5)]"
                      />
                      <Label className="text-base font-semibold capitalize text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {resource.replace("_", " ")}
                      </Label>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 ml-6">
                    {ACTIONS.map((action) => {
                      const permission = permissions.find((p) => p.action === action);
                      if (!permission) return null;
                      
                      return (
                        <div key={action} className="flex items-center space-x-2">
                          <Checkbox
                            id={`perm-${permission.id}`}
                            checked={selectedPermissions.has(permission.id)}
                            onCheckedChange={() => togglePermission(permission.id)}
                            className="border-[rgba(38,52,83,0.5)] data-[state=checked]:bg-[rgba(178,76,255,0.3)] data-[state=checked]:border-[rgba(178,76,255,0.5)]"
                          />
                          <Label
                            htmlFor={`perm-${permission.id}`}
                            className="text-sm font-normal capitalize cursor-pointer text-[#c3c8d9] hover:text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {action}
                          </Label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}

        <div className="flex justify-end gap-2 pt-4 border-t border-[rgba(38,52,83,0.5)]">
          <Button 
            variant="outline" 
            onClick={() => onOpenChange(false)}
            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            Cancel
          </Button>
          <PurpleLiquidButton onClick={handleSave} disabled={saveMutation.isPending || !canEditPermissions}>
            {saveMutation.isPending ? "Saving..." : "Save Permissions"}
          </PurpleLiquidButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}

