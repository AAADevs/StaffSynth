import { useState, useEffect, useMemo } from "react";
import { useLocation } from "wouter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Building, Shield, Bell, Settings as SettingsIcon, Fingerprint } from "lucide-react";
import { CompanyInfoForm } from "@/components/company-info-form";
import { SecuritySettings } from "@/components/security-settings";
import { SystemSettings } from "@/components/system-settings";
import { BiometricDeviceManager } from "@/components/biometric-device-manager";
import { UnifiedBiometricManager } from "@/components/unified-biometric-manager";
import { usePermissions } from "@/hooks/usePermissions";

export default function Settings() {
  const [location] = useLocation();
  const [activeTab, setActiveTab] = useState("company");
  const { hasPermission, hasAnyPermission, isLoading: permissionsLoading } = usePermissions();
  const canViewSettings = hasAnyPermission(["settings:view", "settings:edit"]);
  const canViewDevices = hasPermission("biometric_devices", "view");

  const isBasicUser = !canViewSettings && !canViewDevices;
  const availableTabs = useMemo(
    () => [
      ...(canViewSettings ? ["company"] : []),
      "security",
      ...(canViewSettings ? ["notifications", "system"] : []),
      ...(canViewDevices ? ["devices"] : []),
    ],
    [canViewDevices, canViewSettings],
  );

  // Handle tab query parameter
  useEffect(() => {
    const params = new URLSearchParams(location.split("?")[1]);
    const tab = params.get("tab");
    if (tab && availableTabs.includes(tab)) {
      // For basic users, only allow security tab
      setActiveTab(tab);
    } else if (isBasicUser) {
      // Default to security tab for basic users
      setActiveTab("security");
    } else if (!availableTabs.includes(activeTab)) {
      setActiveTab(availableTabs[0] ?? "security");
    }
  }, [location, isBasicUser, activeTab, availableTabs]);

  if (permissionsLoading) {
    return <div className="text-[#c3c8d9]">Loading permissions...</div>;
  }

  return (
    <div className="relative w-full max-w-none" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Main Container */}
      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px] py-[25px]">
        {/* Background blur effects */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[-179px] rounded-full w-[461px] h-[461px] top-[116px]" />
        
        {/* Header Section */}
        <div className="relative mb-6">
          <h2 className="text-[16px] leading-[24px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Settings
          </h2>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="relative">
          <TabsList className={`grid w-full gap-1 h-auto p-1 bg-[rgba(14,22,42,0.6)] mb-6 ${isBasicUser ? "grid-cols-1" : "grid-cols-5"}`} data-testid="tabs-settings">
            {canViewSettings && (
              <>
                <TabsTrigger 
                  value="company" 
                  className="gap-1 sm:gap-2 px-2 sm:px-3 py-2 text-xs sm:text-sm text-[#c3c8d9] data-[state=active]:text-[#f9faff] data-[state=active]:bg-[rgba(178,76,255,0.1)]" 
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="tab-company"
                >
                  <Building className="w-4 h-4 flex-shrink-0" />
                  <span className="hidden sm:inline">Company</span>
                  <span className="sm:hidden">Co.</span>
                </TabsTrigger>
              </>
            )}
            <TabsTrigger 
              value="security" 
              className="gap-1 sm:gap-2 px-2 sm:px-3 py-2 text-xs sm:text-sm text-[#c3c8d9] data-[state=active]:text-[#f9faff] data-[state=active]:bg-[rgba(178,76,255,0.1)]" 
              style={{ fontFamily: "'Aeonik', sans-serif" }}
              data-testid="tab-security"
            >
              <Shield className="w-4 h-4 flex-shrink-0" />
              <span className="hidden sm:inline">Security</span>
              <span className="sm:hidden">Sec.</span>
            </TabsTrigger>
            {(canViewSettings || canViewDevices) && (
              <>
                {canViewSettings && (
                <>
                <TabsTrigger 
                  value="notifications" 
                  className="gap-1 sm:gap-2 px-2 sm:px-3 py-2 text-xs sm:text-sm text-[#c3c8d9] data-[state=active]:text-[#f9faff] data-[state=active]:bg-[rgba(178,76,255,0.1)]" 
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="tab-notifications"
                >
                  <Bell className="w-4 h-4 flex-shrink-0" />
                  <span className="hidden sm:inline">Notifications</span>
                  <span className="sm:hidden">Notif.</span>
                </TabsTrigger>
                <TabsTrigger 
                  value="system" 
                  className="gap-1 sm:gap-2 px-2 sm:px-3 py-2 text-xs sm:text-sm text-[#c3c8d9] data-[state=active]:text-[#f9faff] data-[state=active]:bg-[rgba(178,76,255,0.1)]" 
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="tab-system"
                >
                  <SettingsIcon className="w-4 h-4 flex-shrink-0" />
                  <span className="hidden sm:inline">System</span>
                  <span className="sm:hidden">Sys.</span>
                </TabsTrigger>
                </>
                )}
                {canViewDevices && (
                <TabsTrigger 
                  value="devices" 
                  className="gap-1 sm:gap-2 px-2 sm:px-3 py-2 text-xs sm:text-sm text-[#c3c8d9] data-[state=active]:text-[#f9faff] data-[state=active]:bg-[rgba(178,76,255,0.1)]" 
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="tab-devices"
                >
                  <Fingerprint className="w-4 h-4 flex-shrink-0" />
                  <span className="hidden sm:inline">Devices</span>
                  <span className="sm:hidden">Dev.</span>
                </TabsTrigger>
                )}
              </>
            )}
          </TabsList>

        {canViewSettings && (
          <TabsContent value="company" className="space-y-4 mt-6">
            <CompanyInfoForm />
          </TabsContent>
        )}

        <TabsContent value="security" className="space-y-4 mt-6">
          <SecuritySettings isBasicUser={isBasicUser} />
        </TabsContent>

        {(canViewSettings || canViewDevices) && (
          <>
            {canViewSettings && (
            <>
            <TabsContent value="notifications" className="space-y-4 mt-6">
              <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
                <div className="flex items-center gap-2 mb-2">
                  <Bell className="w-5 h-5 text-[#b24cff]" />
                  <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                    Notification Preferences
                  </h3>
                </div>
                <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Manage alert and notification settings
                </p>
                <div className="pt-4">
                  <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Notification settings coming soon. Configure email alerts, system notifications, and reminder preferences.
                  </p>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="system" className="space-y-4 mt-6">
              <SystemSettings />
            </TabsContent>
            </>
            )}

            {canViewDevices && (
            <TabsContent value="devices" className="space-y-4 mt-6">
              <UnifiedBiometricManager />
              <div className="mt-6">
                <BiometricDeviceManager />
              </div>
            </TabsContent>
            )}
          </>
        )}
      </Tabs>
      </div>
    </div>
  );
}
