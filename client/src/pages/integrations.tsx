import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { MessageCircle, Eye, EyeOff, Loader2, CheckCircle, XCircle, RefreshCw, AlertTriangle, Activity, Shield, Clock, BarChart3 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { WhatsAppLogsViewer } from "@/components/whatsapp-logs-viewer";

type WhatsAppIntegrationResponse = {
  enabled: boolean;
  provider: string;
  phoneNumberMasked?: string | null;
  businessAccountIdMasked?: string | null;
  groupJidMasked?: string | null;
  notifyClockIn: boolean;
  notifyClockOut: boolean;
  notifyMissed: boolean;
  notifyManualOverride: boolean;
  templateApproved: boolean;
  templateStatus: string;
  rateLimitPerMinute: number;
  accessTokenConfigured: boolean;
  lastWebhookEvent: string | null;
};

type FormState = {
  enabled: boolean;
  phoneNumber: string;
  businessAccountId: string;
  groupJid: string;
  accessToken: string;
  notifyClockIn: boolean;
  notifyClockOut: boolean;
  notifyMissed: boolean;
  notifyManualOverride: boolean;
};

type TestConnectionResult = {
  success: boolean;
  message: string;
  error?: string;
  details?: {
    phoneNumberId?: string;
    businessAccountId?: string;
    accessTokenValid?: boolean;
    groupJidValid?: boolean;
  };
};

// Enterprise Hardening Types (Phase 8)
type TokenStatus = {
  valid: boolean;
  expiresAt: string | null;
  daysUntilExpiry: number | null;
  rotationEnabled: boolean;
  lastRotatedAt: string | null;
};

type UsageStats = {
  companyId: string;
  month: string;
  messagesSent: number;
  conversationsUsed: number;
  monthlyLimit: number;
  usagePercent: number;
  daysUntilReset: number;
  whatsappEnabled: boolean;
};

type HealthStatus = {
  status: string;
  timestamp: string;
  redis: {
    type: string;
    connected: boolean;
    latencyMs?: number;
  };
  mongodb: {
    connected: boolean;
    readyState: number;
  };
  metaApi: {
    reachable: boolean;
    latencyMs: number;
  };
  token: TokenStatus;
  webhook: {
    lastReceived: string | null;
    healthy: boolean;
  };
  queue: {
    pending: number;
    failedThisMonth: number;
  };
  usage: {
    messagesThisMonth: number;
    monthlyLimit: number;
    usagePercent: number;
    daysUntilReset: number;
  };
};

type TokenRotationResult = {
  success: boolean;
  companyId: string;
  message: string;
  newExpiry?: string;
  error?: string;
};

export default function Integrations() {
  const { toast } = useToast();
  const [form, setForm] = useState<FormState>({
    enabled: false,
    phoneNumber: "",
    businessAccountId: "",
    groupJid: "",
    accessToken: "",
    notifyClockIn: true,
    notifyClockOut: true,
    notifyMissed: true,
    notifyManualOverride: true,
  });
  const [placeholders, setPlaceholders] = useState<{
    phoneNumber: string;
    businessAccountId: string;
    groupJid: string;
  }>({
    phoneNumber: "",
    businessAccountId: "",
    groupJid: "",
  });
  const [showAccessToken, setShowAccessToken] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);

  // Enterprise Hardening Queries (Phase 8)
  const { data: healthData, isLoading: healthLoading } = useQuery<HealthStatus>({
    queryKey: ["/api/health/whatsapp"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/health/whatsapp");
      if (!res.ok) return null;
      return res.json();
    },
    refetchInterval: 30000, // Refresh every 30 seconds
  });

  const { data: usageData } = useQuery<UsageStats>({
    queryKey: ["/api/integrations/whatsapp/usage"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/integrations/whatsapp/usage");
      if (!res.ok) return null;
      return res.json();
    },
    refetchInterval: 60000, // Refresh every minute
  });

  const { data: tokenData } = useQuery<TokenStatus>({
    queryKey: ["/api/integrations/whatsapp/token-status"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/integrations/whatsapp/token-status");
      if (!res.ok) return null;
      return res.json();
    },
  });

  const rotateTokenMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/integrations/whatsapp/rotate-token");
      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(errorText || "Token rotation failed");
      }
      return res.json() as Promise<TokenRotationResult>;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/whatsapp/token-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/health/whatsapp"] });
      if (result.success) {
        toast({
          title: "Token Rotated",
          description: result.message,
        });
      } else {
        toast({
          title: "Rotation Failed",
          description: result.message,
          variant: "destructive",
        });
      }
    },
    onError: (error: any) => {
      toast({
        title: "Rotation Failed",
        description: error.message || "Token rotation failed.",
        variant: "destructive",
      });
    },
  });

  const { data, isLoading } = useQuery<WhatsAppIntegrationResponse>({
    queryKey: ["/api/integrations/whatsapp"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/integrations/whatsapp");
      if (!res.ok) {
        throw new Error("Failed to load WhatsApp integration settings");
      }
      return res.json();
    },
  });

  useEffect(() => {
    if (!data) return;
    setForm({
      enabled: data.enabled ?? false,
      phoneNumber: "",
      businessAccountId: "",
      groupJid: "",
      accessToken: "",
      notifyClockIn: data.notifyClockIn ?? true,
      notifyClockOut: data.notifyClockOut ?? true,
      notifyMissed: data.notifyMissed ?? true,
      notifyManualOverride: data.notifyManualOverride ?? true,
    });
    setPlaceholders({
      phoneNumber: data.phoneNumberMasked || "",
      businessAccountId: data.businessAccountIdMasked || "",
      groupJid: data.groupJidMasked || "",
    });
  }, [data]);

  const status = useMemo(() => {
    if (!form.enabled) {
      return { 
        label: "Disabled", 
        className: "bg-[rgba(248,113,113,0.15)] text-[#f87171] border border-[rgba(248,113,113,0.3)]" 
      };
    }

    const hasNumbers = Boolean((data?.phoneNumberMasked && data.phoneNumberMasked !== "") || form.phoneNumber);
    const hasGroup = Boolean((data?.groupJidMasked && data.groupJidMasked !== "") || form.groupJid);
    const hasToken = data?.accessTokenConfigured || form.accessToken.length > 0;
    
    if (!hasToken) {
      return { 
        label: "Token Missing", 
        className: "bg-[rgba(250,204,21,0.15)] text-[#facc15] border border-[rgba(250,204,21,0.3)]" 
      };
    }
    if (!hasNumbers || !hasGroup) {
      return { 
        label: "Pending Setup", 
        className: "bg-[rgba(250,204,21,0.15)] text-[#facc15] border border-[rgba(250,204,21,0.3)]" 
      };
    }

    // Check actual token validity from health data
    if (tokenData && tokenData.valid === false) {
      return {
        label: "Token Expired",
        className: "bg-[rgba(248,113,113,0.15)] text-[#f87171] border border-[rgba(248,113,113,0.3)]"
      };
    }

    // Check actual Meta API reachability from health data
    if (healthData && !healthData.metaApi.reachable) {
      return {
        label: "API Unreachable",
        className: "bg-[rgba(248,113,113,0.15)] text-[#f87171] border border-[rgba(248,113,113,0.3)]"
      };
    }

    // If health data hasn't loaded yet, show a pending state
    if (!healthData && !tokenData) {
      return {
        label: "Checking...",
        className: "bg-[rgba(156,163,175,0.15)] text-[#9ca3af] border border-[rgba(156,163,175,0.3)]"
      };
    }

    return { 
      label: "Connected", 
      className: "bg-[rgba(74,222,128,0.15)] text-[#4ade80] border border-[rgba(74,222,128,0.3)]" 
    };
  }, [data, form, healthData, tokenData]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        enabled: form.enabled,
        notifyClockIn: form.notifyClockIn,
        notifyClockOut: form.notifyClockOut,
        notifyMissed: form.notifyMissed,
        notifyManualOverride: form.notifyManualOverride,
      };
      if (form.phoneNumber.trim()) payload.phoneNumber = form.phoneNumber.trim();
      if (form.businessAccountId.trim()) payload.businessAccountId = form.businessAccountId.trim();
      if (form.groupJid.trim()) payload.groupJid = form.groupJid.trim();
      if (form.accessToken.trim()) payload.accessToken = form.accessToken.trim();

      const method = data ? "PUT" : "POST";
      const res = await apiRequest(method, "/api/integrations/whatsapp", payload);
      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(errorText || "Failed to save WhatsApp settings");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/whatsapp"] });
      // Clear sensitive fields after save
      setForm((prev) => ({ ...prev, accessToken: "" }));
      toast({
        title: "Saved",
        description: "WhatsApp integration settings updated.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Save failed",
        description: error.message || "Failed to update WhatsApp settings.",
        variant: "destructive",
      });
    },
  });

  const testMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {};
      if (form.phoneNumber.trim()) payload.phoneNumber = form.phoneNumber.trim();
      if (form.businessAccountId.trim()) payload.businessAccountId = form.businessAccountId.trim();
      if (form.groupJid.trim()) payload.groupJid = form.groupJid.trim();
      if (form.accessToken.trim()) payload.accessToken = form.accessToken.trim();

      const res = await apiRequest("POST", "/api/integrations/whatsapp/test", payload);
      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(errorText || "Test connection failed");
      }
      return res.json() as Promise<TestConnectionResult>;
    },
    onSuccess: (result) => {
      setTestResult(result);
      if (result.success) {
        toast({
          title: "Connection Successful",
          description: result.message,
        });
      } else {
        toast({
          title: "Connection Failed",
          description: result.message,
          variant: "destructive",
        });
      }
    },
    onError: (error: any) => {
      setTestResult({ success: false, message: error.message || "Test failed" });
      toast({
        title: "Test Failed",
        description: error.message || "Connection test failed.",
        variant: "destructive",
      });
    },
  });

  return (
    <div className="space-y-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <Card className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
        <CardHeader className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-[10px] bg-[rgba(47,140,255,0.15)] p-2">
                <MessageCircle className="h-5 w-5 text-[#76b4ff]" />
              </div>
              <div>
                <CardTitle className="text-[#f9faff]">WhatsApp Integration</CardTitle>
                <CardDescription className="text-[#c3c8d9]">
                  Send attendance notifications via Meta Cloud API.
                </CardDescription>
              </div>
            </div>
            <span className={`text-xs font-medium px-2.5 py-1 rounded-md ${status.className}`}>{status.label}</span>
          </div>
          <div className="flex items-center justify-between rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.6)] px-4 py-3">
            <div>
              <p className="text-sm text-[#f9faff]">Enable WhatsApp</p>
              <p className="text-xs text-[#8a90a3]">Turn on sending for attendance events.</p>
            </div>
            <Switch
              checked={form.enabled}
              onCheckedChange={(checked) => setForm((prev) => ({ ...prev, enabled: checked }))}
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Credentials Section */}
          <div className="space-y-4">
            <h3 className="text-sm font-medium text-[#f9faff]">API Credentials</h3>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <label className="text-xs text-[#c3c8d9]">Phone Number ID</label>
                <Input
                  value={form.phoneNumber}
                  onChange={(event) => setForm((prev) => ({ ...prev, phoneNumber: event.target.value }))}
                  placeholder={placeholders.phoneNumber || "Enter phone number ID"}
                  className="h-[44px] bg-[rgba(14,22,42,0.7)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs text-[#c3c8d9]">Business Account ID</label>
                <Input
                  value={form.businessAccountId}
                  onChange={(event) => setForm((prev) => ({ ...prev, businessAccountId: event.target.value }))}
                  placeholder={placeholders.businessAccountId || "Enter business account ID"}
                  className="h-[44px] bg-[rgba(14,22,42,0.7)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs text-[#c3c8d9]">Group JID / Recipient</label>
                <Input
                  value={form.groupJid}
                  onChange={(event) => setForm((prev) => ({ ...prev, groupJid: event.target.value }))}
                  placeholder={placeholders.groupJid || "1203...@g.us or phone number"}
                  className="h-[44px] bg-[rgba(14,22,42,0.7)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs text-[#c3c8d9]">Access Token</label>
                <div className="relative">
                  <Input
                    type={showAccessToken ? "text" : "password"}
                    value={form.accessToken}
                    onChange={(event) => setForm((prev) => ({ ...prev, accessToken: event.target.value }))}
                    placeholder={data?.accessTokenConfigured ? "Token configured (enter new to update)" : "Enter access token"}
                    className="h-[44px] bg-[rgba(14,22,42,0.7)] border-[rgba(38,52,83,0.5)] text-[#f9faff] pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAccessToken(!showAccessToken)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8a90a3] hover:text-[#f9faff]"
                  >
                    {showAccessToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Test Connection */}
          <div className="flex items-center gap-4 rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.6)] px-4 py-3">
            <PurpleLiquidButton
              onClick={() => testMutation.mutate()}
              disabled={testMutation.isPending}
              height={40}
              borderRadius={10}
              icon={testMutation.isPending ? Loader2 : undefined}
              iconSize={16}
              className={testMutation.isPending ? "[&_svg]:animate-spin" : ""}
            >
              {testMutation.isPending ? "Testing..." : "Test Connection"}
            </PurpleLiquidButton>
            {testResult && (
              <div className="flex items-start gap-2">
                {testResult.success ? (
                  <CheckCircle className="h-4 w-4 mt-0.5 text-green-500 shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 mt-0.5 text-red-500 shrink-0" />
                )}
                <div>
                  <span className={`text-sm ${testResult.success ? "text-green-400" : "text-red-400"}`}>
                    {testResult.message}
                  </span>
                  {testResult.error && !testResult.success && (
                    <p className="text-xs text-[#8a90a3] mt-1">
                      {testResult.error}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Notification Controls */}
          <div className="space-y-4">
            <h3 className="text-sm font-medium text-[#f9faff]">Notification Events</h3>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-4">
              <div className="flex items-center justify-between rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.6)] px-4 py-3">
                <div>
                  <p className="text-sm text-[#f9faff]">Clock In</p>
                  <p className="text-xs text-[#8a90a3]">Notify on punch in.</p>
                </div>
                <Switch
                  checked={form.notifyClockIn}
                  onCheckedChange={(checked) => setForm((prev) => ({ ...prev, notifyClockIn: checked }))}
                />
              </div>
              <div className="flex items-center justify-between rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.6)] px-4 py-3">
                <div>
                  <p className="text-sm text-[#f9faff]">Clock Out</p>
                  <p className="text-xs text-[#8a90a3]">Notify on punch out.</p>
                </div>
                <Switch
                  checked={form.notifyClockOut}
                  onCheckedChange={(checked) => setForm((prev) => ({ ...prev, notifyClockOut: checked }))}
                />
              </div>
              <div className="flex items-center justify-between rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.6)] px-4 py-3">
                <div>
                  <p className="text-sm text-[#f9faff]">Missed Punch</p>
                  <p className="text-xs text-[#8a90a3]">Notify for missed.</p>
                </div>
                <Switch
                  checked={form.notifyMissed}
                  onCheckedChange={(checked) => setForm((prev) => ({ ...prev, notifyMissed: checked }))}
                />
              </div>
              <div className="flex items-center justify-between rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.6)] px-4 py-3">
                <div>
                  <p className="text-sm text-[#f9faff]">Manual Edits</p>
                  <p className="text-xs text-[#8a90a3]">Notify on overrides.</p>
                </div>
                <Switch
                  checked={form.notifyManualOverride}
                  onCheckedChange={(checked) => setForm((prev) => ({ ...prev, notifyManualOverride: checked }))}
                />
              </div>
            </div>
          </div>

          {/* Status & Save */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="space-y-1">
              <p className="text-xs text-[#8a90a3]">
                {data?.accessTokenConfigured
                  ? "Access token is configured and stored securely."
                  : "Access token not configured. Enter it above to enable notifications."}
              </p>
              <p className="text-xs text-[#8a90a3]">
                Template status: {data?.templateStatus || "pending"}
              </p>

            </div>
            <PurpleLiquidButton
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending || isLoading}
              height={42}
              borderRadius={12}
            >
              {saveMutation.isPending ? "Saving..." : "Save Settings"}
            </PurpleLiquidButton>
          </div>
        </CardContent>
      </Card>

      {/* Enterprise Hardening Panels (Phase 8) */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Token Management Panel */}
        <Card className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-[#76b4ff]" />
              <CardTitle className="text-sm text-[#f9faff]">Token Management</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#8a90a3]">Token Status</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-md ${
                  tokenData?.valid 
                    ? "bg-[rgba(74,222,128,0.15)] text-[#4ade80] border border-[rgba(74,222,128,0.3)]" 
                    : "bg-[rgba(248,113,113,0.15)] text-[#f87171] border border-[rgba(248,113,113,0.3)]"
                }`}>
                  {tokenData?.valid ? "Valid" : "Invalid/Missing"}
                </span>
              </div>
              {tokenData?.expiresAt && (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#8a90a3]">Expires In</span>
                  <span className={`text-xs font-medium ${
                    (tokenData.daysUntilExpiry ?? 0) <= 7 ? "text-yellow-400" : "text-[#f9faff]"
                  }`}>
                    {tokenData.daysUntilExpiry} days
                  </span>
                </div>
              )}
              {tokenData?.lastRotatedAt && (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#8a90a3]">Last Rotated</span>
                  <span className="text-xs text-[#f9faff]">
                    {new Date(tokenData.lastRotatedAt).toLocaleDateString()}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#8a90a3]">Auto Rotation</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-md ${
                  tokenData?.rotationEnabled 
                    ? "bg-[rgba(74,222,128,0.15)] text-[#4ade80] border border-[rgba(74,222,128,0.3)]" 
                    : "bg-[rgba(156,163,175,0.15)] text-[#9ca3af] border border-[rgba(156,163,175,0.3)]"
                }`}>
                  {tokenData?.rotationEnabled ? "Enabled" : "Disabled"}
                </span>
              </div>
            </div>
            {tokenData?.valid === false && (
              <div className="flex items-center gap-2 rounded-md bg-red-500/10 p-2">
                <XCircle className="h-4 w-4 text-red-400" />
                <span className="text-xs text-red-400">
                  Access token expired or invalid. Messages will fail until you enter a new token or rotate.
                </span>
              </div>
            )}
            {tokenData?.valid && tokenData?.daysUntilExpiry !== null && (tokenData?.daysUntilExpiry ?? 0) <= 7 && (
              <div className="flex items-center gap-2 rounded-md bg-yellow-500/10 p-2">
                <AlertTriangle className="h-4 w-4 text-yellow-400" />
                <span className="text-xs text-yellow-400">Token expiring soon! {tokenData.daysUntilExpiry} days remaining.</span>
              </div>
            )}
            <PurpleLiquidButton
              onClick={() => rotateTokenMutation.mutate()}
              disabled={rotateTokenMutation.isPending}
              width="100%"
              height={38}
              borderRadius={10}
              icon={rotateTokenMutation.isPending ? Loader2 : RefreshCw}
              iconSize={14}
              className={rotateTokenMutation.isPending ? "[&_svg]:animate-spin" : ""}
            >
              {rotateTokenMutation.isPending ? "Rotating..." : "Rotate Token"}
            </PurpleLiquidButton>
          </CardContent>
        </Card>

        {/* Usage/Billing Panel */}
        <Card className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#76b4ff]" />
              <CardTitle className="text-sm text-[#f9faff]">Usage & Billing</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#8a90a3]">Messages This Month</span>
                <span className="text-sm font-medium text-[#f9faff]">
                  {usageData?.messagesSent ?? 0}
                  {usageData?.monthlyLimit && usageData.monthlyLimit > 0 && (
                    <span className="text-[#8a90a3]"> / {usageData.monthlyLimit}</span>
                  )}
                </span>
              </div>
              {usageData?.monthlyLimit && usageData.monthlyLimit > 0 && (
                <div className="space-y-1">
                  <Progress 
                    value={Math.min(usageData.usagePercent, 100)} 
                    className="h-2"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#8a90a3]">
                      {usageData.usagePercent}% used
                    </span>
                    <span className="text-xs text-[#8a90a3]">
                      Resets in {usageData.daysUntilReset} days
                    </span>
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#8a90a3]">WhatsApp Enabled</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-md ${
                  usageData?.whatsappEnabled 
                    ? "bg-[rgba(74,222,128,0.15)] text-[#4ade80] border border-[rgba(74,222,128,0.3)]" 
                    : "bg-[rgba(156,163,175,0.15)] text-[#9ca3af] border border-[rgba(156,163,175,0.3)]"
                }`}>
                  {usageData?.whatsappEnabled ? "Yes" : "No"}
                </span>
              </div>
            </div>
            {usageData?.usagePercent && usageData.usagePercent >= 80 && (
              <div className="flex items-center gap-2 rounded-md bg-yellow-500/10 p-2">
                <AlertTriangle className="h-4 w-4 text-yellow-400" />
                <span className="text-xs text-yellow-400">
                  {usageData.usagePercent >= 100 ? "Limit reached!" : "Approaching limit"}
                </span>
              </div>
            )}
            {!usageData?.whatsappEnabled && (
              <PurpleLiquidButton
                width="100%"
                height={38}
                borderRadius={10}
              >
                Upgrade Plan
              </PurpleLiquidButton>
            )}
          </CardContent>
        </Card>

        {/* Health Status Panel */}
        <Card className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#76b4ff]" />
                <CardTitle className="text-sm text-[#f9faff]">Health Status</CardTitle>
              </div>
              {healthLoading && <Loader2 className="h-3 w-3 animate-spin text-[#8a90a3]" />}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#8a90a3]">Meta API</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-md flex items-center gap-1.5 ${
                  healthData?.metaApi.reachable 
                    ? "bg-[rgba(74,222,128,0.15)] text-[#4ade80] border border-[rgba(74,222,128,0.3)]" 
                    : "bg-[rgba(248,113,113,0.15)] text-[#f87171] border border-[rgba(248,113,113,0.3)]"
                }`}>
                  {healthData?.metaApi.reachable ? (
                    <CheckCircle className="h-3 w-3" />
                  ) : (
                    <XCircle className="h-3 w-3" />
                  )}
                  {healthData?.metaApi.reachable ? `${healthData.metaApi.latencyMs}ms` : "Unreachable"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#8a90a3]">Access Token</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-md flex items-center gap-1.5 ${
                  healthData?.token.valid 
                    ? "bg-[rgba(74,222,128,0.15)] text-[#4ade80] border border-[rgba(74,222,128,0.3)]" 
                    : "bg-[rgba(248,113,113,0.15)] text-[#f87171] border border-[rgba(248,113,113,0.3)]"
                }`}>
                  {healthData?.token.valid ? (
                    <CheckCircle className="h-3 w-3" />
                  ) : (
                    <XCircle className="h-3 w-3" />
                  )}
                  {healthData?.token.valid 
                    ? (healthData.token.daysUntilExpiry != null ? `Valid (${healthData.token.daysUntilExpiry}d)` : "Valid")
                    : "Expired / Invalid"
                  }
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#8a90a3]">Rate Limiter</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-md flex items-center gap-1.5 ${
                  healthData?.redis.connected || healthData?.redis.type === "memory"
                    ? "bg-[rgba(74,222,128,0.15)] text-[#4ade80] border border-[rgba(74,222,128,0.3)]" 
                    : "bg-[rgba(250,204,21,0.15)] text-[#facc15] border border-[rgba(250,204,21,0.3)]"
                }`}>
                  <CheckCircle className="h-3 w-3" />
                  {healthData?.redis.type === "redis" ? "Redis" : "In-Memory"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#8a90a3]">Queue</span>
                <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-[rgba(156,163,175,0.15)] text-[#c3c8d9] border border-[rgba(156,163,175,0.3)]">
                  {healthData?.queue.pending ?? 0} pending
                </span>
              </div>
            </div>
            {healthData && !healthData.metaApi.reachable && !healthData.token.valid && (
              <div className="flex items-center gap-2 rounded-md bg-red-500/10 p-2">
                <AlertTriangle className="h-4 w-4 text-red-400" />
                <span className="text-xs text-red-400">
                  Token expired and Meta API unreachable. Update your access token to resume notifications.
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* WhatsApp Logs Viewer */}
      <WhatsAppLogsViewer />
    </div>
  );
}
