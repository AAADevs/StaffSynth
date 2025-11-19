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
import { DollarSign } from "lucide-react";

const formSchema = z.object({
  defaultCurrency: z.string().min(1, "Currency is required"),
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
    },
  });

  // Update form values when settings load
  useEffect(() => {
    if (settings) {
      form.reset({
        defaultCurrency: settings.defaultCurrency || "PKR",
      });
    } else if (settings === null && !isLoading) {
      // Settings don't exist yet, reset to defaults
      form.reset({
        defaultCurrency: "PKR",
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
        description="Are you sure you want to save these system settings? This will update the default currency."
      />
    </>
  );
}

