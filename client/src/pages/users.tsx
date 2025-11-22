import { useState, useEffect } from "react";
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
    value: "user",
    label: "User",
    description: "Limited access, can view own data and basic information",
    color: "secondary",
  },
];

// Form schema
const userFormSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().refine((val) => val === "" || val.length >= 6, {
    message: "Password must be at least 6 characters",
  }),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  role: z.enum(["super_admin", "admin", "user"]).default("user"),
  employeeId: z.coerce.number().optional(),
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
  const hasAdminAccess = normalizedRole === "admin" || normalizedRole === "super_admin";

  // Fetch users
  const { data: users = [], isLoading } = useQuery<User[]>({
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
    enabled: !!currentUser && hasAdminAccess,
  });

  // Fetch employees for linking
  const { data: employees = [] } = useQuery<any[]>({
    queryKey: ["/api/employees"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employees");
      if (!res.ok) return [];
      return await res.json();
    },
  });

  const form = useForm<UserFormData>({
    resolver: zodResolver(userFormSchema),
    defaultValues: {
      email: "",
      password: "",
      firstName: "",
      lastName: "",
      role: "user",
      employeeId: undefined,
    },
  });

  // Debug: Log dialog state changes
  useEffect(() => {
    console.log("Dialog state changed - isDialogOpen:", isDialogOpen, "editingUser:", editingUser);
  }, [isDialogOpen, editingUser]);

  // Reset form when dialog opens for adding a new user
  useEffect(() => {
    if (isDialogOpen && !editingUser) {
      form.reset({
        email: "",
        password: "",
        firstName: "",
        lastName: "",
        role: "user",
        employeeId: undefined,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDialogOpen, editingUser?.id]);

  // Create/Update user
  const saveMutation = useMutation({
    mutationFn: async (data: UserFormData) => {
      const url = editingUser ? `/api/users/${editingUser.id}` : "/api/users";
      const method = editingUser ? "PATCH" : "POST";
      
      // Remove password if empty for updates
      const cleanedData: any = { ...data };
      if (editingUser && (!cleanedData.password || cleanedData.password === '')) {
        delete cleanedData.password;
      }
      
      const res = await apiRequest(method, url, cleanedData);
      if (!res.ok) {
        const errorText = await res.text();
        let errorMessage = "Failed to save user";
        try {
          const errorJson = JSON.parse(errorText);
          errorMessage = errorJson.error || errorMessage;
        } catch {
          errorMessage = errorText || errorMessage;
        }
        throw new Error(errorMessage);
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      toast({
        title: "Success",
        description: editingUser ? "User updated successfully" : "User created successfully",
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

  const handleEdit = (user: User) => {
    setEditingUser(user);
    form.reset({
      email: user.email,
      password: "", // Don't populate password
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role as "super_admin" | "admin" | "user",
      employeeId: user.employeeId || undefined,
    });
    setIsDialogOpen(true);
  };

  const handleDelete = (id: string) => {
    setDeletingUserId(id);
  };

  const handleAddUser = () => {
    console.log("handleAddUser called");
    setEditingUser(null);
    form.reset({
      email: "",
      password: "",
      firstName: "",
      lastName: "",
      role: "user",
      employeeId: undefined,
    });
    setIsDialogOpen(true);
    console.log("Dialog should be open, isDialogOpen:", true);
  };

  const onSubmit = (data: UserFormData) => {
    try {
      // Validate password for new users
      if (!editingUser && (!data.password || data.password.length < 6)) {
        toast({
          title: "Validation Error",
          description: "Password is required and must be at least 6 characters",
          variant: "destructive",
        });
        return;
      }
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

  const isSuperAdmin = currentUser?.role === "super_admin";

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
              onClick={handleAddUser}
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
                        <span className="text-sm text-muted-foreground">
                          #{user.employeeId}
                        </span>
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
      <Dialog open={isDialogOpen} onOpenChange={(open) => {
        setIsDialogOpen(open);
        if (!open) {
          setEditingUser(null);
          form.reset({
            email: "",
            password: "",
            firstName: "",
            lastName: "",
            role: "user",
            employeeId: undefined,
          });
        }
      }}>
        <DialogContent className="max-w-2xl">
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

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Password {editingUser ? "(leave empty to keep current)" : "*"}
                    </FormLabel>
                    <FormControl>
                      <Input type="password" placeholder="••••••••" {...field} />
                    </FormControl>
                    <FormDescription>
                      {editingUser
                        ? "Leave empty to keep the current password"
                        : "Minimum 6 characters"}
                    </FormDescription>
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
                          {ROLES.map((role) => (
                            <SelectItem key={role.value} value={role.value}>
                              <div>
                                <div className="font-medium">{role.label}</div>
                                <div className="text-xs text-muted-foreground">
                                  {role.description}
                                </div>
                              </div>
                            </SelectItem>
                          ))}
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
                        onValueChange={(value) => field.onChange(value ? parseInt(value) : undefined)}
                        value={field.value?.toString() || ""}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select employee" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="">None</SelectItem>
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

