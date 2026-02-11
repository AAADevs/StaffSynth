import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type WhatsAppIntegrationResponse = {
  enabled: boolean;
  provider: string;
  phoneNumberMasked?: string | null;
  groupJidMasked?: string | null;
  notifyClockIn: boolean;
  notifyClockOut: boolean;
  notifyMissed: boolean;
  templateApproved: boolean;
  accessTokenConfigured: boolean;
};

type FormState = {
  enabled: boolean;
  phoneNumber: string;
  groupJid: string;
  notifyClockIn: boolean;
  notifyClockOut: boolean;
  notifyMissed: boolean;
};

export default function Integrations() {
  const { toast } = useToast();
  const [form, setForm] = useState<FormState>({
    enabled: false,
    phoneNumber: "",
    groupJid: "",
    notifyClockIn: true,
    notifyClockOut: true,
    notifyMissed: true,
  });
  const [placeholders, setPlaceholders] = useState<{ phoneNumber: string; groupJid: string }>({
    phoneNumber: "",
    groupJid: "",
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
      groupJid: "",
      notifyClockIn: data.notifyClockIn ?? true,
      notifyClockOut: data.notifyClockOut ?? true,
      notifyMissed: data.notifyMissed ?? true,
    });
    setPlaceholders({
      phoneNumber: data.phoneNumberMasked || "",
      groupJid: data.groupJidMasked || "",
    });
  }, [data]);

  const status = useMemo(() => {
    if (!form.enabled) {
      return { label: "Disabled", variant: "destructive" as const };
    }

    const hasNumbers = Boolean((data?.phoneNumberMasked && data.phoneNumberMasked !== "") || form.phoneNumber);
    const hasGroup = Boolean((data?.groupJidMasked && data.groupJidMasked !== "") || form.groupJid);
    if (!data?.accessTokenConfigured || !hasNumbers || !hasGroup) {
      return { label: "Pending", variant: "secondary" as const };
    }

    return { label: "Connected", variant: "default" as const };
  }, [data, form]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        enabled: form.enabled,
        notifyClockIn: form.notifyClockIn,
        notifyClockOut: form.notifyClockOut,
        notifyMissed: form.notifyMissed,
      };
      if (form.phoneNumber.trim()) payload.phoneNumber = form.phoneNumber.trim();
      if (form.groupJid.trim()) payload.groupJid = form.groupJid.trim();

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
            <Badge variant={status.variant}>{status.label}</Badge>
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
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-2">
              <label className="text-xs text-[#c3c8d9]">Bot Number / Phone ID</label>
              <Input
                value={form.phoneNumber}
                onChange={(event) => setForm((prev) => ({ ...prev, phoneNumber: event.target.value }))}
                placeholder={placeholders.phoneNumber || "Phone number id"}
                className="h-[44px] bg-[rgba(14,22,42,0.7)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs text-[#c3c8d9]">Group JID</label>
              <Input
                value={form.groupJid}
                onChange={(event) => setForm((prev) => ({ ...prev, groupJid: event.target.value }))}
                placeholder={placeholders.groupJid || "1203...@g.us"}
                className="h-[44px] bg-[rgba(14,22,42,0.7)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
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
                <p className="text-xs text-[#8a90a3]">Notify for missed punches.</p>
              </div>
              <Switch
                checked={form.notifyMissed}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, notifyMissed: checked }))}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#8a90a3]">
                {data?.accessTokenConfigured
                  ? "Access token is configured and stored securely."
                  : "Access token missing. Add it via server env or API."}
              </p>
              <p className="text-xs text-[#8a90a3]">
                {data?.templateApproved ? "Template status: approved." : "Template status: pending approval."}
              </p>
            </div>
            <Button
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending || isLoading}
              className="bg-[#2f8cff] text-white hover:bg-[#2b7be0]"
            >
              {saveMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
