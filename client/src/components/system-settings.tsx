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
import { DollarSign, Trash2, AlertTriangle, BarChart3, UserX, Shield, Clock, Calendar } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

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

export function SystemSettings() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingData, setPendingData] = useState<FormData | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showDeleteSuperAdminConfirm, setShowDeleteSuperAdminConfirm] = useState(false);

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
                email: currentUser.email || "",
                firstName: currentUser.firstName || "",
                lastName: currentUser.lastName || "",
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
            email: currentUser.email || "",
            firstName: currentUser.firstName || "",
            lastName: currentUser.lastName || "",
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
                            {currentUser.firstName} {currentUser.lastName}
                          </div>
                          <div className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {currentUser.email}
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
    </div>
  );
}

