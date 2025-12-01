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
import { DollarSign, Trash2, AlertTriangle, BarChart3 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

type CurrentUser = {
  id: string;
  role: string;
};

const formSchema = z.object({
  defaultCurrency: z.string().min(1, "Currency is required"),
  dashboardComparisonPeriod: z.enum(["today", "yesterday", "past_week", "past_month"]).default("yesterday"),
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
    },
  });

  // Update form values when settings load
  useEffect(() => {
    if (settings) {
      form.reset({
        defaultCurrency: settings.defaultCurrency || "PKR",
        dashboardComparisonPeriod: settings.dashboardComparisonPeriod || "yesterday",
      });
    } else if (settings === null && !isLoading) {
      // Settings don't exist yet, reset to defaults
      form.reset({
        defaultCurrency: "PKR",
        dashboardComparisonPeriod: "yesterday",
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

  // Always show the form, even if loading or error
  // The form will work with default values

  return (
    <>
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
        description="Are you sure you want to save these system settings? This will update the default currency and dashboard comparison period."
      />

      {isSuperAdmin && (
        <ConfirmDialog
          open={showClearConfirm}
          onOpenChange={setShowClearConfirm}
          onConfirm={handleClearAttendance}
          title="Clear All Attendance Records"
          description="Are you absolutely sure you want to delete ALL attendance records? This action cannot be undone. All clock-in and clock-out data will be permanently removed from the database."
          confirmText="Yes, Clear All Data"
          variant="destructive"
        />
      )}
    </>
  );
}

