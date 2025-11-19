import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { RefreshCw, CheckCircle, XCircle, Wifi, WifiOff, Activity, Fingerprint } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { format } from "date-fns";
import type { SyncLog } from "@shared/schema";
import { DeviceDiagnostics } from "@/components/device-diagnostics";
import { ManualDeviceUser } from "@/components/manual-device-user";
import { ManualBitrixSync } from "@/components/manual-bitrix-sync";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Link } from "wouter";

type BiometricDevice = {
  id: number;
  deviceName: string;
  deviceModel: string;
  ipAddress: string;
  port: number;
  isOnline: boolean;
  isActive: boolean;
  connectionStatus: string;
  lastSyncAt?: string;
  lastSyncStatus?: string;
  firmwareVersion?: string;
  location?: string;
};

export default function Integrations() {
  const { toast } = useToast();
  const [showBitrixSyncConfirm, setShowBitrixSyncConfirm] = useState(false);
  const [showDeviceSyncConfirm, setShowDeviceSyncConfirm] = useState(false);

  // Fetch biometric devices from the Devices API
  const { data: devices = [], isLoading: deviceLoading } = useQuery<BiometricDevice[]>({
    queryKey: ["/api/biometric-devices"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/biometric-devices");
      if (!res.ok) {
        if (res.status === 403) {
          return []; // Return empty array if no permission
        }
        throw new Error("Failed to fetch devices");
      }
      return await res.json();
    },
    refetchInterval: 20000, // Refetch every 20 seconds to monitor device connection
  });

  // Get the first active device or the first device
  const primaryDevice = devices.find(d => d.isActive) || devices[0];

  const { data: syncLogs, isLoading: logsLoading } = useQuery<SyncLog[]>({
    queryKey: ["/api/sync/logs"],
  });

  const syncMutation = useMutation({
    mutationFn: async (type: string) => {
      return await apiRequest("POST", `/api/sync/${type}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sync/logs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({
        title: "Sync Started",
        description: "Data synchronization has been initiated",
      });
    },
    onError: () => {
      toast({
        title: "Sync Failed",
        description: "Failed to start synchronization",
        variant: "destructive",
      });
    },
  });

  const deviceSyncMutation = useMutation({
    mutationFn: async (deviceId: number) => {
      return await apiRequest("POST", `/api/biometric-devices/${deviceId}/sync-attendance`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      toast({
        title: "Device Sync Complete",
        description: "Attendance data synced from biometric device",
      });
    },
    onError: () => {
      toast({
        title: "Device Sync Failed",
        description: "Failed to sync with biometric device",
        variant: "destructive",
      });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold text-foreground" data-testid="heading-integrations">
          Integrations
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Manage connections with Bitrix24 and ZKTeco K50 device
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-lg font-semibold">Bitrix24 Integration</CardTitle>
                <CardDescription className="mt-1">
                  Sync employee data with your Bitrix24 CRM
                </CardDescription>
              </div>
              <div className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center">
                <Activity className="w-6 h-6 text-primary" />
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between p-4 rounded-lg border border-border">
              <div>
                <p className="text-sm font-medium text-foreground">Connection Status</p>
                <p className="text-xs text-muted-foreground mt-1">Webhook configured</p>
              </div>
              <Badge variant="default" className="gap-2">
                <CheckCircle className="w-3 h-3" />
                Connected
              </Badge>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Last Sync</span>
                <span className="font-mono text-foreground">
                  {syncLogs && syncLogs.length > 0
                    ? format(new Date(syncLogs[0].createdAt), "MMM dd, hh:mm a")
                    : "Never"}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Auto Sync</span>
                <Badge variant="secondary">Enabled</Badge>
              </div>
            </div>

            <div className="flex gap-3 pt-4 border-t border-border">
              <Button
                className="flex-1"
                onClick={() => setShowBitrixSyncConfirm(true)}
                disabled={syncMutation.isPending}
                data-testid="button-sync-bitrix24"
              >
                <RefreshCw className={`w-4 h-4 mr-2 ${syncMutation.isPending ? "animate-spin" : ""}`} />
                Sync Now
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-lg font-semibold">Biometric Devices</CardTitle>
                <CardDescription className="mt-1">
                  Manage and monitor your biometric attendance devices
                </CardDescription>
              </div>
              <div className="w-12 h-12 rounded-lg bg-blue-600/10 flex items-center justify-center">
                {primaryDevice?.isOnline ? (
                  <Wifi className="w-6 h-6 text-blue-600" />
                ) : (
                  <WifiOff className="w-6 h-6 text-muted-foreground" />
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {deviceLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : devices.length === 0 ? (
              <div className="text-center py-6">
                <Fingerprint className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm text-muted-foreground mb-4">No biometric devices configured</p>
                <Link href="/settings?tab=devices">
                  <Button variant="outline" size="sm">
                    Configure Devices
                  </Button>
                </Link>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between p-4 rounded-lg border border-border">
                  <div>
                    <p className="text-sm font-medium text-foreground">Device Status</p>
                    <p className="text-xs text-muted-foreground mt-1 font-mono">
                      {primaryDevice?.ipAddress ? `${primaryDevice.ipAddress}:${primaryDevice.port}` : "Not configured"}
                    </p>
                  </div>
                  <Badge
                    variant={primaryDevice?.isOnline ? "default" : "secondary"}
                    className="gap-2"
                  >
                    {primaryDevice?.isOnline ? (
                      <>
                        <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                        Online
                      </>
                    ) : (
                      <>
                        <div className="w-2 h-2 rounded-full bg-gray-500" />
                        Offline
                      </>
                    )}
                  </Badge>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Device Name</span>
                    <span className="font-medium text-foreground">
                      {primaryDevice?.deviceName || "Unknown"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Model</span>
                    <span className="font-medium text-foreground">
                      {primaryDevice?.deviceModel || "Unknown"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Last Sync</span>
                    <span className="font-mono text-foreground">
                      {primaryDevice?.lastSyncAt
                        ? format(new Date(primaryDevice.lastSyncAt), "MMM dd, hh:mm a")
                        : "Never"}
                    </span>
                  </div>
                  {primaryDevice?.firmwareVersion && (
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Firmware</span>
                      <span className="font-mono text-foreground">
                        {primaryDevice.firmwareVersion}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Total Devices</span>
                    <Badge variant="secondary">{devices.length}</Badge>
                  </div>
                </div>

                <div className="flex gap-3 pt-4 border-t border-border">
                  <Button
                    className="flex-1"
                    onClick={() => primaryDevice && setShowDeviceSyncConfirm(true)}
                    disabled={deviceSyncMutation.isPending || !primaryDevice?.isOnline}
                    data-testid="button-sync-device"
                  >
                    <RefreshCw className={`w-4 h-4 mr-2 ${deviceSyncMutation.isPending ? "animate-spin" : ""}`} />
                    Sync Attendance
                  </Button>
                  <Link href="/settings?tab=devices">
                    <Button variant="outline" size="sm">
                      Manage Devices
                    </Button>
                  </Link>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Device Diagnostics */}
      <DeviceDiagnostics />

      {/* Manual Integration Tools */}
      <div>
        <h2 className="text-2xl font-semibold text-foreground mb-1">
          Manual Integration Tools
        </h2>
        <p className="text-sm text-muted-foreground mb-6">
          Use these tools when automatic sync is unavailable or for manual data entry
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ManualDeviceUser />
          <ManualBitrixSync />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-semibold">Sync History</CardTitle>
        </CardHeader>
        <CardContent>
          {logsLoading ? (
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : syncLogs && syncLogs.length > 0 ? (
            <div className="space-y-3" data-testid="list-sync-logs">
              {syncLogs.slice(0, 10).map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between p-4 rounded-lg border border-border hover-elevate"
                >
                  <div className="flex items-center gap-3">
                    {log.status === "success" ? (
                      <CheckCircle className="w-5 h-5 text-green-600" />
                    ) : log.status === "failed" ? (
                      <XCircle className="w-5 h-5 text-destructive" />
                    ) : (
                      <RefreshCw className="w-5 h-5 text-muted-foreground animate-spin" />
                    )}
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        {log.syncType.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {log.recordsProcessed} records • {format(new Date(log.createdAt), "MMM dd, hh:mm a")}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant={
                      log.status === "success"
                        ? "default"
                        : log.status === "failed"
                        ? "destructive"
                        : "secondary"
                    }
                  >
                    {log.status}
                  </Badge>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-12">
              <RefreshCw className="h-12 w-12 text-muted-foreground mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No sync history yet</p>
            </div>
          )}
        </CardContent>
      </Card>
      
      <ConfirmDialog
        open={showBitrixSyncConfirm}
        onOpenChange={setShowBitrixSyncConfirm}
        onConfirm={() => syncMutation.mutate("employees")}
        title="Sync with Bitrix24"
        description="Are you sure you want to sync all employee data with Bitrix24 CRM? This will update employee records in your CRM system and may take a few moments to complete."
        confirmText="Sync Now"
      />
      
      <ConfirmDialog
        open={showDeviceSyncConfirm}
        onOpenChange={setShowDeviceSyncConfirm}
        onConfirm={() => {
          if (primaryDevice) {
            deviceSyncMutation.mutate(primaryDevice.id);
          }
        }}
        title="Sync with Biometric Device"
        description={`Are you sure you want to sync attendance data from ${primaryDevice?.deviceName || "the biometric device"}? This will fetch all recent attendance records and update the database.`}
        confirmText="Sync Now"
      />
    </div>
  );
}
