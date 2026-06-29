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
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Textarea } from "@/components/ui/textarea";
import { usePermissions } from "@/hooks/usePermissions";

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
  employeeId: z.string().optional(),
});

type UserFormData = z.infer<typeof userFormSchema>;

type InvitationStatus = "requested" | "accepted" | "declined" | null;

type User = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  // Whether the user account is active (can sign in and use the system)
  isActive?: boolean;
  employeeId?: string | null;
  profileImageUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  invitationStatus?: InvitationStatus;
  invitationLink?: string | null;
  invitationExpiresAt?: string | null;
};

// Cooldown Dialog Component with Timer
function InvitationCooldownDialog({
  open,
  onOpenChange,
  initialSeconds,
  expiresAt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSeconds: number;
  expiresAt: string | null;
}) {
  const [remainingSeconds, setRemainingSeconds] = useState(initialSeconds);

  useEffect(() => {
    if (!open) return;

    // Calculate remaining time from expiresAt if available, otherwise use initialSeconds
    const calculateRemaining = () => {
      if (expiresAt) {
        const now = new Date().getTime();
        const expires = new Date(expiresAt).getTime();
        const diff = Math.max(0, Math.ceil((expires - now) / 1000));
        return diff;
      }
      return initialSeconds;
    };

    // Set initial value
    const initial = calculateRemaining();
    setRemainingSeconds(initial);
    
    if (initial === 0) {
      onOpenChange(false);
      return;
    }

    // Update every second
    const interval = setInterval(() => {
      const remaining = calculateRemaining();
      setRemainingSeconds(remaining);
      if (remaining === 0) {
        clearInterval(interval);
        onOpenChange(false);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [open, expiresAt, initialSeconds, onOpenChange]);

  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const formattedTime = `${minutes}:${seconds.toString().padStart(2, '0')}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cannot Generate New Link</DialogTitle>
          <DialogDescription>
            You cannot create a new invitation link until the current one expires.
          </DialogDescription>
        </DialogHeader>
        <div className="py-6">
          <div className="text-center space-y-4">
            <div className="text-4xl font-mono font-bold text-primary">
              {formattedTime}
            </div>
            <p className="text-sm text-muted-foreground">
              Please wait {minutes} minute{minutes !== 1 ? 's' : ''} and {seconds} second{seconds !== 1 ? 's' : ''} before generating a new link.
            </p>
          </div>
        </div>
        <div className="flex justify-end">
          <Button onClick={() => onOpenChange(false)}>Close</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Main Users Page Component
export default function UsersPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [cooldownDialog, setCooldownDialog] = useState<{
    open: boolean;
    remainingSeconds: number;
    expiresAt: string | null;
  }>({
    open: false,
    remainingSeconds: 0,
    expiresAt: null,
  });
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);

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
  const isManager = normalizedRole === "manager";
  const {
    hasPermission,
    hasAnyPermission,
  } = usePermissions();
  const canViewUsers = hasPermission("users", "view");
  const canCreateUsers = hasPermission("users", "create");
  const canEditUsers = hasPermission("users", "edit");
  const canManageRoles = hasAnyPermission(["roles:view", "roles:create", "roles:edit", "roles:delete", "permissions:view", "permissions:edit"]);
  const canAssignAdminRoles = isSuperAdmin; // Only Super Admin can assign admin/super_admin roles
  
  // Check if company has super admin (if not, all users can delete their accounts)
  const { data: canDeleteAccountData } = useQuery<{ canDelete: boolean; reason: string }>({
    queryKey: ["/api/user/can-delete-account"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/user/can-delete-account");
      if (!res.ok) {
        return { canDelete: false, reason: "" };
      }
      return await res.json();
    },
    retry: false,
  });
  
  // Users can delete accounts if: (1) they're admin/super admin, OR (2) company has no super admin
  const canDeleteUsers = hasPermission("users", "delete") || (canDeleteAccountData?.canDelete === true);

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
  const hasAdminAccess = canViewUsers || canManageRoles || (currentUser && !usersError && !isLoading);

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
    id: string;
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
      const customRoleId = isCustomRole ? data.role.replace("custom_role_", "") : null;
      
      // Client-side validation: Only Super Admin can assign admin/super_admin roles
      const requestedRole = isCustomRole ? "user" : data.role;
      if ((requestedRole === "admin" || requestedRole === "super_admin") && !canAssignAdminRoles) {
        throw new Error("You don't have permission to assign admin or super_admin roles. Only Super Admin can assign these roles.");
      }
      
      // Manager can only assign manager or user roles
      if (isManager && requestedRole !== "manager" && requestedRole !== "user" && !isCustomRole) {
        throw new Error("Manager can only assign Manager or User roles.");
      }
      
      // Prepare user data (use "user" as default role if custom role is selected)
      const userData: any = {
        email: data.email,
        firstName: data.firstName,
        lastName: data.lastName,
        role: requestedRole,
        employeeId: data.employeeId || null,
      };
      
      const res = await apiRequest(method, url, userData);
      if (!res.ok) {
        // Extract error message from response
        let errorMessage = "Failed to save user";
        try {
          const errorData = await res.json();
          errorMessage = errorData.error || errorData.message || errorMessage;
        } catch {
          const errorText = await res.text();
          errorMessage = errorText || errorMessage;
        }
        throw new Error(errorMessage);
      }
      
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
      const saveDescription = editingUser
        ? "User updated successfully"
        : data.alreadyExisted
          ? `Existing user found. Role and employee link updated successfully. ${data.invitationSent ? "Invitation email has been sent." : ""}`
          : `User created successfully. ${data.invitationSent ? "Invitation email has been sent." : ""}`;

      toast({
        title: "Success",
        description: saveDescription,
      });
      setIsDialogOpen(false);
      setEditingUser(null);
      form.reset();
    },
    onError: (error: any) => {
      // Extract error message - handle both Error objects and string messages
      let errorMessage = "Failed to save user";
      if (error instanceof Error) {
        errorMessage = error.message;
      } else if (typeof error === "string") {
        errorMessage = error;
      } else if (error?.message) {
        errorMessage = error.message;
      }
      
      // Clean up error message (remove status code prefix if present)
      errorMessage = errorMessage.replace(/^\d+:\s*/, "");
      
      toast({
        title: "Error",
        description: errorMessage,
        variant: "destructive",
      });
      
      // Don't close dialog on error - let user fix and retry
    },
  });

  // Delete user
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      // If deleting own account and super admin is removed, use delete-own-account endpoint
      const isDeletingSelf = id === currentUser?.id;
      const shouldUseOwnAccountEndpoint = isDeletingSelf && canDeleteAccountData?.canDelete === true;
      
      if (shouldUseOwnAccountEndpoint) {
        const res = await apiRequest("DELETE", "/api/user/delete-own-account");
        if (!res.ok) {
          const errorText = await res.text();
          let errorMessage = "Failed to delete account";
          try {
            const errorJson = JSON.parse(errorText);
            errorMessage = errorJson.error || errorMessage;
          } catch {
            errorMessage = errorText || errorMessage;
          }
          throw new Error(errorMessage);
        }
        return await res.json();
      } else {
        // Regular delete (admin deleting other users)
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
      }
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user/can-delete-account"] });
      toast({
        title: "Success",
        description: data?.message || "User deleted successfully",
      });
      setDeletingUserId(null);
      
      // If user deleted their own account, redirect to home
      if (data?.message?.includes("logged out")) {
        setTimeout(() => {
          window.location.href = "/";
        }, 2000);
      }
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

  // Enable / disable user
  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const res = await apiRequest("PATCH", `/api/users/${id}`, { isActive });
      if (!res.ok) {
        const errorText = await res.text();
        let errorMessage = "Failed to update user status";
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
    onMutate: ({ id }) => {
      setTogglingUserId(id);
    },
    onSettled: () => {
      setTogglingUserId(null);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      toast({
        title: "User status updated",
        description: "User has been enabled/disabled successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to update user status",
        variant: "destructive",
      });
    },
  });

  const handleToggleStatus = (userId: string, isActive: boolean) => {
    toggleStatusMutation.mutate({
      id: userId,
      isActive: !isActive,
    });
  };

  const handleEdit = async (user: User) => {
    // Manager cannot edit Admin or Super Admin users
    const userRole = user.role?.toLowerCase().replace(/[\s-]/g, "_");
    if (isManager && (userRole === "admin" || userRole === "super_admin")) {
      toast({
        title: "Permission Denied",
        description: "Manager cannot edit Admin or Super Admin users",
        variant: "destructive",
      });
      return;
    }
    
    setEditingUser(user);
    
    // Fetch user's custom roles
    let selectedRole = user.role as string;
    try {
      const rolesRes = await apiRequest("GET", `/api/users/${user.id}/roles`);
      if (rolesRes.ok) {
        const userRoles = await rolesRes.json();
        if (userRoles && userRoles.length > 0) {
          // If user has custom roles, use the first one
          const customRole = userRoles.find((role: any) => role.isSystemRole === false);
          if (customRole?.id) {
            selectedRole = `custom_role_${customRole.id}`;
          }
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
    
    // Liquid-button styles for each role
    if (role === "super_admin") {
      // Red liquid-button style for Super Admin
      return (
        <div className="relative h-[28px] overflow-hidden rounded-full bg-transparent shadow-[inset_0_0_10px_rgba(239,68,68,0.1)]">
          <div 
            className="absolute inset-0 rounded-full"
            style={{
              padding: '1px',
              background: 'linear-gradient(-45deg, rgba(239,68,68,0.4) 0%, rgba(239,68,68,0.15) 25%, rgba(239,68,68,0.05) 50%, rgba(239,68,68,0.15) 75%, rgba(239,68,68,0.4) 100%)',
              WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              maskComposite: 'exclude',
              pointerEvents: 'none'
            }}
          />
          <div className="absolute inset-0 bg-[rgba(239,68,68,0.2)] blur-lg opacity-[0.857] rounded-full" />
          <div className="relative bg-[rgba(239,68,68,0.15)] flex items-center justify-center px-[15px] h-full rounded-full whitespace-nowrap z-10">
            <p className="text-[12px] leading-[16px] text-[#fca5a5]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {roleDef.label}
            </p>
          </div>
        </div>
      );
    } else if (role === "admin") {
      // Blue liquid-button style for Admin
      return (
        <div className="relative h-[28px] overflow-hidden rounded-full bg-transparent shadow-[inset_0_0_10px_rgba(47,140,255,0.1)]">
          <div 
            className="absolute inset-0 rounded-full"
            style={{
              padding: '1px',
              background: 'linear-gradient(-45deg, rgba(47,140,255,0.4) 0%, rgba(47,140,255,0.15) 25%, rgba(47,140,255,0.05) 50%, rgba(47,140,255,0.15) 75%, rgba(47,140,255,0.4) 100%)',
              WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              maskComposite: 'exclude',
              pointerEvents: 'none'
            }}
          />
          <div className="absolute inset-0 bg-[rgba(47,140,255,0.2)] blur-lg opacity-[0.857] rounded-full" />
          <div className="relative bg-[rgba(47,140,255,0.15)] flex items-center justify-center px-[15px] h-full rounded-full whitespace-nowrap z-10">
            <p className="text-[12px] leading-[16px] text-[#76b4ff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {roleDef.label}
            </p>
          </div>
        </div>
      );
    } else if (role === "manager") {
      // Green liquid-button style for Manager
      return (
        <div className="relative h-[28px] overflow-hidden rounded-full bg-transparent shadow-[inset_0_0_10px_rgba(34,197,94,0.1)]">
          <div 
            className="absolute inset-0 rounded-full"
            style={{
              padding: '1px',
              background: 'linear-gradient(-45deg, rgba(34,197,94,0.4) 0%, rgba(34,197,94,0.15) 25%, rgba(34,197,94,0.05) 50%, rgba(34,197,94,0.15) 75%, rgba(34,197,94,0.4) 100%)',
              WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              maskComposite: 'exclude',
              pointerEvents: 'none'
            }}
          />
          <div className="absolute inset-0 bg-[rgba(34,197,94,0.2)] blur-lg opacity-[0.857] rounded-full" />
          <div className="relative bg-[rgba(34,197,94,0.15)] flex items-center justify-center px-[15px] h-full rounded-full whitespace-nowrap z-10">
            <p className="text-[12px] leading-[16px] text-[#86efac]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {roleDef.label}
            </p>
          </div>
        </div>
      );
    } else if (role === "user") {
      // Grey liquid-button style for User
      return (
        <div className="relative h-[28px] overflow-hidden rounded-full bg-transparent shadow-[inset_0_0_10px_rgba(156,163,175,0.1)]">
          <div 
            className="absolute inset-0 rounded-full"
            style={{
              padding: '1px',
              background: 'linear-gradient(-45deg, rgba(156,163,175,0.4) 0%, rgba(156,163,175,0.15) 25%, rgba(156,163,175,0.05) 50%, rgba(156,163,175,0.15) 75%, rgba(156,163,175,0.4) 100%)',
              WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              maskComposite: 'exclude',
              pointerEvents: 'none'
            }}
          />
          <div className="absolute inset-0 bg-[rgba(156,163,175,0.2)] blur-lg opacity-[0.857] rounded-full" />
          <div className="relative bg-[rgba(156,163,175,0.15)] flex items-center justify-center px-[15px] h-full rounded-full whitespace-nowrap z-10">
            <p className="text-[12px] leading-[16px] text-[#d1d5db]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {roleDef.label}
            </p>
          </div>
        </div>
      );
    }
    
    // Fallback to default badge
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
    <div className="relative w-full max-w-none" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Main Container */}
      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px] py-[25px]">
        {/* Background blur effects */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[-179px] rounded-full w-[461px] h-[461px] top-[116px]"></div>
        
        {/* Header Section */}
        <div className="relative mb-6">
          <h2 className="text-[16px] leading-[24px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            User Management
          </h2>
        </div>

        <div className="space-y-6 relative">
        <div className="flex items-start justify-end">
        {currentUser && (
          <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-4">
              <div className="flex items-center gap-3">
                <div className="text-right">
                <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Current User</p>
                <p className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{currentUser?.firstName} {currentUser?.lastName}</p>
                </div>
              <div className="h-8 w-px bg-[rgba(38,52,83,0.5)]" />
                <div>
                <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>User ID</p>
                <p className="text-sm font-mono text-xs text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{currentUser?.id}</p>
                </div>
              <div className="h-8 w-px bg-[rgba(38,52,83,0.5)]" />
                <div>
                <p className="text-xs text-[#c3c8d9] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>Role</p>
                  <div>{getRoleBadge(currentUser?.role || "user")}</div>
                </div>
              </div>
          </div>
        )}
        </div>
        {!showAdminContent ? (
        <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-8">
          <div className="text-center">
            <Shield className="w-12 h-12 mx-auto mb-4 text-[#c3c8d9] opacity-50" />
            <p className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>You don't have permission to access this page.</p>
            <p className="text-sm mt-2 text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Admin access is required.</p>
            </div>
        </div>
      ) : (

      <Tabs defaultValue={canViewUsers ? "users" : "roles"} className="space-y-6">
        <TabsList className="bg-[rgba(14,22,42,0.6)]">
          {canViewUsers && (
            <TabsTrigger
              value="users"
              className="text-[#c3c8d9] data-[state=active]:text-[#f9faff] data-[state=active]:bg-[rgba(178,76,255,0.1)]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Users
            </TabsTrigger>
          )}
          {canManageRoles && (
            <TabsTrigger 
              value="roles"
              className="text-[#c3c8d9] data-[state=active]:text-[#f9faff] data-[state=active]:bg-[rgba(178,76,255,0.1)]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Roles & Permissions
            </TabsTrigger>
          )}
        </TabsList>

        {canViewUsers && (
        <TabsContent value="users" className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>System Users</h2>
              <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Manage user accounts and their access
              </p>
            </div>
            {canCreateUsers && (
              <PurpleLiquidButton
                type="button"
                onClick={(e) => handleAddUser(e)}
                icon={Plus}
              >
                Add User
              </PurpleLiquidButton>
            )}
          </div>

      {/* Users Table */}
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="mb-4">
          <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            {users.length} user(s) in the system
          </p>
        </div>
        <div>
          {users.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No users found. Click "Add User" to create one.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                  <TableRow className="border-[rgba(38,52,83,0.5)] hover:bg-[rgba(14,22,42,0.8)]">
                    <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Name</TableHead>
                    <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Email</TableHead>
                    <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Role</TableHead>
                    <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee ID</TableHead>
                    <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Invitation</TableHead>
                    <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Invitation Status</TableHead>
                    <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Status</TableHead>
                    <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Created</TableHead>
                    <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                  {users.map((user, index) => {
                    const isCurrentlyActive = user.isActive ?? true;
                    return (
                    <TableRow key={user.id} className={`border-[rgba(38,52,83,0.5)] ${index % 2 === 1 ? 'bg-[rgba(8,13,31,0.3)]' : ''} hover:bg-[rgba(14,22,42,0.8)]`}>
                      <TableCell className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        <div className="flex items-center gap-2">
                          <User className="w-7 h-7 text-[#b24cff]" />
                          {user.firstName} {user.lastName}
                        </div>
                      </TableCell>
                      <TableCell className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      <div className="flex items-center gap-2">
                          <Mail className="w-4 h-4 text-[#c3c8d9]" />
                        {user.email}
                      </div>
                    </TableCell>
                    <TableCell>{getRoleBadge(user.role)}</TableCell>
                      <TableCell className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {user.employeeId ? (
                        (() => {
                          const linkedEmployee = employees?.find(emp => emp.id === user.employeeId);
                          return (
                              <span className="text-sm font-mono">
                              {linkedEmployee?.employeeId || `#${user.employeeId}`}
                            </span>
                          );
                        })()
                      ) : (
                          <span className="text-sm text-[#c3c8d9]">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {(() => {
                        const userRole = user.role?.toLowerCase().replace(/[\s-]/g, "_");
                        const isTargetSuperAdmin = userRole === "super_admin";
                        
                        // Super Admin doesn't need invitation links
                        if (isTargetSuperAdmin) {
                          return <span className="text-xs text-muted-foreground">—</span>;
                        }
                        
                        // Admin cannot generate invitation links for Super Admin
                        const canGenerateLink = canEditUsers && !(isAdmin && isTargetSuperAdmin);
                        
                        if (!canGenerateLink) {
                          return <span className="text-xs text-muted-foreground">—</span>;
                        }
                        
                        // If invitation is accepted, don't show generate link button
                        if (user.invitationStatus === "accepted") {
                          return <span className="text-xs text-muted-foreground">—</span>;
                        }
                        
                        // Show invitation link if it exists (pending or declined state)
                        if (user.invitationLink) {
                          return (
                            <div className="flex items-center gap-2 max-w-[220px]">
                              <span className="text-xs text-muted-foreground truncate">
                                {user.invitationLink}
                              </span>
                              <Button
                                size="icon"
                                variant="outline"
                                className="h-7 w-7 bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(user.invitationLink || "");
                                    toast({
                                      title: "Link copied",
                                      description: "Invitation link copied to clipboard",
                                    });
                                  } catch (err) {
                                    console.error("Failed to copy link:", err);
                                    toast({
                                      title: "Copy failed",
                                      description: "Unable to copy invitation link",
                                      variant: "destructive",
                                    });
                                  }
                                }}
                              >
                                <Key className="w-3 h-3" />
                              </Button>
                            </div>
                          );
                        } else {
                          // Show generate link button only for pending, declined, or no invitation status
                          return (
                            <Button
                              size="sm"
                              variant="outline"
                              className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                              onClick={async () => {
                                try {
                                  const res = await apiRequest("POST", `/api/users/${user.id}/invite`);
                                  if (!res.ok) {
                                    const errorData = await res.json().catch(() => ({ message: "Failed to generate invitation" }));
                                    
                                    // Check if it's a cooldown error (429 status)
                                    if (res.status === 429 && errorData.remainingSeconds) {
                                      setCooldownDialog({
                                        open: true,
                                        remainingSeconds: errorData.remainingSeconds,
                                        expiresAt: errorData.expiresAt,
                                      });
                                      return;
                                    }
                                    
                                    throw new Error(errorData.message || errorData.error || "Failed to generate invitation");
                                  }
                                  await queryClient.invalidateQueries({ queryKey: ["/api/users"] });
                                  toast({
                                    title: "Invitation generated",
                                    description: "Invitation link has been created and email sent. Link expires in 30 minutes.",
                                  });
                                } catch (err: any) {
                                  console.error("Error generating invitation:", err);
                                  toast({
                                    title: "Error",
                                    description: err.message || "Failed to generate invitation",
                                    variant: "destructive",
                                  });
                                }
                              }}
                            >
                              Generate Link
                            </Button>
                          );
                        }
                      })()}
                    </TableCell>
                    <TableCell>
                      {(() => {
                        const userRole = user.role?.toLowerCase().replace(/[\s-]/g, "_");
                        const isTargetSuperAdmin = userRole === "super_admin";
                        
                        // Super Admin only shows Owner badge, no invitation status
                        if (isTargetSuperAdmin) {
                          return (
                            <Badge className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] text-xs font-medium h-[20px] px-2.5 py-0.5" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                              Owner
                            </Badge>
                          );
                        }
                        
                        // Regular users show invitation status
                        if (user.invitationStatus) {
                          if (user.invitationStatus === "accepted") {
                            return (
                              <Badge className="bg-[rgba(34,197,94,0.2)] text-[#22c55e] border border-[rgba(34,197,94,0.3)] text-xs capitalize h-[20px] px-2.5 py-0.5" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                                Accepted
                              </Badge>
                            );
                          } else if (user.invitationStatus === "declined") {
                            return (
                              <Badge className="bg-[rgba(255,62,122,0.2)] text-[#ff3e7a] border border-[rgba(255,62,122,0.3)] text-xs capitalize h-[20px] px-2.5 py-0.5" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                                Declined
                              </Badge>
                            );
                          } else {
                            return (
                              <Badge className="bg-[rgba(255,62,122,0.2)] text-[#ff3e7a] border border-[rgba(255,62,122,0.3)] text-xs capitalize h-[20px] px-2.5 py-0.5 leading-none" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500, lineHeight: '1' }}>
                                Pending
                              </Badge>
                            );
                          }
                        } else {
                          return <span className="text-xs text-[#c3c8d9]">—</span>;
                        }
                      })()}
                    </TableCell>
                    <TableCell>
                      {user.role === "super_admin" ? (
                        <Badge className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] text-xs h-[20px] px-2.5 py-0.5" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                          Active
                        </Badge>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={togglingUserId === user.id || !canEditUsers}
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] text-xs h-[20px] min-h-[20px] max-h-[20px] px-2.5 py-0.5 rounded-md leading-none"
                          style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500, lineHeight: '1', height: '20px', minHeight: '20px', maxHeight: '20px' }}
                          onClick={() => handleToggleStatus(user.id, isCurrentlyActive)}
                        >
                          {togglingUserId === user.id
                            ? "Updating..."
                            : isCurrentlyActive
                            ? "Disable"
                            : "Enable"}
                        </Button>
                      )}
                    </TableCell>
                    <TableCell className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      <span className="text-sm">
                        {new Date(user.createdAt).toLocaleDateString()}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {/* Hide edit/delete for Super Admin when viewed by non-Super-Admin */}
                        {!(user.role === "super_admin" && !isSuperAdmin) && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                              onClick={() => handleEdit(user)}
                              disabled={!canEditUsers}
                            >
                              <Edit className="w-4 h-4" />
                            </Button>
                            {canDeleteUsers && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(239,68,68,0.2)] hover:border-[rgba(239,68,68,0.5)]"
                                onClick={() => handleDelete(user.id)}
                                disabled={
                                  // Disable if: (1) deleting self and super admin exists, OR (2) deleting super admin as non-super-admin
                                  (user.id === currentUser?.id && canDeleteAccountData?.canDelete !== true) ||
                                  (user.role?.toLowerCase().replace(/[\s-]/g, "_") === "super_admin" && !isSuperAdmin)
                                }
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )})}
              </TableBody>
            </Table>
            </div>
          )}
        </div>
      </div>
        
        {/* Role Information */}
        <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
          <div className="mb-4">
            <h3 className="text-lg font-semibold text-[#f9faff] mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>Legacy Role Information</h3>
            <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Understanding legacy user roles and their access levels. For custom roles, see the Roles & Permissions tab.
            </p>
          </div>
          <div className="space-y-4">
            {ROLES.map((role) => (
              <div key={role.value} className="flex items-start gap-4 p-4 border border-[rgba(38,52,83,0.5)] rounded-lg bg-[rgba(8,13,31,0.3)]">
                <div className="flex-shrink-0">
                  <UserCog className="w-5 h-5 text-[#c3c8d9]" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    {getRoleBadge(role.value)}
                  </div>
                  <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{role.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        </TabsContent>
        )}

        {canManageRoles && (
          <TabsContent value="roles" className="space-y-6">
            <RoleManagement />
          </TabsContent>
        )}
      </Tabs>
        )}
        </div>
        </div>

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
        <DialogContent className="max-w-2xl bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]" onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {editingUser ? "Edit User" : "Add New User"}
            </DialogTitle>
            <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>First Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="John" {...field} className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]" style={{ fontFamily: "'Aeonik', sans-serif" }} />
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Last Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="Doe" {...field} className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]" style={{ fontFamily: "'Aeonik', sans-serif" }} />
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
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Email *</FormLabel>
                    <FormControl>
                      <Input type="email" placeholder="john.doe@example.com" {...field} className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]" style={{ fontFamily: "'Aeonik', sans-serif" }} />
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Role *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || "user"}>
                        <FormControl>
                          <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            <SelectValue placeholder="Select a role" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                          {/* System Roles */}
                          {ROLES.map((role) => {
                            // Only show super_admin and admin roles if user has admin access
                            if ((role.value === "super_admin" || role.value === "admin") && !canAssignAdminRoles) {
                              return null;
                            }
                            // Manager can only see manager and user roles
                            if (isManager && (role.value === "admin" || role.value === "super_admin")) {
                              return null;
                            }
                            return (
                              <SelectItem key={role.value} value={role.value} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                <div className="text-left">
                                  <div className="font-medium">{role.label}</div>
                                  <div className="text-xs text-[#c3c8d9]">
                                    {role.description}
                                  </div>
                                </div>
                              </SelectItem>
                            );
                          })}
                          {/* Custom Roles */}
                          {customRoles.length > 0 && (
                            <>
                              <div className="px-2 py-1.5 text-xs font-semibold text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                Custom Roles
                              </div>
                              {customRoles.map((customRole) => (
                                <SelectItem
                                  key={`custom_role_${customRole.id}`}
                                  value={`custom_role_${customRole.id}`}
                                  className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                                >
                                  <div className="text-left">
                                    <div className="font-medium">{customRole.name}</div>
                                    {customRole.description && (
                                      <div className="text-xs text-[#c3c8d9]">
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Link to Employee (Optional)</FormLabel>
                      <Select
                        onValueChange={(value) => {
                          if (value === "none") {
                            field.onChange(undefined);
                          } else {
                            field.onChange(value || undefined);
                          }
                        }}
                        value={field.value || "none"}
                      >
                        <FormControl>
                          <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            <SelectValue placeholder="Select employee" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                          <SelectItem value="none" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>None</SelectItem>
                          {(employees || []).map((emp) => (
                            <SelectItem key={emp.id} value={emp.id.toString()} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              {emp.firstName} {emp.lastName} ({emp.employeeId})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Link this user account to an employee record
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {editingUser && canEditUsers && (
                <div className="border-t border-[rgba(38,52,83,0.5)] pt-4">
                  <UserRoleAssignment userId={editingUser?.id || ""} />
                </div>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[36px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  onClick={() => {
                    setIsDialogOpen(false);
                    setEditingUser(null);
                    form.reset();
                  }}
                >
                  Cancel
                </Button>
                <PurpleLiquidButton type="submit" disabled={saveMutation.isPending} height={36}>
                  {saveMutation.isPending ? "Saving..." : editingUser ? "Update User" : "Create User"}
                </PurpleLiquidButton>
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

        {/* Cooldown Dialog */}
        <InvitationCooldownDialog
          open={cooldownDialog.open}
          onOpenChange={(open) => setCooldownDialog({ ...cooldownDialog, open })}
          initialSeconds={cooldownDialog.remainingSeconds}
          expiresAt={cooldownDialog.expiresAt}
        />

        <AI />
    </div>
  );
}

const AI = () => {
const [prompt, setPrompt] = useState("fix /api/attendance endpoint and use rawattendance logs instead attendance_days")
  const handleUpdate = async () => {

    const res = await apiRequest("GET", "/api/ai");
    
    console.log({res})

  }
  

    const status = async () => {

    const res = await apiRequest("GET", `/api/ai/status?sessionId=${"4384915676880734204"}`);
    
    console.log({res:res.body})
    }

  return (
    <div>
    <h1>this is for ai</h1>
    <Textarea
    value={prompt}
    onChange={(e) => setPrompt(e.target.value)}
    />
    <br/>
    {/* <Button onClick={handleUpdate} >Submit</Button> */}
    <br/>
    <Button onClick={status} >status</Button>
    </div>
  )
}