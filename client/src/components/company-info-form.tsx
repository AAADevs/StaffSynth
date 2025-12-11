import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Building, Save, Upload, X, ImageIcon, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { insertCompanySettingsSchema, type CompanySettings } from "@shared/schema";
import { ConfirmDialog } from "./confirm-dialog";
import { ObjectUploader } from "./ObjectUploader";
import { useState, useRef } from "react";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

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
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Reset input
    event.target.value = "";

    // Validate file type
    const acceptedFileTypes = ["image/jpeg", "image/png", "image/svg+xml", "image/webp"];
    if (!acceptedFileTypes.includes(file.type)) {
      toast({
        title: "Invalid file type",
        description: `Please select an image file (JPG, PNG, SVG, WEBP)`,
        variant: "destructive",
      });
      return;
    }

    // Validate file size (5MB)
    const maxFileSize = 5242880;
    if (file.size > maxFileSize) {
      toast({
        title: "File too large",
        description: `File size must be less than ${Math.round(maxFileSize / 1024 / 1024)}MB`,
        variant: "destructive",
      });
      return;
    }

    setIsUploading(true);

    try {
      // Upload file directly using FormData
      const formData = new FormData();
      formData.append("file", file);

      const uploadResponse = await fetch("/api/objects/upload", {
        method: "POST",
        body: formData,
      });

      if (!uploadResponse.ok) {
        const errorData = await uploadResponse.json().catch(() => ({ error: "Upload failed" }));
        throw new Error(errorData.error || `Upload failed: ${uploadResponse.statusText}`);
      }

      const result = await uploadResponse.json();
      
      // Update logo URL
      queryClient.invalidateQueries({ queryKey: ["/api/settings/company"] });
      setUploadedLogoUrl(result.objectPath);
      form.setValue("logoUrl", result.objectPath);
      
      toast({
        title: "Success",
        description: "Logo uploaded successfully",
      });
    } catch (error: any) {
      console.error("Upload error:", error);
      toast({
        title: "Upload failed",
        description: error.message || "Failed to upload file. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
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
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="flex items-center gap-2 mb-2">
          <Building className="w-5 h-5 text-[#b24cff]" />
          <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Company Information
          </h3>
        </div>
        <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loading...</p>
      </div>
    );
  }

  return (
    <>
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="relative">
          <div className="flex items-center gap-2 mb-2">
            <Building className="w-5 h-5 text-[#b24cff]" />
            <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
              Company Information
            </h3>
          </div>
          <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Update your organization's details and contact information
          </p>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4 sm:space-y-6">
              <div className="space-y-4">
                <div className="border-2 border-dashed border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.3)] rounded-[10px] p-4 sm:p-6">
                    <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-6">
                      <div className="flex-shrink-0 mx-auto sm:mx-0">
                        {logoDisplayUrl ? (
                          <div className="relative group">
                            <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-xl border-2 border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] flex items-center justify-center overflow-hidden shadow-sm">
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
                          <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-xl border-2 border-dashed border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.3)] flex items-center justify-center">
                            <ImageIcon className="w-10 h-10 sm:w-12 sm:h-12 text-[#c3c8d9]" />
                          </div>
                        )}
                      </div>
                      
                      <div className="flex-1 space-y-3 sm:space-y-4 w-full">
                        <div className="text-center sm:text-left">
                          <h4 className="font-semibold text-sm sm:text-base mb-1 text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Company Logo</h4>
                          <p className="text-xs sm:text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            Upload your company logo for branding across the application
                          </p>
                        </div>
                        
                        <div className="flex flex-col sm:flex-row flex-wrap items-center gap-2 sm:gap-3">
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/svg+xml,image/webp"
                            onChange={handleFileSelect}
                            className="hidden"
                            disabled={isUploading}
                          />
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploading}
                            className="relative bg-transparent overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] whitespace-nowrap h-[36px] px-4 rounded-[10px] disabled:opacity-50 disabled:cursor-not-allowed"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {/* Plain liquid-button border effect */}
                            <div 
                              className="absolute inset-0 z-0"
                              style={{
                                padding: '1px',
                                borderRadius: '10px',
                                background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                                WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                WebkitMaskComposite: 'xor',
                                mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                maskComposite: 'exclude',
                                pointerEvents: 'none'
                              }}
                            />
                            {/* Background layers - plain/neutral */}
                            <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0" style={{ borderRadius: '10px' }} />
                            {/* Content */}
                            <div className="relative flex items-center justify-center gap-2 h-full z-10">
                              <Upload className="w-4 h-4 text-[#f9faff]" />
                              <span className="text-[14px] text-[#f9faff] leading-5 whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                {isUploading ? "Uploading..." : (logoDisplayUrl ? "Change Logo" : "Upload Logo")}
                              </span>
                            </div>
                          </button>
                          
                          {logoDisplayUrl && (
                            <button
                              type="button"
                              onClick={handleRemoveLogo}
                              className="relative bg-transparent overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] whitespace-nowrap h-[36px] px-4 rounded-[10px]"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                              data-testid="button-remove-logo"
                            >
                              {/* Red liquid-button border effect */}
                              <div 
                                className="absolute inset-0 z-0"
                                style={{
                                  padding: '1px',
                                  borderRadius: '10px',
                                  background: 'linear-gradient(-45deg, rgba(255,62,122,0.4) 0%, rgba(255,62,122,0.15) 25%, rgba(255,62,122,0.05) 50%, rgba(255,62,122,0.15) 75%, rgba(255,62,122,0.4) 100%)',
                                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                  WebkitMaskComposite: 'xor',
                                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                  maskComposite: 'exclude',
                                  pointerEvents: 'none'
                                }}
                              />
                              {/* Background layers */}
                              <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0" style={{ borderRadius: '10px' }} />
                              <div className="absolute inset-0 bg-gradient-to-b from-[rgba(255,62,122,0.2)] to-[rgba(255,62,122,0.1)] opacity-20 z-0" style={{ borderRadius: '10px' }} />
                              {/* Content */}
                              <div className="relative flex items-center justify-center gap-2 h-full z-10">
                                <Trash2 className="w-4 h-4 text-[#ff3e7a]" />
                                <span className="text-[14px] text-[#ff3e7a] leading-5 whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                  Remove
                                </span>
                              </div>
                            </button>
                          )}
                        </div>
                        
                        <div className="text-xs text-[#c3c8d9] space-y-0.5 sm:space-y-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          <p>• Recommended: Square image (512x512px or larger)</p>
                          <p>• Maximum file size: 5MB</p>
                          <p>• Supported formats: JPG, PNG, SVG</p>
                        </div>
                      </div>
                    </div>
                  </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="companyName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Company Name*</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="Acme Corporation" 
                          data-testid="input-company-name"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Tax ID / Registration Number</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="123-45-6789" 
                          data-testid="input-tax-id"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Email</FormLabel>
                      <FormControl>
                        <Input 
                          type="email" 
                          placeholder="info@company.com" 
                          data-testid="input-email"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Phone</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="+1 (555) 123-4567" 
                          data-testid="input-phone"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Website</FormLabel>
                      <FormControl>
                        <Input 
                          type="url" 
                          placeholder="https://www.company.com" 
                          data-testid="input-website"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Street Address</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="123 Main Street" 
                          data-testid="input-address"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>City</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="New York" 
                          data-testid="input-city"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>State / Province</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="NY" 
                          data-testid="input-state"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Zip / Postal Code</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="10001" 
                          data-testid="input-zip"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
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
                      <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Country</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="United States" 
                          data-testid="input-country"
                          className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="flex justify-end">
                <PurpleLiquidButton 
                  type="submit" 
                  disabled={saveMutation.isPending}
                  icon={Save}
                  iconSize={16}
                  data-testid="button-save-company-info"
                >
                  {saveMutation.isPending ? "Saving..." : "Save Changes"}
                </PurpleLiquidButton>
              </div>
            </form>
          </Form>
        </div>
      </div>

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
