import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Plus, Edit, Trash2, Shield, Settings } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PermissionAssignment } from "./permission-assignment";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { usePermissions } from "@/hooks/usePermissions";

const roleFormSchema = z.object({
  name: z.string().min(1, "Role name is required"),
  description: z.string().optional(),
});

type RoleFormData = z.infer<typeof roleFormSchema>;

type Role = {
  id: string;
  name: string;
  description?: string;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
};

export function RoleManagement() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [deletingRoleId, setDeletingRoleId] = useState<string | null>(null);
  const [permissionRoleId, setPermissionRoleId] = useState<string | null>(null);
  const { hasPermission, hasAnyPermission } = usePermissions();
  const canCreateRole = hasPermission("roles", "create");
  const canEditRole = hasPermission("roles", "edit");
  const canDeleteRole = hasPermission("roles", "delete");
  const canViewPermissions = hasAnyPermission(["roles:view", "permissions:view"]);
  const canEditPermissions = hasAnyPermission(["roles:edit", "permissions:edit"]);

  const { data: roles = [], isLoading } = useQuery<Role[]>({
    queryKey: ["/api/roles"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/roles");
      if (!res.ok) throw new Error("Failed to fetch roles");
      return await res.json();
    },
  });

  const form = useForm<RoleFormData>({
    resolver: zodResolver(roleFormSchema),
    defaultValues: {
      name: "",
      description: "",
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (data: RoleFormData) => {
      const url = editingRole ? `/api/roles/${editingRole.id}` : "/api/roles";
      const method = editingRole ? "PATCH" : "POST";
      
      const res = await apiRequest(method, url, data);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to save role");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/roles"] });
      toast({
        title: "Success",
        description: editingRole ? "Role updated successfully" : "Role created successfully",
      });
      setIsDialogOpen(false);
      setEditingRole(null);
      form.reset();
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to save role",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/roles/${id}`);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to delete role");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/roles"] });
      toast({
        title: "Success",
        description: "Role deleted successfully",
      });
      setDeletingRoleId(null);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete role",
        variant: "destructive",
      });
      setDeletingRoleId(null);
    },
  });

  const handleEdit = (role: Role) => {
    setEditingRole(role);
    form.reset({
      name: role.name,
      description: role.description || "",
    });
    setIsDialogOpen(true);
  };

  const handleDelete = (id: string) => {
    setDeletingRoleId(id);
  };

  const onSubmit = (data: RoleFormData) => {
    saveMutation.mutate(data);
  };

  if (isLoading) {
    return (
      <div className="text-center py-8">
        <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loading roles...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Roles Management</h2>
          <p className="text-sm text-[#c3c8d9] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Create and manage custom roles with specific permissions
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canEditPermissions && (
            <Button
              variant="outline"
              className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
              onClick={async () => {
                try {
                  await apiRequest("POST", "/api/permissions/initialize");
                  toast({
                    title: "Success",
                    description: "Permissions initialized successfully",
                  });
                  queryClient.invalidateQueries({ queryKey: ["/api/permissions"] });
                } catch (error: any) {
                  toast({
                    title: "Error",
                    description: error.message || "Failed to initialize permissions",
                    variant: "destructive",
                  });
                }
              }}
            >
              Initialize Permissions
            </Button>
          )}
          {canCreateRole && (
            <PurpleLiquidButton onClick={() => setIsDialogOpen(true)} icon={Plus}>
              Create Role
            </PurpleLiquidButton>
          )}
        </div>
      </div>

      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-[rgba(38,52,83,0.5)] hover:bg-[rgba(14,22,42,0.8)]">
                <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Name</TableHead>
                <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Description</TableHead>
                <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Type</TableHead>
                <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {roles.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-8">
                    <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No roles found. Create your first role to get started.</p>
                  </TableCell>
                </TableRow>
              ) : (
                roles.map((role, index) => (
                  <TableRow key={role.id} className={`border-[rgba(38,52,83,0.5)] ${index % 2 === 1 ? 'bg-[rgba(8,13,31,0.3)]' : ''} hover:bg-[rgba(14,22,42,0.8)]`}>
                    <TableCell className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      <div className="flex items-center gap-2">
                        <Shield className="w-5 h-5 text-[#b24cff]" />
                        {role.name}
                      </div>
                    </TableCell>
                    <TableCell className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      <span className="text-sm">
                        {role.description || "—"}
                      </span>
                    </TableCell>
                    <TableCell>
                      {role.isSystem ? (
                        <Badge variant="secondary">System</Badge>
                      ) : (
                        <Badge variant="outline">Custom</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {canViewPermissions && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                            onClick={() => setPermissionRoleId(role.id)}
                          >
                            <Settings className="w-4 h-4 mr-1" />
                            Permissions
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                          onClick={() => handleEdit(role)}
                          disabled={role.isSystem || !canEditRole}
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(239,68,68,0.2)] hover:border-[rgba(239,68,68,0.5)]"
                          onClick={() => handleDelete(role.id)}
                          disabled={role.isSystem || !canDeleteRole}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Add/Edit Role Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
          <DialogHeader>
            <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {editingRole ? "Edit Role" : "Create New Role"}
            </DialogTitle>
            <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {editingRole
                ? "Update role information"
                : "Create a new role that can be assigned to users"}
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Role Name *</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g., HR Manager" {...field} className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]" style={{ fontFamily: "'Aeonik', sans-serif" }} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Description</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Describe what this role can do..."
                        {...field}
                        className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      />
                    </FormControl>
                    <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Optional description of the role's purpose
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex justify-end gap-2 items-center">
                <Button
                  type="button"
                  variant="outline"
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[36px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  onClick={() => {
                    setIsDialogOpen(false);
                    setEditingRole(null);
                    form.reset();
                  }}
                >
                  Cancel
                </Button>
                <PurpleLiquidButton 
                  type="submit" 
                  disabled={saveMutation.isPending}
                  height={36}
                >
                  {saveMutation.isPending
                    ? "Saving..."
                    : editingRole
                    ? "Update Role"
                    : "Create Role"}
                </PurpleLiquidButton>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Permission Assignment Dialog */}
      {permissionRoleId && (
        <PermissionAssignment
          roleId={permissionRoleId}
          open={permissionRoleId !== null}
          onOpenChange={(open) => !open && setPermissionRoleId(null)}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deletingRoleId !== null}
        onOpenChange={(open) => !open && setDeletingRoleId(null)}
        onConfirm={() => {
          if (deletingRoleId) {
            deleteMutation.mutate(deletingRoleId);
          }
        }}
        title="Delete Role"
        description="Are you sure you want to delete this role? Users assigned to this role will lose their permissions. This action cannot be undone."
      />
    </div>
  );
}

