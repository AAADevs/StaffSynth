import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Building, Save, Upload, X, ImageIcon, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { insertCompanySettingsSchema, type CompanySettings } from "@shared/schema";
import { ConfirmDialog } from "./confirm-dialog";
import { ObjectUploader } from "./ObjectUploader";
import { useState } from "react";

const formSchema = insertCompanySettingsSchema.extend({
  companyName: z.string().min(1, "Company name is required"),
  address: z.string().optional().default(""),
  city: z.string().optional().default(""),
  state: z.string().optional().default(""),
  zipCode: z.string().optional().default(""),
  country: z.string().optional().default(""),
  phone: z.string().optional().default(""),
  email: z.string().optional().default(""),
  website: z.string().optional().default(""),
  taxId: z.string().optional().default(""),
  logoUrl: z.string().optional().default(""),
});

type FormData = z.infer<typeof formSchema>;

export function CompanyInfoForm() {
  const { toast } = useToast();
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingData, setPendingData] = useState<FormData | null>(null);
  const [uploadedLogoUrl, setUploadedLogoUrl] = useState<string | null>(null);

  const { data: settings, isLoading } = useQuery<CompanySettings | null>({
    queryKey: ["/api/settings/company"],
  });

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      companyName: settings?.companyName || "",
      address: settings?.address || "",
      city: settings?.city || "",
      state: settings?.state || "",
      zipCode: settings?.zipCode || "",
      country: settings?.country || "",
      phone: settings?.phone || "",
      email: settings?.email || "",
      website: settings?.website || "",
      taxId: settings?.taxId || "",
      logoUrl: settings?.logoUrl || "",
    },
    values: settings ? {
      companyName: settings.companyName,
      address: settings.address || "",
      city: settings.city || "",
      state: settings.state || "",
      zipCode: settings.zipCode || "",
      country: settings.country || "",
      phone: settings.phone || "",
      email: settings.email || "",
      website: settings.website || "",
      taxId: settings.taxId || "",
      logoUrl: settings.logoUrl || "",
    } : undefined,
  });

  const saveMutation = useMutation({
    mutationFn: async (data: FormData) => {
      const response = await fetch("/api/settings/company", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error("Failed to save company information");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/settings/company"] });
      toast({
        title: "Success",
        description: "Company information saved successfully",
      });
      setShowConfirm(false);
      setPendingData(null);
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleSubmit = (data: FormData) => {
    setPendingData(data);
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    if (pendingData) {
      saveMutation.mutate(pendingData);
    }
  };

  const logoUploadMutation = useMutation({
    mutationFn: async (logoURL: string) => {
      const response = await fetch("/api/settings/company/logo", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logoURL }),
      });
      if (!response.ok) throw new Error("Failed to upload logo");
      return response.json();
    },
    onSuccess: (data) => {
      setUploadedLogoUrl(data.objectPath);
      form.setValue("logoUrl", data.objectPath);
      queryClient.invalidateQueries({ queryKey: ["/api/settings/company"] });
      toast({
        title: "Success",
        description: "Logo uploaded successfully",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleGetUploadParameters = async () => {
    // This is no longer needed with direct file upload, but kept for compatibility
    // The ObjectUploader now uploads directly
    return { method: "PUT" as const, url: "/api/objects/upload" };
  };

  const handleUploadComplete = (result: { successful: Array<{ uploadURL: string }> }) => {
    if (result.successful && result.successful.length > 0) {
      const uploadURL = result.successful[0].uploadURL;
      if (uploadURL) {
        // The upload endpoint now directly saves the logo, so we just need to refresh
        queryClient.invalidateQueries({ queryKey: ["/api/settings/company"] });
        setUploadedLogoUrl(uploadURL);
        form.setValue("logoUrl", uploadURL);
      }
    }
  };

  const handleRemoveLogo = () => {
    form.setValue("logoUrl", "");
    setUploadedLogoUrl(null);
  };

  const currentLogoUrl = uploadedLogoUrl || settings?.logoUrl || form.watch("logoUrl");
  
  // Construct the full URL for displaying the logo
  // Logo path from server is already /uploads/filename, so use it directly
  const logoDisplayUrl = currentLogoUrl 
    ? (currentLogoUrl.startsWith("http") 
        ? currentLogoUrl 
        : currentLogoUrl.startsWith("/uploads/") 
          ? currentLogoUrl 
          : currentLogoUrl.startsWith("/")
            ? currentLogoUrl
            : `/uploads/${currentLogoUrl}`)
    : null;

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building className="w-5 h-5" />
            Company Information
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Loading...</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="flex items-center gap-2 text-lg sm:text-xl">
            <Building className="w-4 h-4 sm:w-5 sm:h-5 flex-shrink-0" />
            Company Information
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Update your organization's details and contact information
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4 sm:space-y-6">
              <div className="space-y-4">
                <Card className="border-2 border-dashed bg-secondary/20">
                  <CardContent className="p-4 sm:p-6 pt-4 sm:pt-6">
                    <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-6">
                      <div className="flex-shrink-0 mx-auto sm:mx-0">
                        {logoDisplayUrl ? (
                          <div className="relative group">
                            <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-xl border-2 bg-background flex items-center justify-center overflow-hidden shadow-sm">
                              <img
                                src={logoDisplayUrl}
                                alt="Company logo"
                                className="w-full h-full object-contain"
                                data-testid="img-company-logo"
                                onError={(e) => {
                                  // Fallback if image fails to load
                                  const target = e.target as HTMLImageElement;
                                  target.style.display = 'none';
                                  const parent = target.parentElement;
                                  if (parent) {
                                    parent.innerHTML = '<div class="w-full h-full flex items-center justify-center"><ImageIcon class="w-10 h-10 text-muted-foreground/50" /></div>';
                                  }
                                }}
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-xl border-2 border-dashed bg-muted/50 flex items-center justify-center">
                            <ImageIcon className="w-10 h-10 sm:w-12 sm:h-12 text-muted-foreground/50" />
                          </div>
                        )}
                      </div>
                      
                      <div className="flex-1 space-y-3 sm:space-y-4 w-full">
                        <div className="text-center sm:text-left">
                          <h4 className="font-semibold text-sm sm:text-base mb-1">Company Logo</h4>
                          <p className="text-xs sm:text-sm text-muted-foreground">
                            Upload your company logo for branding across the application
                          </p>
                        </div>
                        
                        <div className="flex flex-col sm:flex-row flex-wrap items-center gap-2 sm:gap-3">
                          <ObjectUploader
                            maxNumberOfFiles={1}
                            maxFileSize={5242880}
                            onGetUploadParameters={handleGetUploadParameters}
                            onComplete={handleUploadComplete}
                            variant={logoDisplayUrl ? "outline" : "default"}
                          >
                            <Upload className="w-4 h-4 mr-2" />
                            {logoDisplayUrl ? "Change Logo" : "Upload Logo"}
                          </ObjectUploader>
                          
                          {logoDisplayUrl && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={handleRemoveLogo}
                              className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950"
                              data-testid="button-remove-logo"
                            >
                              <Trash2 className="w-4 h-4 mr-2" />
                              Remove
                            </Button>
                          )}
                        </div>
                        
                        <div className="text-xs text-muted-foreground space-y-0.5 sm:space-y-1">
                          <p>• Recommended: Square image (512x512px or larger)</p>
                          <p>• Maximum file size: 5MB</p>
                          <p>• Supported formats: JPG, PNG, SVG</p>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="companyName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Company Name*</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="Acme Corporation" 
                          data-testid="input-company-name"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="taxId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Tax ID / Registration Number</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="123-45-6789" 
                          data-testid="input-tax-id"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email</FormLabel>
                      <FormControl>
                        <Input 
                          type="email" 
                          placeholder="info@company.com" 
                          data-testid="input-email"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Phone</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="+1 (555) 123-4567" 
                          data-testid="input-phone"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="website"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Website</FormLabel>
                      <FormControl>
                        <Input 
                          type="url" 
                          placeholder="https://www.company.com" 
                          data-testid="input-website"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="address"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Street Address</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="123 Main Street" 
                          data-testid="input-address"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="city"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>City</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="New York" 
                          data-testid="input-city"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="state"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>State / Province</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="NY" 
                          data-testid="input-state"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="zipCode"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Zip / Postal Code</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="10001" 
                          data-testid="input-zip"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="country"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Country</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="United States" 
                          data-testid="input-country"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="flex justify-end">
                <Button 
                  type="submit" 
                  disabled={saveMutation.isPending}
                  data-testid="button-save-company-info"
                >
                  <Save className="w-4 h-4 mr-2" />
                  {saveMutation.isPending ? "Saving..." : "Save Changes"}
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={showConfirm}
        onOpenChange={setShowConfirm}
        onConfirm={handleConfirm}
        title="Save Company Information"
        description={`Are you sure you want to save these changes to your company information?`}
        confirmText="Save Changes"
      />
    </>
  );
}
