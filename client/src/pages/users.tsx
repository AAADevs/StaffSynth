import { useState, useEffect, useCallback } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Plus,
  Edit,
  Trash2,
  User,
  Shield,
  UserCog,
  Mail,
  Key,
} from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RoleManagement } from "@/components/role-management";
import { UserRoleAssignment } from "@/components/user-role-assignment";

// Role definitions with permissions
const ROLES = [
  {
    value: "super_admin",
    label: "Super Admin",
    description: "Full system access, can manage all users and settings",
    color: "destructive",
  },
  {
    value: "admin",
    label: "Admin",
    description: "Can manage employees, attendance, payroll, and most settings",
    color: "default",
  },
  {
    value: "manager",
    label: "Manager",
    description: "Can manage team members, view reports, and approve requests",
    color: "default",
  },
  {
    value: "user",
    label: "User",
    description: "Limited access, can view own data and basic information",
    color: "secondary",
  },
];

// Form schema
const userFormSchema = z.object({
  email: z.string().email("Invalid email address"),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  role: z.string().default("user"), // Can be system role or "custom_role_<id>"
  employeeId: z.coerce.number().optional(),
  customRoleIds: z.array(z.number()).optional(), // For custom roles
});

type UserFormData = z.infer<typeof userFormSchema>;

type User = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  employeeId?: number | null;
  profileImageUrl?: string | null;
  createdAt: string;
  updatedAt: string;
};

export default function Users() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);

  // Fetch current user to check role
  const { data: currentUser } = useQuery<User>({
    queryKey: ["/api/auth/user"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/auth/user");
      if (!res.ok) throw new Error("Failed to fetch current user");
      return await res.json();
    },
  });

  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = normalizedRole === "super_admin";
  const isAdmin = normalizedRole === "admin";
  const hasLegacyAdminAccess = isSuperAdmin || isAdmin;
  const canAssignAdminRoles = isSuperAdmin || isAdmin; // Only Super Admin and Admin can assign admin/super_admin roles

  // Fetch users - let the server handle permission checking
  // The server will check both legacy roles and custom roles
  const { data: users = [], isLoading, error: usersError } = useQuery<User[]>({
    queryKey: ["/api/users"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/users");
      if (!res.ok) {
        if (res.status === 403) {
          throw new Error("You don't have permission to view users");
        }
        throw new Error("Failed to fetch users");
      }
      return await res.json();
    },
    enabled: !!currentUser, // Let the server handle permission check
    retry: false, // Don't retry on 403 errors
  });

  // Determine if user has admin access
  // If they have legacy admin role, they have access immediately
  // Otherwise, check if the users query succeeded (no error means they have access via custom roles)
  // usersError will be undefined if query succeeded, or an Error if it failed
  const hasAdminAccess = hasLegacyAdminAccess || (currentUser && !usersError && !isLoading);

  // Fetch employees for linking
  const { data: employees = [] } = useQuery<any[]>({
    queryKey: ["/api/employees"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employees");
      if (!res.ok) return [];
      return await res.json();
    },
  });

  // Fetch custom roles
  type CustomRole = {
    id: number;
    name: string;
    description?: string;
    isSystem: boolean;
  };

  const { data: customRoles = [] } = useQuery<CustomRole[]>({
    queryKey: ["/api/roles"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/roles");
      if (!res.ok) return [];
      return await res.json();
    },
  });

  const form = useForm<UserFormData>({
    resolver: zodResolver(userFormSchema),
    defaultValues: {
      email: "",
      firstName: "",
      lastName: "",
      role: "user",
      employeeId: undefined,
      customRoleIds: undefined,
    },
  });

  // Reset form when dialog opens for adding a new user
  useEffect(() => {
    if (isDialogOpen && !editingUser) {
      try {
        form.reset({
          email: "",
          firstName: "",
          lastName: "",
          role: "user",
          employeeId: undefined,
        });
      } catch (error) {
        console.error("Error resetting form:", error);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDialogOpen, editingUser?.id]);

  // Create/Update user
  const saveMutation = useMutation({
    mutationFn: async (data: UserFormData) => {
      const url = editingUser ? `/api/users/${editingUser.id}` : "/api/users";
      const method = editingUser ? "PATCH" : "POST";
      
      // Check if a custom role is selected (format: "custom_role_<id>")
      const isCustomRole = data.role?.startsWith("custom_role_");
      const customRoleId = isCustomRole ? parseInt(data.role.replace("custom_role_", "")) : null;
      
      // Client-side validation: Only Super Admin and Admin can assign admin/super_admin roles
      const requestedRole = isCustomRole ? "user" : data.role;
      if ((requestedRole === "admin" || requestedRole === "super_admin") && !canAssignAdminRoles) {
        throw new Error("You don't have permission to assign admin or super_admin roles");
      }
      
      // Prepare user data (use "user" as default role if custom role is selected)
      const userData: any = {
        email: data.email,
        firstName: data.firstName,
        lastName: data.lastName,
        role: requestedRole,
        employeeId: data.employeeId,
      };
      
      // Debug: Log the data being sent
      console.log("Sending user data:", JSON.stringify(userData, null, 2));
      console.log("Request URL:", url, "Method:", method);
      
      const res = await apiRequest(method, url, userData);
      // If we get here, the request was successful
      const savedUser = await res.json();
      
      // Handle custom role assignment
      if (savedUser.id) {
        if (isCustomRole && customRoleId) {
          // Assign custom role
          const roleRes = await apiRequest("PUT", `/api/users/${savedUser.id}/roles`, {
            roleIds: [customRoleId],
          });
          if (!roleRes.ok) {
            console.error("Failed to assign custom role, but user was saved");
          }
        } else {
          // Clear custom roles if system role is selected
          const roleRes = await apiRequest("PUT", `/api/users/${savedUser.id}/roles`, {
            roleIds: [],
          });
          if (!roleRes.ok) {
            console.error("Failed to clear custom roles, but user was saved");
          }
        }
      }
      
      return savedUser;
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      toast({
        title: "Success",
        description: editingUser 
          ? "User updated successfully" 
          : `User created successfully. ${data.invitationSent ? "Invitation email has been sent." : ""}`,
      });
      setIsDialogOpen(false);
      setEditingUser(null);
      form.reset();
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to save user",
        variant: "destructive",
      });
    },
  });

  // Delete user
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/users/${id}`);
      if (!res.ok) {
        const errorText = await res.text();
        let errorMessage = "Failed to delete user";
        try {
          const errorJson = JSON.parse(errorText);
          errorMessage = errorJson.error || errorMessage;
        } catch {
          errorMessage = errorText || errorMessage;
        }
        throw new Error(errorMessage);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      toast({
        title: "Success",
        description: "User deleted successfully",
      });
      setDeletingUserId(null);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete user",
        variant: "destructive",
      });
      setDeletingUserId(null);
    },
  });

  const handleEdit = async (user: User) => {
    setEditingUser(user);
    
    // Fetch user's custom roles
    let selectedRole = user.role as string;
    try {
      const rolesRes = await apiRequest("GET", `/api/users/${user.id}/roles`);
      if (rolesRes.ok) {
        const userRoles = await rolesRes.json();
        if (userRoles && userRoles.length > 0) {
          // If user has custom roles, use the first one
          selectedRole = `custom_role_${userRoles[0].roleId}`;
        }
      }
    } catch (error) {
      console.error("Error fetching user roles:", error);
    }
    
    form.reset({
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: selectedRole,
      employeeId: user.employeeId || undefined,
    });
    setIsDialogOpen(true);
  };

  const handleDelete = (id: string) => {
    setDeletingUserId(id);
  };

  const handleAddUser = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setEditingUser(null);
    setIsDialogOpen(true);
  }, []);

  const onSubmit = (data: UserFormData) => {
    try {
      saveMutation.mutate(data);
    } catch (error: any) {
      console.error("Form submission error:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to submit form",
        variant: "destructive",
      });
    }
  };

  const getRoleBadge = (role: string) => {
    const roleDef = ROLES.find(r => r.value === role) || ROLES[2];
    return (
      <Badge variant={roleDef.color as any}>
        {roleDef.label}
      </Badge>
    );
  };

  if (isLoading) {
    return <div>Loading users...</div>;
  }

  // Check if user has admin access
  const showAdminContent = currentUser && hasAdminAccess;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Users & Roles</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage system users, roles, and permissions
          </p>
        </div>
        {currentUser && (
          <Card className="w-auto">
            <CardContent className="py-3 px-4">
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="text-xs text-muted-foreground">Current User</p>
                  <p className="text-sm font-medium">{currentUser.firstName} {currentUser.lastName}</p>
                </div>
                <div className="h-8 w-px bg-border" />
                <div>
                  <p className="text-xs text-muted-foreground">User ID</p>
                  <p className="text-sm font-mono text-xs">{currentUser.id}</p>
                </div>
                <div className="h-8 w-px bg-border" />
                <div>
                  <p className="text-xs text-muted-foreground mb-1">Role</p>
                  <div>{getRoleBadge(currentUser.role)}</div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {!showAdminContent ? (
        <Card>
          <CardContent className="py-8">
            <div className="text-center text-muted-foreground">
              <Shield className="w-12 h-12 mx-auto mb-4 opacity-50" />
              <p>You don't have permission to access this page.</p>
              <p className="text-sm mt-2">Admin access is required.</p>
            </div>
          </CardContent>
        </Card>
      ) : (

      <Tabs defaultValue="users" className="space-y-6">
        <TabsList>
          <TabsTrigger value="users">Users</TabsTrigger>
          {isSuperAdmin && <TabsTrigger value="roles">Roles & Permissions</TabsTrigger>}
        </TabsList>

        <TabsContent value="users" className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">System Users</h2>
              <p className="text-sm text-muted-foreground">
                Manage user accounts and their access
              </p>
            </div>
            <Button 
              type="button"
              onClick={(e) => handleAddUser(e)}
            >
              <Plus className="w-4 h-4 mr-2" />
              Add User
            </Button>
          </div>

      {/* Users Table */}
      <Card>
        <CardHeader>
          <CardDescription>
            {users.length} user(s) in the system
          </CardDescription>
        </CardHeader>
        <CardContent>
          {users.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No users found. Click "Add User" to create one.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Employee ID</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        <User className="w-4 h-4" />
                        {user.firstName} {user.lastName}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Mail className="w-4 h-4 text-muted-foreground" />
                        {user.email}
                      </div>
                    </TableCell>
                    <TableCell>{getRoleBadge(user.role)}</TableCell>
                    <TableCell>
                      {user.employeeId ? (
                        (() => {
                          const linkedEmployee = employees?.find(emp => emp.id === user.employeeId);
                          return (
                            <span className="text-sm font-mono text-foreground">
                              {linkedEmployee?.employeeId || `#${user.employeeId}`}
                            </span>
                          );
                        })()
                      ) : (
                        <span className="text-sm text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-muted-foreground">
                        {new Date(user.createdAt).toLocaleDateString()}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleEdit(user)}
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDelete(user.id)}
                          disabled={user.id === currentUser?.id}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

          {/* Role Information */}
          <Card>
            <CardHeader>
              <CardTitle>Legacy Role Information</CardTitle>
              <CardDescription>
                Understanding legacy user roles and their access levels. For custom roles, see the Roles & Permissions tab.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {ROLES.map((role) => (
                  <div key={role.value} className="flex items-start gap-4 p-4 border rounded-lg">
                    <div className="flex-shrink-0">
                      <UserCog className="w-5 h-5 text-muted-foreground" />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge variant={role.color as any}>{role.label}</Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">{role.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {isSuperAdmin && (
          <TabsContent value="roles" className="space-y-6">
            <RoleManagement />
          </TabsContent>
        )}
      </Tabs>
      )}

      {/* Add/Edit User Dialog */}
      <Dialog 
        open={isDialogOpen} 
        onOpenChange={(open) => {
          setIsDialogOpen(open);
          if (!open) {
            setEditingUser(null);
            try {
              form.reset({
                email: "",
                firstName: "",
                lastName: "",
                role: "user",
                employeeId: undefined,
              });
            } catch (error) {
              console.error("Error resetting form on dialog close:", error);
            }
          }
        }}
      >
        <DialogContent className="max-w-2xl" onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>
              {editingUser ? "Edit User" : "Add New User"}
            </DialogTitle>
            <DialogDescription>
              {editingUser
                ? "Update user information and role"
                : "Create a new user account with role-based access"}
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="firstName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>First Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="John" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="lastName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Last Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="Doe" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email *</FormLabel>
                    <FormControl>
                      <Input type="email" placeholder="john.doe@example.com" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="role"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Role *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || "user"}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a role" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {/* System Roles */}
                          {ROLES.map((role) => {
                            // Only show super_admin and admin roles if user has admin access
                            if ((role.value === "super_admin" || role.value === "admin") && !canAssignAdminRoles) {
                              return null;
                            }
                            return (
                              <SelectItem key={role.value} value={role.value}>
                                <div className="text-left">
                                  <div className="font-medium">{role.label}</div>
                                  <div className="text-xs text-muted-foreground">
                                    {role.description}
                                  </div>
                                </div>
                              </SelectItem>
                            );
                          })}
                          {/* Custom Roles */}
                          {customRoles.length > 0 && (
                            <>
                              <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
                                Custom Roles
                              </div>
                              {customRoles.map((customRole) => (
                                <SelectItem
                                  key={`custom_role_${customRole.id}`}
                                  value={`custom_role_${customRole.id}`}
                                >
                                  <div className="text-left">
                                    <div className="font-medium">{customRole.name}</div>
                                    {customRole.description && (
                                      <div className="text-xs text-muted-foreground">
                                        {customRole.description}
                                      </div>
                                    )}
                                  </div>
                                </SelectItem>
                              ))}
                            </>
                          )}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="employeeId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Link to Employee (Optional)</FormLabel>
                      <Select
                        onValueChange={(value) => {
                          if (value === "none") {
                            field.onChange(undefined);
                          } else {
                            field.onChange(value ? parseInt(value) : undefined);
                          }
                        }}
                        value={field.value?.toString() || "none"}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select employee" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          {(employees || []).map((emp) => (
                            <SelectItem key={emp.id} value={emp.id.toString()}>
                              {emp.firstName} {emp.lastName} ({emp.employeeId})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        Link this user account to an employee record
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {editingUser && isSuperAdmin && (
                <div className="border-t pt-4">
                  <UserRoleAssignment userId={editingUser.id} />
                </div>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setIsDialogOpen(false);
                    setEditingUser(null);
                    form.reset();
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? "Saving..." : editingUser ? "Update User" : "Create User"}
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deletingUserId !== null}
        onOpenChange={(open) => !open && setDeletingUserId(null)}
        onConfirm={() => {
          if (deletingUserId) {
            deleteMutation.mutate(deletingUserId);
          }
        }}
        title="Delete User"
        description="Are you sure you want to delete this user? This action cannot be undone."
      />
    </div>
  );
}

