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
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DollarSign, Trash2, AlertTriangle, BarChart3, UserX, Shield, Clock, Calendar, Plus, Edit, CalendarDays, Palmtree, Pencil, Users } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { format } from "date-fns";

type CurrentUser = {
  id: string;
  role: string;
};

// Base schema without timezone (for non-Super Admin users)
const baseFormSchema = z.object({
  defaultCurrency: z.string().min(1, "Currency is required"),
  dashboardComparisonPeriod: z.enum(["today", "yesterday", "past_week", "past_month"]).default("yesterday"),
});

// Full schema with timezone and working days policy (for Super Admin only)
const formSchemaWithTimezone = baseFormSchema.extend({
  timezone: z.string().min(1, "Timezone is required"),
  workingDays: z.object({
    monday: z.boolean(),
    tuesday: z.boolean(),
    wednesday: z.boolean(),
    thursday: z.boolean(),
    friday: z.boolean(),
    saturday: z.boolean(),
    sunday: z.boolean(),
  }).refine(
    (days) => Object.values(days).some(day => day === true),
    { message: "At least one working day must be selected" }
  ),
  defaultShiftStartTime: z.string().regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format. Use HH:MM"),
  defaultShiftEndTime: z.string().regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format. Use HH:MM"),
});

type FormSchema = typeof baseFormSchema | typeof formSchemaWithTimezone;

type FormData = z.infer<typeof baseFormSchema> | z.infer<typeof formSchemaWithTimezone>;

const CURRENCIES = [
  { value: "PKR", label: "PKR - Pakistani Rupee" },
  { value: "USD", label: "USD - US Dollar" },
  { value: "AED", label: "AED - UAE Dirham" },
  { value: "EUR", label: "EUR - Euro" },
  { value: "GBP", label: "GBP - British Pound" },
  { value: "SAR", label: "SAR - Saudi Riyal" },
  { value: "INR", label: "INR - Indian Rupee" },
];

type CompanySettings = {
  id?: number;
  companyName?: string;
  defaultCurrency?: string;
  [key: string]: any;
};

// Holiday form schema
const holidayFormSchema = z.object({
  name: z.string().min(1, "Holiday name is required"),
  date: z.string().min(1, "Date is required"),
  isRecurring: z.boolean().default(false),
});

type HolidayFormData = z.infer<typeof holidayFormSchema>;

type CompanyHoliday = {
  id: number;
  companyId: string;
  name: string;
  date: string; // ISO date string
  isRecurring: boolean;
  createdAt: string;
};

type OnlineUsersSnapshot = {
  thresholdMinutes: number;
  totalActiveUsers: number;
  onlineUsers: number;
  onlineWithEmployeeProfile: number;
  users: Array<{
    id: string;
    email: string;
    name: string;
    role: string | null;
    employeeId: string | null;
    employeeCode: string | null;
    employeeName: string | null;
    lastActiveAt: string | null;
  }>;
};

function formatRoleLabel(role: string | null) {
  if (!role) return "No role";
  return role
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function SystemSettings() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingData, setPendingData] = useState<FormData | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showDeleteSuperAdminConfirm, setShowDeleteSuperAdminConfirm] = useState(false);
  
  // Company Holidays state
  const [showHolidayModal, setShowHolidayModal] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState<any>(null);

  // Fetch current user to determine role-based access
  const { data: currentUser } = useQuery<CurrentUser | null>({
    queryKey: ["/api/auth/user"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/auth/user");
      if (!res.ok) return null;
      return await res.json();
    },
  });

  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = normalizedRole === "super_admin";
  const isCompanyAdmin = normalizedRole === "admin" || normalizedRole === "manager" || normalizedRole === "company_admin";
  const canManageHolidays = isSuperAdmin || isCompanyAdmin;

  // Use schema with timezone only for Super Admin
  const formSchema = isSuperAdmin ? formSchemaWithTimezone : baseFormSchema;

  const { data: settings, isLoading, error } = useQuery<CompanySettings | null>({
    queryKey: ["/api/settings/company"],
    queryFn: async () => {
      try {
        const res = await apiRequest("GET", "/api/settings/company");
        if (res.status === 404) {
          return null;
        }
        if (!res.ok) {
          throw new Error("Failed to fetch settings");
        }
        return await res.json();
      } catch (error) {
        // If settings don't exist yet, return null
        console.error("Error fetching settings:", error);
        return null;
      }
    },
    retry: false,
  });

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: isSuperAdmin ? {
      defaultCurrency: "PKR",
      dashboardComparisonPeriod: "yesterday",
      timezone: "UTC",
      workingDays: {
        monday: true,
        tuesday: true,
        wednesday: true,
        thursday: true,
        friday: true,
        saturday: false,
        sunday: false,
      },
      defaultShiftStartTime: "09:00",
      defaultShiftEndTime: "17:00",
    } : {
      defaultCurrency: "PKR",
      dashboardComparisonPeriod: "yesterday",
    },
  });

  // Update form values when settings load
  useEffect(() => {
    if (settings) {
      const formData: any = {
        defaultCurrency: settings.defaultCurrency || "PKR",
        dashboardComparisonPeriod: settings.dashboardComparisonPeriod || "yesterday",
      };
      // Only include timezone and policy fields for Super Admin
      if (isSuperAdmin) {
        formData.timezone = settings.timezone || "UTC";
        formData.workingDays = (settings as any).workingDays || {
          monday: true,
          tuesday: true,
          wednesday: true,
          thursday: true,
          friday: true,
          saturday: false,
          sunday: false,
        };
        formData.defaultShiftStartTime = (settings as any).defaultShiftStartTime || "09:00";
        formData.defaultShiftEndTime = (settings as any).defaultShiftEndTime || "17:00";
      }
      form.reset(formData);
    } else if (settings === null && !isLoading) {
      // Settings don't exist yet, reset to defaults
      const formData: any = {
        defaultCurrency: "PKR",
        dashboardComparisonPeriod: "yesterday",
      };
      // Only include timezone for Super Admin
      if (isSuperAdmin) {
        formData.timezone = "UTC";
      }
      form.reset(formData);
    }
  }, [settings, isLoading, form, isSuperAdmin]);

  const saveMutation = useMutation({
    mutationFn: async (data: FormData) => {
      // Get existing settings and merge with new system settings
      const existingSettings = settings || {};
      const updatedSettings: any = {
        ...existingSettings,
        defaultCurrency: data.defaultCurrency,
        dashboardComparisonPeriod: data.dashboardComparisonPeriod,
        // Ensure companyName exists (required field)
        companyName: existingSettings.companyName || "My Company",
      };
      
      // Only include timezone and policy fields if user is Super Admin
      if (isSuperAdmin) {
        if ('timezone' in data) {
          updatedSettings.timezone = data.timezone;
        }
        if ('workingDays' in data) {
          updatedSettings.workingDays = data.workingDays;
        }
        if ('defaultShiftStartTime' in data) {
          updatedSettings.defaultShiftStartTime = data.defaultShiftStartTime;
        }
        if ('defaultShiftEndTime' in data) {
          updatedSettings.defaultShiftEndTime = data.defaultShiftEndTime;
        }
      }
      
      const res = await apiRequest("PUT", "/api/settings/company", updatedSettings);
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/settings/company"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] }); // Refresh dashboard stats
      toast({
        title: "Settings saved",
        description: "System settings have been updated successfully.",
      });
      setShowConfirm(false);
      setPendingData(null);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to save settings",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: FormData) => {
    setPendingData(data);
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    if (pendingData) {
      saveMutation.mutate(pendingData);
    }
  };

  const clearAttendanceMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("DELETE", "/api/attendance/clear-all");
      return await res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/attendance/recent"] });
      toast({
        title: "Attendance Cleared",
        description: data.message || `Successfully cleared ${data.deletedCount || 0} attendance records`,
      });
      setShowClearConfirm(false);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to clear attendance records",
        variant: "destructive",
      });
    },
  });

  const handleClearAttendance = () => {
    clearAttendanceMutation.mutate();
  };

  // Fetch all super admin accounts
  type SuperAdmin = {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
    companyId?: string;
    companyName?: string;
    createdAt: string;
  };

  const { data: superAdmins = [], isLoading: loadingSuperAdmins, error: superAdminsError } = useQuery<SuperAdmin[]>({
    queryKey: ["/api/system/super-admins/current"],
    queryFn: async () => {
      try {
        const res = await apiRequest("GET", "/api/system/super-admins/current");
        if (!res.ok) {
          if (res.status === 403) {
            console.warn("Access denied to super admin endpoint");
            return [];
          }
          if (res.status === 404) {
            // If endpoint doesn't exist, try to construct from current user data
            console.warn("Super admin endpoint not found, using current user data");
            if (currentUser && isSuperAdmin) {
              return [{
                id: currentUser.id,
                email: (currentUser as any)?.email || "",
                firstName: (currentUser as any)?.firstName || "",
                lastName: (currentUser as any)?.lastName || "",
                role: currentUser.role || "",
                companyName: "Unknown Company"
              }];
            }
            return [];
          }
          const errorData = await res.json().catch(() => ({ error: "Failed to fetch super admin account" }));
          throw new Error(errorData.error || `Failed to fetch super admin account (${res.status})`);
        }
        const data = await res.json();
        console.log("Fetched current super admin:", data);
        return Array.isArray(data) ? data : [];
      } catch (error: any) {
        console.error("Error fetching super admin:", error);
        // Fallback: if endpoint doesn't exist but user is super admin, show their account
        if (currentUser && isSuperAdmin && error.message?.includes("404")) {
          return [{
            id: currentUser.id,
            email: (currentUser as any)?.email || "",
            firstName: (currentUser as any)?.firstName || "",
            lastName: (currentUser as any)?.lastName || "",
            role: currentUser.role || "",
            companyName: "Unknown Company"
          }];
        }
        throw error;
      }
    },
    enabled: isSuperAdmin && !!currentUser,
    retry: false,
  });

  const { data: onlineUsersSnapshot, isLoading: isOnlineUsersLoading } = useQuery<OnlineUsersSnapshot>({
    queryKey: ["/api/system/online-users"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/system/online-users");
      return await res.json();
    },
    enabled: isSuperAdmin && !!currentUser,
    refetchInterval: 60_000,
    retry: false,
  });

  const deleteSuperAdminMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("DELETE", "/api/system/super-admins/current");
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to delete super admin account");
      }
      return await res.json();
    },
    onSuccess: (data) => {
      toast({
        title: "Account Deleted",
        description: data.message || "Your super admin account and all related data have been deleted successfully.",
      });
      setShowDeleteSuperAdminConfirm(false);
      // Redirect to login page after a short delay
      setTimeout(() => {
        window.location.href = "/";
      }, 2000);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete super admin account",
        variant: "destructive",
      });
    },
  });

  const handleDeleteSuperAdmin = () => {
    setShowDeleteSuperAdminConfirm(true);
  };

  const confirmDeleteSuperAdmin = () => {
    deleteSuperAdminMutation.mutate();
  };

  // Company Holidays queries and mutations
  const { data: holidays = [], isLoading: loadingHolidays, refetch: refetchHolidays } = useQuery<CompanyHoliday[]>({
    queryKey: ["/api/company-holidays"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/company-holidays");
      if (!res.ok) {
        if (res.status === 403) {
          return [];
        }
        throw new Error("Failed to fetch holidays");
      }
      return await res.json();
    },
    enabled: canManageHolidays && !!currentUser,
  });

  const holidayForm = useForm<HolidayFormData>({
    resolver: zodResolver(holidayFormSchema),
    defaultValues: {
      name: "",
      date: "",
      isRecurring: false,
    },
  });

  const createHolidayMutation = useMutation({
    mutationFn: async (data: HolidayFormData) => {
      const res = await apiRequest("POST", "/api/company-holidays", data);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to create holiday");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/company-holidays"] });
      toast({
        title: "Holiday created",
        description: "Company holiday has been added successfully.",
      });
      setShowHolidayModal(false);
      holidayForm.reset();
      setEditingHoliday(null);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create holiday",
        variant: "destructive",
      });
    },
  });

  const updateHolidayMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: HolidayFormData }) => {
      const res = await apiRequest("PUT", `/api/company-holidays/${id}`, data);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to update holiday");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/company-holidays"] });
      toast({
        title: "Holiday updated",
        description: "Company holiday has been updated successfully.",
      });
      setShowHolidayModal(false);
      holidayForm.reset();
      setEditingHoliday(null);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to update holiday",
        variant: "destructive",
      });
    },
  });

  const deleteHolidayMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("DELETE", `/api/company-holidays/${id}`);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to delete holiday");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/company-holidays"] });
      toast({
        title: "Holiday deleted",
        description: "Company holiday has been deleted successfully.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete holiday",
        variant: "destructive",
      });
    },
  });

  const handleAddHoliday = () => {
    setEditingHoliday(null);
    holidayForm.reset({
      name: "",
      date: "",
      isRecurring: false,
    });
    setShowHolidayModal(true);
  };

  const handleEditHoliday = (holiday: CompanyHoliday) => {
    setEditingHoliday(holiday);
    // Format date for input (YYYY-MM-DD)
    const dateStr = holiday.date.split('T')[0];
    holidayForm.reset({
      name: holiday.name,
      date: dateStr,
      isRecurring: holiday.isRecurring,
    });
    setShowHolidayModal(true);
  };

  const handleDeleteHoliday = (id: number) => {
    if (confirm("Are you sure you want to delete this holiday? This action cannot be undone.")) {
      deleteHolidayMutation.mutate(id);
    }
  };

  const handleHolidaySubmit = (data: HolidayFormData) => {
    if (editingHoliday) {
      updateHolidayMutation.mutate({ id: editingHoliday.id, data });
    } else {
      createHolidayMutation.mutate(data);
    }
  };

  // Always show the form, even if loading or error
  // The form will work with default values

  return (
    <div className="space-y-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          {/* Default Currency */}
          <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
            <div className="flex items-center gap-2 mb-2">
              <DollarSign className="w-5 h-5 text-[#b24cff]" />
              <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                Default Currency
              </h3>
            </div>
            <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Set the default currency for new employees and payroll calculations
            </p>
            <div className="pt-4">
              <FormField
                control={form.control}
                name="defaultCurrency"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Default Currency</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          <SelectValue placeholder="Select default currency" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                        {CURRENCIES.map((currency) => (
                          <SelectItem key={currency.value} value={currency.value} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {currency.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      This currency will be used as the default for all new employees
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </div>

          {/* Dashboard Comparison Period */}
          <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
            <div className="flex items-center gap-2 mb-2">
              <BarChart3 className="w-5 h-5 text-[#b24cff]" />
              <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                Dashboard Comparison Period
              </h3>
            </div>
            <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Choose the comparison period for dashboard statistics and reports
            </p>
            <div className="pt-4">
              <FormField
                control={form.control}
                name="dashboardComparisonPeriod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Comparison Period</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          <SelectValue placeholder="Select comparison period" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                        <SelectItem value="today" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Today</SelectItem>
                        <SelectItem value="yesterday" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Yesterday</SelectItem>
                        <SelectItem value="past_week" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Past Week</SelectItem>
                        <SelectItem value="past_month" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Past Month</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Dashboard cards will show percentage changes compared to the selected period
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </div>

          {isSuperAdmin && (
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <div className="flex items-center gap-2 mb-2">
                <Users className="w-5 h-5 text-[#b24cff]" />
                <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                  Online Users
                </h3>
              </div>
              <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                See who is currently using the system. A user is counted as online if they were active in the last {onlineUsersSnapshot?.thresholdMinutes ?? 15} minutes.
              </p>

              {isOnlineUsersLoading ? (
                <p className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Loading online users...
                </p>
              ) : onlineUsersSnapshot ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.45)] p-4">
                      <p className="text-[12px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Online now</p>
                      <p className="text-[24px] leading-[32px] text-[#f9faff] font-medium" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {onlineUsersSnapshot.onlineUsers}
                      </p>
                    </div>
                    <div className="rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.45)] p-4">
                      <p className="text-[12px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employees online</p>
                      <p className="text-[24px] leading-[32px] text-[#f9faff] font-medium" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {onlineUsersSnapshot.onlineWithEmployeeProfile}
                      </p>
                    </div>
                    <div className="rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.45)] p-4">
                      <p className="text-[12px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Total active accounts</p>
                      <p className="text-[24px] leading-[32px] text-[#f9faff] font-medium" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {onlineUsersSnapshot.totalActiveUsers}
                      </p>
                    </div>
                  </div>

                  {onlineUsersSnapshot.users.length > 0 ? (
                    <div className="rounded-[10px] border border-[rgba(38,52,83,0.5)] overflow-hidden">
                      <div className="grid grid-cols-[1.4fr_1fr_1fr_0.9fr] gap-3 px-4 py-3 bg-[rgba(8,13,31,0.55)] text-[12px] text-[#8a90a3] uppercase tracking-wide" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        <span>User</span>
                        <span>Role</span>
                        <span>Employee</span>
                        <span>Last active</span>
                      </div>
                      {onlineUsersSnapshot.users.map((onlineUser) => (
                        <div
                          key={onlineUser.id}
                          className="grid grid-cols-[1.4fr_1fr_1fr_0.9fr] gap-3 px-4 py-3 border-t border-[rgba(38,52,83,0.35)] text-[13px]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          <div>
                            <p className="text-[#f9faff]">{onlineUser.name}</p>
                            <p className="text-[#8a90a3] text-[12px]">{onlineUser.email}</p>
                          </div>
                          <div className="text-[#c3c8d9] self-center">{formatRoleLabel(onlineUser.role)}</div>
                          <div className="text-[#c3c8d9] self-center">
                            {onlineUser.employeeName
                              ? `${onlineUser.employeeName}${onlineUser.employeeCode ? ` (${onlineUser.employeeCode})` : ""}`
                              : "—"}
                          </div>
                          <div className="text-[#c3c8d9] self-center">
                            {onlineUser.lastActiveAt
                              ? format(new Date(onlineUser.lastActiveAt), "MMM d, h:mm a")
                              : "—"}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      No users are currently online.
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Unable to load online users.
                </p>
              )}
            </div>
          )}

          {/* Company Timezone (Super Admin only) */}
          {isSuperAdmin && (
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <div className="flex items-center gap-2 mb-2">
                <Clock className="w-5 h-5 text-[#b24cff]" />
                <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                  Company Timezone
                </h3>
              </div>
              <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Set the timezone for your company. All clock in/out times will be displayed and synchronized with this timezone. Only Super Admin can change this setting.
              </p>
              <div className="pt-4">
                <FormField
                  control={form.control}
                  name="timezone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Timezone</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            <SelectValue placeholder="Select timezone" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="max-h-[300px] bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                          <SelectItem value="UTC" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>UTC - Coordinated Universal Time</SelectItem>
                          <SelectItem value="America/New_York" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>America/New_York - Eastern Time (US & Canada)</SelectItem>
                          <SelectItem value="America/Chicago" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>America/Chicago - Central Time (US & Canada)</SelectItem>
                          <SelectItem value="America/Denver" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>America/Denver - Mountain Time (US & Canada)</SelectItem>
                          <SelectItem value="America/Los_Angeles" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>America/Los_Angeles - Pacific Time (US & Canada)</SelectItem>
                          <SelectItem value="America/Toronto" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>America/Toronto - Eastern Time (Canada)</SelectItem>
                          <SelectItem value="America/Vancouver" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>America/Vancouver - Pacific Time (Canada)</SelectItem>
                          <SelectItem value="Europe/London" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Europe/London - Greenwich Mean Time</SelectItem>
                          <SelectItem value="Europe/Paris" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Europe/Paris - Central European Time</SelectItem>
                          <SelectItem value="Europe/Berlin" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Europe/Berlin - Central European Time</SelectItem>
                          <SelectItem value="Europe/Madrid" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Europe/Madrid - Central European Time</SelectItem>
                          <SelectItem value="Europe/Rome" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Europe/Rome - Central European Time</SelectItem>
                          <SelectItem value="Asia/Dubai" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Asia/Dubai - Gulf Standard Time</SelectItem>
                          <SelectItem value="Asia/Karachi" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Asia/Karachi - Pakistan Standard Time</SelectItem>
                          <SelectItem value="Asia/Kolkata" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Asia/Kolkata - India Standard Time</SelectItem>
                          <SelectItem value="Asia/Dhaka" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Asia/Dhaka - Bangladesh Standard Time</SelectItem>
                          <SelectItem value="Asia/Bangkok" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Asia/Bangkok - Indochina Time</SelectItem>
                          <SelectItem value="Asia/Singapore" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Asia/Singapore - Singapore Standard Time</SelectItem>
                          <SelectItem value="Asia/Hong_Kong" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Asia/Hong_Kong - Hong Kong Time</SelectItem>
                          <SelectItem value="Asia/Tokyo" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Asia/Tokyo - Japan Standard Time</SelectItem>
                          <SelectItem value="Asia/Shanghai" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Asia/Shanghai - China Standard Time</SelectItem>
                          <SelectItem value="Asia/Seoul" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Asia/Seoul - Korea Standard Time</SelectItem>
                          <SelectItem value="Australia/Sydney" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Australia/Sydney - Australian Eastern Time</SelectItem>
                          <SelectItem value="Australia/Melbourne" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Australia/Melbourne - Australian Eastern Time</SelectItem>
                          <SelectItem value="Australia/Brisbane" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Australia/Brisbane - Australian Eastern Time</SelectItem>
                          <SelectItem value="Pacific/Auckland" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Pacific/Auckland - New Zealand Time</SelectItem>
                          <SelectItem value="Africa/Cairo" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Africa/Cairo - Eastern European Time</SelectItem>
                          <SelectItem value="Africa/Johannesburg" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Africa/Johannesburg - South Africa Standard Time</SelectItem>
                          <SelectItem value="Africa/Lagos" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Africa/Lagos - West Africa Time</SelectItem>
                          <SelectItem value="America/Mexico_City" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>America/Mexico_City - Central Time (Mexico)</SelectItem>
                          <SelectItem value="America/Sao_Paulo" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>America/Sao_Paulo - Brasilia Time</SelectItem>
                          <SelectItem value="America/Buenos_Aires" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>America/Buenos_Aires - Argentina Time</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        All clock in/out entries will be displayed and synchronized with the selected timezone. This affects all attendance records across the system. Only Super Admin can modify this setting.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>
          )}

          {/* Working Days Policy (Super Admin only) */}
          {isSuperAdmin && (
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <div className="flex items-center gap-2 mb-2">
                <Calendar className="w-5 h-5 text-[#b24cff]" />
                <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                  Working Days Policy
                </h3>
              </div>
              <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Configure which days of the week are working days for your company. This affects attendance validation and payroll calculations.
              </p>
              <div className="pt-4 space-y-6">
                {/* Working Days Checkboxes */}
                <FormField
                  control={form.control}
                  name="workingDays"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Working Days
                      </FormLabel>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2">
                        {[
                          { key: 'monday', label: 'Monday' },
                          { key: 'tuesday', label: 'Tuesday' },
                          { key: 'wednesday', label: 'Wednesday' },
                          { key: 'thursday', label: 'Thursday' },
                          { key: 'friday', label: 'Friday' },
                          { key: 'saturday', label: 'Saturday' },
                          { key: 'sunday', label: 'Sunday' },
                        ].map((day) => (
                          <div key={day.key} className="flex items-center space-x-2">
                            <Checkbox
                              id={`working-day-${day.key}`}
                              checked={field.value?.[day.key as keyof typeof field.value] || false}
                              onCheckedChange={(checked) => {
                                field.onChange({
                                  ...field.value,
                                  [day.key]: checked,
                                });
                              }}
                              className="border-[rgba(38,52,83,0.5)] data-[state=checked]:bg-[#b24cff] data-[state=checked]:border-[#b24cff]"
                            />
                            <label
                              htmlFor={`working-day-${day.key}`}
                              className="text-sm text-[#c3c8d9] cursor-pointer"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                            >
                              {day.label}
                            </label>
                          </div>
                        ))}
                      </div>
                      <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Select at least one working day. Days not selected will be considered day-offs.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Default Shift Boundaries */}
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="defaultShiftStartTime"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Default Shift Start Time
                        </FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            type="time"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Default start time for shifts (HH:MM format)
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="defaultShiftEndTime"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Default Shift End Time
                        </FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            type="time"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Default end time for shifts (HH:MM format). Can cross midnight.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Company Holidays (Super Admin and Company Admin only) */}
          {canManageHolidays && (
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-5 h-5 text-[#b24cff]" />
                  <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                    Company Holidays
                  </h3>
                </div>
                <Button
                  type="button"
                  onClick={handleAddHoliday}
                  className="h-[32px] px-3 bg-[#b24cff] hover:bg-[#9d3fe6] text-white"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  <Plus className="w-4 h-4 mr-1.5" />
                  Add Holiday
                </Button>
              </div>
              <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Manage company holidays. Employees will not be marked absent on these dates. Holidays are interpreted using your company timezone.
              </p>
              <div className="pt-4">
                {loadingHolidays ? (
                  <div className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Loading holidays...
                  </div>
                ) : holidays.length === 0 ? (
                  <div className="text-sm text-[#c3c8d9] py-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    No holidays configured. Click "Add Holiday" to add a company holiday.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {holidays.map((holiday) => (
                      <div
                        key={holiday.id}
                        className="flex items-center justify-between p-3 bg-[rgba(8,13,31,0.6)] border border-[rgba(38,52,83,0.5)] rounded-lg"
                      >
                        <div className="flex-1">
                          <div className="flex items-center gap-3">
                            <div className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              {holiday.name}
                            </div>
                            {holiday.isRecurring && (
                              <span className="text-xs px-2 py-0.5 bg-[rgba(178,76,255,0.2)] text-[#b24cff] rounded" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                Recurring
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#c3c8d9] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {format(new Date(holiday.date), "MMMM dd, yyyy")}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleEditHoliday(holiday)}
                            className="h-8 w-8 p-0 hover:bg-[rgba(178,76,255,0.1)]"
                          >
                            <Edit className="w-4 h-4 text-[#c3c8d9]" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDeleteHoliday(holiday.id)}
                            disabled={deleteHolidayMutation.isPending}
                            className="h-8 w-8 p-0 hover:bg-[rgba(255,62,122,0.1)]"
                          >
                            <Trash2 className="w-4 h-4 text-[#ff3e7a]" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Leave Types Configuration */}
          {canManageHolidays && (
            <LeaveTypesSection />
          )}

          {/* Super Admin Account Management (Super Admin only) */}
          {isSuperAdmin && (
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(255,62,122,0.3)] p-6">
              <div className="flex items-center gap-2 mb-2">
                <Shield className="w-5 h-5 text-[#ff3e7a]" />
                <h3 className="text-[14px] leading-[20px] text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                  Super Admin Account Management
                </h3>
              </div>
              <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Manage and remove super admin accounts from the system
              </p>
              <div className="space-y-4 pt-4">
                <Alert variant="destructive" className="bg-[rgba(255,62,122,0.1)] border-[rgba(255,62,122,0.3)]">
                  <AlertTriangle className="h-4 w-4 text-[#ff3e7a]" />
                  <AlertDescription className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    <strong className="text-[#ff3e7a]">Warning:</strong> Deleting your super admin account will permanently remove your account, your company, all users created by your invitation links, employees, attendance records, and all related data. This action cannot be undone. You will be logged out immediately after deletion.
                  </AlertDescription>
                </Alert>
                
                {loadingSuperAdmins ? (
                  <div className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loading account information...</div>
                ) : superAdminsError ? (
                  <Alert variant="destructive" className="bg-[rgba(255,62,122,0.1)] border-[rgba(255,62,122,0.3)]">
                    <AlertTriangle className="h-4 w-4 text-[#ff3e7a]" />
                    <AlertDescription className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Error loading account information: {superAdminsError instanceof Error ? superAdminsError.message : "Unknown error"}
                    </AlertDescription>
                  </Alert>
                ) : superAdmins.length === 0 && !loadingSuperAdmins && !superAdminsError ? (
                  // Fallback: Show current user if API fails but user is super admin
                  currentUser && isSuperAdmin ? (
                    <div className="space-y-4">
                      <div className="p-4 border border-[rgba(38,52,83,0.5)] rounded-lg bg-[rgba(8,13,31,0.6)] space-y-3">
                        <div>
                          <div className="font-medium text-lg text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {(currentUser as any)?.firstName || ""} {(currentUser as any)?.lastName || ""}
                          </div>
                          <div className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {(currentUser as any)?.email || ""}
                          </div>
                          <div className="text-sm text-[#c3c8d9] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            Company: <span className="font-medium text-[#f9faff]">Your Company</span>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={handleDeleteSuperAdmin}
                          disabled={deleteSuperAdminMutation.isPending}
                          className="w-full bg-[rgba(255,62,122,0.2)] hover:bg-[rgba(255,62,122,0.3)] text-[#ff3e7a] border border-[rgba(255,62,122,0.3)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          {deleteSuperAdminMutation.isPending ? (
                            <>
                              <UserX className="w-4 h-4 mr-2 animate-spin" />
                              Deleting Account...
                            </>
                          ) : (
                            <>
                              <UserX className="w-4 h-4 mr-2" />
                              Delete My Account & Company
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Unable to load account information.
                    </div>
                  )
                ) : superAdmins.length > 0 ? (
                  <div className="space-y-4">
                    {superAdmins.map((admin) => (
                      <div
                        key={admin.id}
                        className="p-4 border border-[rgba(38,52,83,0.5)] rounded-lg bg-[rgba(8,13,31,0.6)] space-y-3"
                      >
                        <div>
                          <div className="font-medium text-lg text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {admin.firstName} {admin.lastName}
                          </div>
                          <div className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {admin.email}
                          </div>
                          {admin.companyName && (
                            <div className="text-sm text-[#c3c8d9] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              Company: <span className="font-medium text-[#f9faff]">{admin.companyName}</span>
                            </div>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={handleDeleteSuperAdmin}
                          disabled={deleteSuperAdminMutation.isPending}
                          className="w-full bg-[rgba(255,62,122,0.2)] hover:bg-[rgba(255,62,122,0.3)] text-[#ff3e7a] border border-[rgba(255,62,122,0.3)] h-[36px]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          {deleteSuperAdminMutation.isPending ? (
                            <>
                              <UserX className="w-4 h-4 mr-2 animate-spin" />
                              Deleting Account...
                            </>
                          ) : (
                            <>
                              <UserX className="w-4 h-4 mr-2" />
                              Delete My Account & Company
                            </>
                          )}
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Unable to load account information.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Clear Attendance Data (Super Admin only) */}
          {isSuperAdmin && (
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(255,62,122,0.3)] p-6">
              <div className="flex items-center gap-2 mb-2">
                <Trash2 className="w-5 h-5 text-[#ff3e7a]" />
                <h3 className="text-[14px] leading-[20px] text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                  Clear Attendance Data
                </h3>
              </div>
              <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Permanently delete all attendance records from the database
              </p>
              <div className="space-y-4 pt-4">
                <Alert variant="destructive" className="bg-[rgba(255,62,122,0.1)] border-[rgba(255,62,122,0.3)]">
                  <AlertTriangle className="h-4 w-4 text-[#ff3e7a]" />
                  <AlertDescription className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    <strong className="text-[#ff3e7a]">Warning:</strong> This action cannot be undone. All attendance records will be permanently deleted from the database. This will not affect data on your biometric device.
                  </AlertDescription>
                </Alert>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => setShowClearConfirm(true)}
                  disabled={clearAttendanceMutation.isPending}
                  className="bg-[rgba(255,62,122,0.2)] hover:bg-[rgba(255,62,122,0.3)] text-[#ff3e7a] border border-[rgba(255,62,122,0.3)] h-[36px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  {clearAttendanceMutation.isPending ? (
                    <>
                      <Trash2 className="w-4 h-4 mr-2 animate-spin" />
                      Clearing...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4 mr-2" />
                      Clear All Attendance Records
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <PurpleLiquidButton type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving..." : "Save Settings"}
            </PurpleLiquidButton>
          </div>
        </form>
      </Form>

      <ConfirmDialog
        open={showConfirm}
        onOpenChange={setShowConfirm}
        onConfirm={handleConfirm}
        title="Save System Settings"
        description={isSuperAdmin 
          ? "Are you sure you want to save these system settings? This will update the default currency, dashboard comparison period, and company timezone."
          : "Are you sure you want to save these system settings? This will update the default currency and dashboard comparison period."}
      />

      {isSuperAdmin && (
        <>
          <ConfirmDialog
            open={showClearConfirm}
            onOpenChange={setShowClearConfirm}
            onConfirm={handleClearAttendance}
            title="Clear All Attendance Records"
            description="Are you absolutely sure you want to delete ALL attendance records? This action cannot be undone. All clock-in and clock-out data will be permanently removed from the database."
            confirmText="Yes, Clear All Data"
            variant="destructive"
          />
          <ConfirmDialog
            open={showDeleteSuperAdminConfirm}
            onOpenChange={setShowDeleteSuperAdminConfirm}
            onConfirm={confirmDeleteSuperAdmin}
            title="Delete Your Super Admin Account"
            description="Are you absolutely sure you want to delete your super admin account? This will permanently delete your account, your company, all users created by your invitation links, employees, attendance records, subscriptions, and all related data. You will be logged out immediately. This action cannot be undone."
            confirmText="Yes, Delete My Account"
            variant="destructive"
          />
        </>
      )}

      {/* Company Holiday Modal */}
      <Dialog open={showHolidayModal} onOpenChange={setShowHolidayModal}>
        <DialogContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          <DialogHeader>
            <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {editingHoliday ? "Edit Holiday" : "Add Company Holiday"}
            </DialogTitle>
            <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {editingHoliday
                ? "Update the holiday details below."
                : "Add a new company holiday. Employees will not be marked absent on this date."}
            </DialogDescription>
          </DialogHeader>
          <Form {...holidayForm}>
            <form onSubmit={holidayForm.handleSubmit(handleHolidaySubmit)} className="space-y-4 mt-4">
              <FormField
                control={holidayForm.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Holiday Name <span className="text-[#ff3e7a]">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                        placeholder="e.g., New Year's Day"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={holidayForm.control}
                name="date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Date <span className="text-[#ff3e7a]">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        type="date"
                        className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      />
                    </FormControl>
                    <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      The date will be interpreted using your company timezone.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={holidayForm.control}
                name="isRecurring"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border border-[rgba(38,52,83,0.5)] p-4 bg-[rgba(8,13,31,0.6)]">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        className="border-[rgba(38,52,83,0.5)] data-[state=checked]:bg-[#b24cff] data-[state=checked]:border-[#b24cff]"
                      />
                    </FormControl>
                    <div className="space-y-1 leading-none">
                      <FormLabel className="text-[#c3c8d9] cursor-pointer" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Recurring Holiday
                      </FormLabel>
                      <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Check this if the holiday occurs every year on the same date (e.g., Christmas).
                      </FormDescription>
                    </div>
                  </FormItem>
                )}
              />
              <div className="flex justify-end gap-2 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowHolidayModal(false);
                    holidayForm.reset();
                    setEditingHoliday(null);
                  }}
                  className="border-[rgba(38,52,83,0.5)] text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.6)]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Cancel
                </Button>
                <PurpleLiquidButton
                  type="submit"
                  disabled={createHolidayMutation.isPending || updateHolidayMutation.isPending}
                >
                  {createHolidayMutation.isPending || updateHolidayMutation.isPending
                    ? "Saving..."
                    : editingHoliday
                    ? "Update Holiday"
                    : "Add Holiday"}
                </PurpleLiquidButton>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ============================================================================
// LEAVE TYPES SECTION (rendered inside SystemSettings form)
// ============================================================================

type LeaveTypeRecord = {
  id: number;
  name: string;
  maxDaysPerYear: number;
  isPaid: boolean;
  isAccrued: boolean;
  accrualPerMonth: number;
  carryForwardPercent: number;
  requiresApproval: boolean;
  isActive: boolean;
};

const LEAVE_CATEGORIES = [
  { value: "annual", label: "Annual / Vacation" },
  { value: "sick", label: "Sick Leave" },
  { value: "casual", label: "Casual / Personal" },
  { value: "compensatory", label: "Compensatory Off" },
  { value: "unpaid", label: "Unpaid (Loss of Pay)" },
  { value: "maternity", label: "Maternity" },
  { value: "paternity", label: "Paternity" },
  { value: "bereavement", label: "Bereavement" },
  { value: "other", label: "Other" },
];

const ENTITLEMENT_METHODS = [
  { value: "front_load", label: "Front-Loading (Lump Sum)", desc: "Full balance granted at start of year" },
  { value: "accrual", label: "Accrual (Earned Over Time)", desc: "Balance builds monthly based on service" },
  { value: "unlimited", label: "Unlimited PTO", desc: "No fixed balance; approval-based" },
];

function LeaveTypesSection() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: leaveTypes = [] } = useQuery<LeaveTypeRecord[]>({ queryKey: ["/api/leave-types"] });

  const [showDialog, setShowDialog] = useState(false);
  const [editing, setEditing] = useState<LeaveTypeRecord | null>(null);
  const [form, setForm] = useState({
    name: "",
    entitlementMethod: "front_load" as string,
    maxDaysPerYear: "12",
    isPaid: true,
    accrualPerMonth: "0",
    carryForwardPercent: "0",
    requiresApproval: true,
  });

  // Derive entitlement method from backend fields
  const deriveMethod = (lt: LeaveTypeRecord): string => {
    if (lt.isAccrued) return "accrual";
    if (lt.maxDaysPerYear === 0) return "unlimited";
    return "front_load";
  };

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", entitlementMethod: "front_load", maxDaysPerYear: "12", isPaid: true, accrualPerMonth: "0", carryForwardPercent: "0", requiresApproval: true });
    setShowDialog(true);
  };

  const openEdit = (lt: LeaveTypeRecord) => {
    setEditing(lt);
    setForm({
      name: lt.name,
      entitlementMethod: deriveMethod(lt),
      maxDaysPerYear: String(lt.maxDaysPerYear || 0),
      isPaid: lt.isPaid ?? true,
      accrualPerMonth: String(lt.accrualPerMonth || 0),
      carryForwardPercent: String(lt.carryForwardPercent || 0),
      requiresApproval: lt.requiresApproval ?? true,
    });
    setShowDialog(true);
  };

  const saveMutation = useMutation({
    mutationFn: async (data: any) => {
      if (editing) {
        return apiRequest("PATCH", `/api/leave-types/${editing.id}`, data);
      }
      return apiRequest("POST", "/api/leave-types", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/leave-types"] });
      setShowDialog(false);
      toast({ title: editing ? "Leave type updated" : "Leave type created" });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => apiRequest("DELETE", `/api/leave-types/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/leave-types"] });
      toast({ title: "Leave type deleted" });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const handleSave = () => {
    if (!form.name.trim()) {
      toast({ title: "Error", description: "Leave type name is required", variant: "destructive" });
      return;
    }
    const isAccrual = form.entitlementMethod === "accrual";
    const isUnlimited = form.entitlementMethod === "unlimited";
    saveMutation.mutate({
      name: form.name,
      maxDaysPerYear: isUnlimited ? 0 : (parseInt(form.maxDaysPerYear) || 0),
      isPaid: isUnlimited ? true : form.isPaid,
      isAccrued: isAccrual,
      accrualPerMonth: isAccrual ? (parseFloat(form.accrualPerMonth) || 0) : 0,
      carryForwardPercent: isUnlimited ? 0 : (parseInt(form.carryForwardPercent) || 0),
      requiresApproval: form.requiresApproval,
    });
  };

  return (
    <>
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Palmtree className="w-5 h-5 text-[#b24cff]" />
            <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
              Leave Types
            </h3>
          </div>
          <PurpleLiquidButton icon={Plus} onClick={openNew}>
            Add Leave Type
          </PurpleLiquidButton>
        </div>
        <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Define the leave categories available for your company. Each type can use Accrual, Front-Loading, or Unlimited PTO.
        </p>

        {leaveTypes.length > 0 ? (
          <div className="space-y-2 pt-2">
            {leaveTypes.map(lt => (
              <div key={lt.id} className="flex items-center justify-between p-3 rounded-lg bg-[rgba(8,13,31,0.4)] border border-[rgba(38,52,83,0.3)] hover:border-[rgba(38,52,83,0.5)] transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[13px] text-[#f9faff] font-medium truncate" style={{ fontFamily: "'Aeonik', sans-serif" }}>{lt.name}</p>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <Badge className={lt.isPaid ? "bg-green-500/20 text-green-400 border-green-500/30 text-[10px] px-1.5 py-0" : "bg-red-500/20 text-red-400 border-red-500/30 text-[10px] px-1.5 py-0"}>
                        {lt.isPaid ? "Paid" : "Unpaid"}
                      </Badge>
                      <Badge className={lt.isActive ? "bg-green-500/20 text-green-400 border-green-500/30 text-[10px] px-1.5 py-0" : "bg-gray-500/20 text-gray-400 border-gray-500/30 text-[10px] px-1.5 py-0"}>
                        {lt.isActive ? "Active" : "Inactive"}
                      </Badge>
                      <Badge className={lt.isAccrued ? "bg-blue-500/20 text-blue-400 border-blue-500/30 text-[10px] px-1.5 py-0" : "bg-purple-500/20 text-purple-400 border-purple-500/30 text-[10px] px-1.5 py-0"}>
                        {lt.isAccrued ? "Accrual" : lt.maxDaysPerYear === 0 ? "Unlimited" : "Front-Load"}
                      </Badge>
                      <span className="text-[11px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {lt.maxDaysPerYear === 0 ? "Unlimited" : `${lt.maxDaysPerYear} days/yr`}
                      </span>
                      {lt.isAccrued && (
                        <span className="text-[11px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          · {lt.accrualPerMonth} days/mo
                        </span>
                      )}
                      {lt.carryForwardPercent > 0 && (
                        <span className="text-[11px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          · {lt.carryForwardPercent}% carry-over
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 ml-2 flex-shrink-0">
                  <Button variant="ghost" size="sm" onClick={() => openEdit(lt)} className="h-8 w-8 p-0 text-[#c3c8d9] hover:text-[#f9faff] hover:bg-[rgba(38,52,83,0.3)]">
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => deleteMutation.mutate(lt.id)} className="h-8 w-8 p-0 text-[#c3c8d9] hover:text-[#ff3e7a] hover:bg-[rgba(255,62,122,0.1)]">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-6">
            <Palmtree className="h-10 w-10 mx-auto text-[rgba(38,52,83,0.4)] mb-2" />
            <p className="text-[12px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              No leave types configured. Add your first leave type to get started.
            </p>
          </div>
        )}
      </div>

      {/* Add / Edit Leave Type Dialog */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)] text-[#f9faff] max-w-md" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          <DialogHeader>
            <DialogTitle className="text-[#f9faff] text-base" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {editing ? "Edit Leave Type" : "Add Leave Type"}
            </DialogTitle>
            <DialogDescription className="text-[#c3c8d9] text-xs">
              Configure the leave type's entitlement method and rules.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3">
            {/* Name */}
            <div className="space-y-1">
              <Label className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Name</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] h-9 text-sm"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
                placeholder="e.g., Annual Leave, Sick Leave, Comp Off" />
            </div>

            {/* Entitlement Method */}
            <div className="space-y-1">
              <Label className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Entitlement Method</Label>
              <Select value={form.entitlementMethod} onValueChange={(v) => setForm({ ...form, entitlementMethod: v })}>
                <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] h-9 text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  <SelectValue placeholder="Select method" />
                </SelectTrigger>
                <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                  {ENTITLEMENT_METHODS.map(m => (
                    <SelectItem key={m.value} value={m.value} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      <span>{m.label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-[#c3c8d9]/50 mt-0.5" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                {ENTITLEMENT_METHODS.find(m => m.value === form.entitlementMethod)?.desc}
              </p>
            </div>

            {/* Max Days + Carry Forward (hidden for Unlimited) */}
            {form.entitlementMethod !== "unlimited" && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Max Days / Year</Label>
                  <Input type="number" value={form.maxDaysPerYear}
                    onChange={(e) => setForm({ ...form, maxDaysPerYear: e.target.value })}
                    className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] h-9 text-sm"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    placeholder="e.g., 12" />
                </div>
                <div className="space-y-1">
                  <Label className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Carry Forward %</Label>
                  <Input type="number" min="0" max="100" value={form.carryForwardPercent}
                    onChange={(e) => setForm({ ...form, carryForwardPercent: e.target.value })}
                    className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] h-9 text-sm"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    placeholder="0-100" />
                </div>
              </div>
            )}

            {/* Accrual rate (only for Accrual method) */}
            {form.entitlementMethod === "accrual" && (
              <div className="space-y-1">
                <Label className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Accrual Per Month (days)</Label>
                <Input type="number" step="0.5" value={form.accrualPerMonth}
                  onChange={(e) => setForm({ ...form, accrualPerMonth: e.target.value })}
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] h-9 text-sm"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  placeholder="e.g., 1.5" />
              </div>
            )}

            {/* Toggles */}
            <div className="grid grid-cols-2 gap-3">
              {form.entitlementMethod !== "unlimited" && (
                <div className="flex items-center justify-between rounded-lg bg-[rgba(38,52,83,0.15)] px-3 py-2 border border-[rgba(38,52,83,0.2)]">
                  <Label className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Paid</Label>
                  <Switch checked={form.isPaid} onCheckedChange={(v) => setForm({ ...form, isPaid: v })} />
                </div>
              )}
              <div className="flex items-center justify-between rounded-lg bg-[rgba(38,52,83,0.15)] px-3 py-2 border border-[rgba(38,52,83,0.2)]">
                <Label className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Approval Required</Label>
                <Switch checked={form.requiresApproval} onCheckedChange={(v) => setForm({ ...form, requiresApproval: v })} />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setShowDialog(false)}
              className="border-[rgba(38,52,83,0.5)] text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.6)] h-9 text-sm"
              style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Cancel
            </Button>
            <PurpleLiquidButton type="button" onClick={handleSave} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving..." : editing ? "Update" : "Create"}
            </PurpleLiquidButton>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

