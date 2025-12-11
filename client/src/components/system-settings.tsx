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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DollarSign, Trash2, AlertTriangle, BarChart3, UserX, Shield, Clock } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

type CurrentUser = {
  id: string;
  role: string;
};

const formSchema = z.object({
  defaultCurrency: z.string().min(1, "Currency is required"),
  dashboardComparisonPeriod: z.enum(["today", "yesterday", "past_week", "past_month"]).default("yesterday"),
  timezone: z.string().min(1, "Timezone is required"),
});

type FormData = z.infer<typeof formSchema>;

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
    defaultValues: {
      defaultCurrency: "PKR",
      dashboardComparisonPeriod: "yesterday",
      timezone: "UTC",
    },
  });

  // Update form values when settings load
  useEffect(() => {
    if (settings) {
      form.reset({
        defaultCurrency: settings.defaultCurrency || "PKR",
        dashboardComparisonPeriod: settings.dashboardComparisonPeriod || "yesterday",
        timezone: settings.timezone || "UTC",
      });
    } else if (settings === null && !isLoading) {
      // Settings don't exist yet, reset to defaults
      form.reset({
        defaultCurrency: "PKR",
        dashboardComparisonPeriod: "yesterday",
        timezone: "UTC",
      });
    }
  }, [settings, isLoading, form]);

  const saveMutation = useMutation({
    mutationFn: async (data: FormData) => {
      // Get existing settings and merge with new system settings
      const existingSettings = settings || {};
      const updatedSettings = {
        ...existingSettings,
        ...data,
        // Ensure companyName exists (required field)
        companyName: existingSettings.companyName || "My Company",
      };
      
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
    <div className="relative w-full -mx-[44px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Main Container */}
      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px] py-[25px]">
        {/* Background blur effects */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[-179px] rounded-full w-[461px] h-[461px] top-[116px]" />
        
        {/* Header Section */}
        <div className="relative mb-6">
          <h2 className="text-[16px] leading-[24px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            System Settings
          </h2>
        </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          {/* Default Currency */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <DollarSign className="w-5 h-5" />
                Default Currency
              </CardTitle>
              <CardDescription>
                Set the default currency for new employees and payroll calculations
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FormField
                control={form.control}
                name="defaultCurrency"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Default Currency</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select default currency" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {CURRENCIES.map((currency) => (
                          <SelectItem key={currency.value} value={currency.value}>
                            {currency.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      This currency will be used as the default for all new employees
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          {/* Dashboard Comparison Period */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5" />
                Dashboard Comparison Period
              </CardTitle>
              <CardDescription>
                Choose the comparison period for dashboard statistics and reports
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FormField
                control={form.control}
                name="dashboardComparisonPeriod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Comparison Period</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select comparison period" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="today">Today</SelectItem>
                        <SelectItem value="yesterday">Yesterday</SelectItem>
                        <SelectItem value="past_week">Past Week</SelectItem>
                        <SelectItem value="past_month">Past Month</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      Dashboard cards will show percentage changes compared to the selected period
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          {/* Company Timezone */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="w-5 h-5" />
                Company Timezone
              </CardTitle>
              <CardDescription>
                Set the timezone for your company. All clock in/out times will be displayed and synchronized with this timezone.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FormField
                control={form.control}
                name="timezone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Timezone</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select timezone" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className="max-h-[300px]">
                        <SelectItem value="UTC">UTC - Coordinated Universal Time</SelectItem>
                        <SelectItem value="America/New_York">America/New_York - Eastern Time (US & Canada)</SelectItem>
                        <SelectItem value="America/Chicago">America/Chicago - Central Time (US & Canada)</SelectItem>
                        <SelectItem value="America/Denver">America/Denver - Mountain Time (US & Canada)</SelectItem>
                        <SelectItem value="America/Los_Angeles">America/Los_Angeles - Pacific Time (US & Canada)</SelectItem>
                        <SelectItem value="America/Toronto">America/Toronto - Eastern Time (Canada)</SelectItem>
                        <SelectItem value="America/Vancouver">America/Vancouver - Pacific Time (Canada)</SelectItem>
                        <SelectItem value="Europe/London">Europe/London - Greenwich Mean Time</SelectItem>
                        <SelectItem value="Europe/Paris">Europe/Paris - Central European Time</SelectItem>
                        <SelectItem value="Europe/Berlin">Europe/Berlin - Central European Time</SelectItem>
                        <SelectItem value="Europe/Madrid">Europe/Madrid - Central European Time</SelectItem>
                        <SelectItem value="Europe/Rome">Europe/Rome - Central European Time</SelectItem>
                        <SelectItem value="Asia/Dubai">Asia/Dubai - Gulf Standard Time</SelectItem>
                        <SelectItem value="Asia/Karachi">Asia/Karachi - Pakistan Standard Time</SelectItem>
                        <SelectItem value="Asia/Kolkata">Asia/Kolkata - India Standard Time</SelectItem>
                        <SelectItem value="Asia/Dhaka">Asia/Dhaka - Bangladesh Standard Time</SelectItem>
                        <SelectItem value="Asia/Bangkok">Asia/Bangkok - Indochina Time</SelectItem>
                        <SelectItem value="Asia/Singapore">Asia/Singapore - Singapore Standard Time</SelectItem>
                        <SelectItem value="Asia/Hong_Kong">Asia/Hong_Kong - Hong Kong Time</SelectItem>
                        <SelectItem value="Asia/Tokyo">Asia/Tokyo - Japan Standard Time</SelectItem>
                        <SelectItem value="Asia/Shanghai">Asia/Shanghai - China Standard Time</SelectItem>
                        <SelectItem value="Asia/Seoul">Asia/Seoul - Korea Standard Time</SelectItem>
                        <SelectItem value="Australia/Sydney">Australia/Sydney - Australian Eastern Time</SelectItem>
                        <SelectItem value="Australia/Melbourne">Australia/Melbourne - Australian Eastern Time</SelectItem>
                        <SelectItem value="Australia/Brisbane">Australia/Brisbane - Australian Eastern Time</SelectItem>
                        <SelectItem value="Pacific/Auckland">Pacific/Auckland - New Zealand Time</SelectItem>
                        <SelectItem value="Africa/Cairo">Africa/Cairo - Eastern European Time</SelectItem>
                        <SelectItem value="Africa/Johannesburg">Africa/Johannesburg - South Africa Standard Time</SelectItem>
                        <SelectItem value="Africa/Lagos">Africa/Lagos - West Africa Time</SelectItem>
                        <SelectItem value="America/Mexico_City">America/Mexico_City - Central Time (Mexico)</SelectItem>
                        <SelectItem value="America/Sao_Paulo">America/Sao_Paulo - Brasilia Time</SelectItem>
                        <SelectItem value="America/Buenos_Aires">America/Buenos_Aires - Argentina Time</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      All clock in/out entries will be displayed and synchronized with the selected timezone. This affects all attendance records across the system.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          {/* Super Admin Account Management (Super Admin only) */}
          {isSuperAdmin && (
            <Card className="border-destructive/50">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-destructive">
                  <Shield className="w-5 h-5" />
                  Super Admin Account Management
                </CardTitle>
                <CardDescription>
                  Manage and remove super admin accounts from the system
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>
                    <strong>Warning:</strong> Deleting your super admin account will permanently remove your account, your company, all users created by your invitation links, employees, attendance records, and all related data. This action cannot be undone. You will be logged out immediately after deletion.
                  </AlertDescription>
                </Alert>
                
                {loadingSuperAdmins ? (
                  <div className="text-sm text-muted-foreground">Loading account information...</div>
                ) : superAdminsError ? (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertDescription>
                      Error loading account information: {superAdminsError instanceof Error ? superAdminsError.message : "Unknown error"}
                    </AlertDescription>
                  </Alert>
                ) : superAdmins.length === 0 && !loadingSuperAdmins && !superAdminsError ? (
                  // Fallback: Show current user if API fails but user is super admin
                  currentUser && isSuperAdmin ? (
                    <div className="space-y-4">
                      <div className="p-4 border rounded-lg bg-card space-y-3">
                        <div>
                          <div className="font-medium text-lg">
                            {currentUser.firstName} {currentUser.lastName}
                          </div>
                          <div className="text-sm text-muted-foreground">
                            {currentUser.email}
                          </div>
                          <div className="text-sm text-muted-foreground mt-1">
                            Company: <span className="font-medium">Your Company</span>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={handleDeleteSuperAdmin}
                          disabled={deleteSuperAdminMutation.isPending}
                          className="w-full"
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
                    <div className="text-sm text-muted-foreground">
                      Unable to load account information.
                    </div>
                  )
                ) : superAdmins.length > 0 ? (
                  <div className="space-y-4">
                    {superAdmins.map((admin) => (
                      <div
                        key={admin.id}
                        className="p-4 border rounded-lg bg-card space-y-3"
                      >
                        <div>
                          <div className="font-medium text-lg">
                            {admin.firstName} {admin.lastName}
                          </div>
                          <div className="text-sm text-muted-foreground">
                            {admin.email}
                          </div>
                          {admin.companyName && (
                            <div className="text-sm text-muted-foreground mt-1">
                              Company: <span className="font-medium">{admin.companyName}</span>
                            </div>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={handleDeleteSuperAdmin}
                          disabled={deleteSuperAdminMutation.isPending}
                          className="w-full"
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
                  <div className="text-sm text-muted-foreground">
                    Unable to load account information.
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Clear Attendance Data (Super Admin only) */}
          {isSuperAdmin && (
            <Card className="border-destructive/50">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-destructive">
                  <Trash2 className="w-5 h-5" />
                  Clear Attendance Data
                </CardTitle>
                <CardDescription>
                  Permanently delete all attendance records from the database
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>
                    <strong>Warning:</strong> This action cannot be undone. All attendance records will be permanently deleted from the database. This will not affect data on your biometric device.
                  </AlertDescription>
                </Alert>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => setShowClearConfirm(true)}
                  disabled={clearAttendanceMutation.isPending}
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
              </CardContent>
            </Card>
          )}

          <div className="flex justify-end">
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving..." : "Save Settings"}
            </Button>
          </div>
        </form>
      </Form>

      <ConfirmDialog
        open={showConfirm}
        onOpenChange={setShowConfirm}
        onConfirm={handleConfirm}
        title="Save System Settings"
        description="Are you sure you want to save these system settings? This will update the default currency, dashboard comparison period, and company timezone."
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
    </div>
  );
}

