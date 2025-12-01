import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Building, Shield, Bell, Settings as SettingsIcon, Fingerprint } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CompanyInfoForm } from "@/components/company-info-form";
import { SecuritySettings } from "@/components/security-settings";
import { SystemSettings } from "@/components/system-settings";
import { BiometricDeviceManager } from "@/components/biometric-device-manager";
import { UnifiedBiometricManager } from "@/components/unified-biometric-manager";
import { apiRequest } from "@/lib/queryClient";

export default function Settings() {
  const [location] = useLocation();
  const [activeTab, setActiveTab] = useState("company");

  // Fetch current user to check role
  const { data: currentUser } = useQuery({
    queryKey: ["/api/auth/user"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/auth/user");
      if (!res.ok) throw new Error("Failed to fetch current user");
      return await res.json();
    },
  });

  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isBasicUser = normalizedRole === "user";

  // Handle tab query parameter
  useEffect(() => {
    const params = new URLSearchParams(location.split("?")[1]);
    const tab = params.get("tab");
    if (tab && ["company", "security", "notifications", "system", "devices"].includes(tab)) {
      // For basic users, only allow security tab
      if (isBasicUser && tab !== "security") {
        setActiveTab("security");
      } else {
        setActiveTab(tab);
      }
    } else if (isBasicUser) {
      // Default to security tab for basic users
      setActiveTab("security");
    }
  }, [location, isBasicUser]);

  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-foreground" data-testid="heading-settings">
          Settings
        </h1>
        <p className="text-xs sm:text-sm text-muted-foreground mt-1">
          Configure your application preferences
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className={`grid w-full gap-1 h-auto p-1 ${isBasicUser ? "grid-cols-1" : "grid-cols-5"}`} data-testid="tabs-settings">
          {!isBasicUser && (
            <>
              <TabsTrigger value="company" className="gap-1 sm:gap-2 px-2 sm:px-3 py-2 text-xs sm:text-sm" data-testid="tab-company">
                <Building className="w-4 h-4 flex-shrink-0" />
                <span className="hidden sm:inline">Company</span>
                <span className="sm:hidden">Co.</span>
              </TabsTrigger>
            </>
          )}
          <TabsTrigger value="security" className="gap-1 sm:gap-2 px-2 sm:px-3 py-2 text-xs sm:text-sm" data-testid="tab-security">
            <Shield className="w-4 h-4 flex-shrink-0" />
            <span className="hidden sm:inline">Security</span>
            <span className="sm:hidden">Sec.</span>
          </TabsTrigger>
          {!isBasicUser && (
            <>
              <TabsTrigger value="notifications" className="gap-1 sm:gap-2 px-2 sm:px-3 py-2 text-xs sm:text-sm" data-testid="tab-notifications">
                <Bell className="w-4 h-4 flex-shrink-0" />
                <span className="hidden sm:inline">Notifications</span>
                <span className="sm:hidden">Notif.</span>
              </TabsTrigger>
              <TabsTrigger value="system" className="gap-1 sm:gap-2 px-2 sm:px-3 py-2 text-xs sm:text-sm" data-testid="tab-system">
                <SettingsIcon className="w-4 h-4 flex-shrink-0" />
                <span className="hidden sm:inline">System</span>
                <span className="sm:hidden">Sys.</span>
              </TabsTrigger>
              <TabsTrigger value="devices" className="gap-1 sm:gap-2 px-2 sm:px-3 py-2 text-xs sm:text-sm" data-testid="tab-devices">
                <Fingerprint className="w-4 h-4 flex-shrink-0" />
                <span className="hidden sm:inline">Devices</span>
                <span className="sm:hidden">Dev.</span>
              </TabsTrigger>
            </>
          )}
        </TabsList>

        {!isBasicUser && (
          <TabsContent value="company" className="space-y-4 mt-6">
            <CompanyInfoForm />
          </TabsContent>
        )}

        <TabsContent value="security" className="space-y-4 mt-6">
          <SecuritySettings isBasicUser={isBasicUser} />
        </TabsContent>

        {!isBasicUser && (
          <>
            <TabsContent value="notifications" className="space-y-4 mt-6">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Bell className="w-5 h-5" />
                    Notification Preferences
                  </CardTitle>
                  <CardDescription>
                    Manage alert and notification settings
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground">
                    Notification settings coming soon. Configure email alerts, system notifications, and reminder preferences.
                  </p>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="system" className="space-y-4 mt-6">
              <SystemSettings />
            </TabsContent>

            <TabsContent value="devices" className="space-y-4 mt-6">
              <UnifiedBiometricManager />
              <div className="mt-6">
                <BiometricDeviceManager />
              </div>
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}
