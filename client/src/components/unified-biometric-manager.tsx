import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import type { Employee } from "@shared/schema";
import { invalidateAttendanceQueries } from "@/lib/attendance-sync";
import {
  UserPlus,
  UserMinus,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Activity,
  AlertTriangle,
  WifiOff,
  Network,
  Info,
  Download,
  Hash,
  Database,
  Link,
} from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { format } from "date-fns";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type EmployeeSyncStatus = {
  id: number;
  employeeId: string;
  firstName: string;
  lastName: string;
  biometricId: string | null;
  isSynced: boolean;
  hasUsedDevice: boolean;
  lastAttendanceDate: string | null;
};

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

interface DiagnosticsResult {
  configured: boolean;
  configDetails: {
    ip: string;
    port: number;
    timeout: number;
  };
  connectivity: {
    canConnect: boolean;
    responseTime?: number;
    error?: string;
  };
  deviceInfo?: {
    firmwareVersion?: string;
    serialNumber?: string;
  };
  recommendations: string[];
}

export function UnifiedBiometricManager() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("");
  const [showAddConfirm, setShowAddConfirm] = useState(false);
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [activeTab, setActiveTab] = useState("status");
  const [showRebuildConfirm, setShowRebuildConfirm] = useState(false);
  const [mapDeviceUserId, setMapDeviceUserId] = useState<string>("");
  const [mapTargetEmployeeId, setMapTargetEmployeeId] = useState<string>("");
  const [showMapConfirm, setShowMapConfirm] = useState(false);

  // Fetch devices
  const { data: devices = [], isLoading: deviceLoading } = useQuery<BiometricDevice[]>({
    queryKey: ["/api/biometric-devices"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/biometric-devices");
      if (!res.ok) {
        if (res.status === 403) return [];
        throw new Error("Failed to fetch devices");
      }
      return await res.json();
    },
    // No refetchInterval - updates come via Change Streams SSE
    refetchInterval: 30_000, // Auto-refresh every 30 s so online/sync-status stays current
    refetchOnWindowFocus: true, // Keep for safety
  });

  const primaryDevice = devices.find(d => d.isActive) || devices[0];

  // Fetch diagnostics
  const { data: diagnostics, isLoading: diagnosticsLoading, refetch: refetchDiagnostics } = useQuery<DiagnosticsResult>({
    queryKey: ["/api/device/diagnostics"],
    refetchOnWindowFocus: false,
    retry: false,
  });

  // Fetch employees and sync status
  const { data: employees } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  const { data: syncStatus = [], isLoading: syncStatusLoading, refetch: refetchSyncStatus } = useQuery<EmployeeSyncStatus[]>({
    queryKey: ["/api/device/employee-sync-status"],
    refetchOnWindowFocus: false,
  });

  const { data: unmappedUsers = [], isLoading: unmappedLoading, refetch: refetchUnmapped } = useQuery<
    { biometricId: string; occurrences: number; firstSeen: string; lastSeen: string }[]
  >({
    queryKey: ["/api/admin/device-mapping/unmapped"],
    refetchOnWindowFocus: false,
    select: (data: any) => (Array.isArray(data) ? data : (data?.unmapped ?? [])),
  });

  // Mutations
  const addUserMutation = useMutation({
    mutationFn: async (employeeId: number) => {
      const employee = employees?.find((e) => e.id === employeeId);
      if (!employee) throw new Error("Employee not found");

      return await apiRequest("POST", "/api/device/user/add", {
        userId: employee.biometricId || employee.employeeId,
        name: `${employee.firstName} ${employee.lastName}`,
        employeeId: employee.id,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({
        title: "Success",
        description: "User added to device successfully",
      });
      setSelectedEmployeeId("");
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to add user to device",
        variant: "destructive",
      });
    },
  });

  const removeUserMutation = useMutation({
    mutationFn: async (employeeId: number) => {
      const employee = employees?.find((e) => e.id === employeeId);
      if (!employee) throw new Error("Employee not found");

      return await apiRequest("POST", "/api/device/user/remove", {
        userId: employee.biometricId || employee.employeeId,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({
        title: "Success",
        description: "User removed from device successfully",
      });
      setSelectedEmployeeId("");
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to remove user from device",
        variant: "destructive",
      });
    },
  });

  const syncUsersFromDeviceMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/device/sync-users-from-logs");
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.error || "Failed to sync users from device logs");
      }
      return await res.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({
        title: "Sync Complete",
        description: result.message || `Matched ${result.matched} employees from device logs`,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Sync Failed",
        description: error.message || "Failed to sync users from device",
        variant: "destructive",
      });
    },
  });

  const deviceSyncMutation = useMutation({
    mutationFn: async (deviceId: number) => {
      const res = await apiRequest("POST", `/api/biometric-devices/${deviceId}/sync-attendance`);
      if (!res.ok) {
        const errorText = await res.text();
        let errorMessage = "Sync failed";
        try {
          const errorJson = JSON.parse(errorText);
          errorMessage = errorJson.error || errorJson.message || errorMessage;
        } catch {
          errorMessage = errorText || errorMessage;
        }
        throw new Error(errorMessage);
      }
      return await res.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
      void invalidateAttendanceQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
      
      // Check if no new logs detected (success but no records created/updated)
      const hasNewRecords = (result.recordsCreated || 0) > 0 || (result.recordsUpdated || 0) > 0;
      
      if (result.success && result.queued) {
        toast({
          title: "Sync started",
          description: result.message || "Sync is running in the background. Please refresh attendance shortly.",
          variant: "default",
        });
        setTimeout(() => {
          void invalidateAttendanceQueries(queryClient);
          queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
        }, 15000);
      } else if (result.success && !hasNewRecords && (result.recordsProcessed || 0) === 0) {
        // No new logs detected - show neutral info message
        toast({
          title: "No new logs detected",
          description: "No new biometric logs detected yet. Please wait a few seconds and retry.",
          variant: "default",
        });
      } else if (result.success && result.recordsFailed === 0) {
        // SUCCESS: success === true AND recordsFailed === 0
        toast({
          title: "Sync completed successfully",
          description: `Synced successfully: ${result.recordsCreated || 0} created, ${result.recordsUpdated || 0} updated`,
          variant: "default",
        });
      } else if (result.success && result.recordsFailed > 0) {
        // WARNING: success === true AND recordsFailed > 0
        toast({
          title: "Sync completed with warnings",
          description: `Sync completed with ${result.recordsFailed} failure(s). ${result.recordsCreated || 0} created, ${result.recordsUpdated || 0} updated.`,
          variant: "default",
        });
      } else {
        // ERROR: success === false
        toast({
          title: "Sync failed",
          description: result.errors && result.errors.length > 0 
            ? `Sync failed: ${result.errors.slice(0, 3).join('; ')}`
            : "Failed to sync attendance",
          variant: "destructive",
        });
      }
    },
    onError: (error: any) => {
      toast({
        title: "Sync failed",
        description: error.message || "Failed to sync with biometric device",
        variant: "destructive",
      });
    },
  });

  const runDiagnosticsMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest("GET", "/api/device/diagnostics");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/device/diagnostics"] });
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] }); // Update device status badge
    },
  });

  const rebuildMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/attendance/rebuild");
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as any).error || "Rebuild failed");
      }
      return await res.json();
    },
    onSuccess: (result: any) => {
      void invalidateAttendanceQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/device-mapping/unmapped"] });
      toast({
        title: "Rebuild Complete",
        description: `${result.successful} records rebuilt. ${result.failed} failed, ${result.duplicates} duplicates skipped.`,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Rebuild Failed",
        description: error.message || "Failed to rebuild attendance",
        variant: "destructive",
      });
    },
  });

  const mapBiometricIdMutation = useMutation({
    mutationFn: async ({ employeeId, biometricId }: { employeeId: string; biometricId: string }) => {
      const res = await apiRequest("POST", `/api/admin/device-mapping/${employeeId}`, { biometricId });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as any).error || "Mapping failed");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/device-mapping/unmapped"] });
      queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({ title: "Mapped", description: "Biometric ID assigned to employee." });
      setMapDeviceUserId("");
      setMapTargetEmployeeId("");
    },
    onError: (error: any) => {
      toast({ title: "Mapping Failed", description: error.message, variant: "destructive" });
    },
  });

  const selectedEmployee = employees?.find((e) => e.id === parseInt(selectedEmployeeId));
  const syncedEmployees = syncStatus.filter(emp => emp.isSynced);
  const notSyncedEmployees = syncStatus.filter(emp => !emp.isSynced);

  return (
    <div className="space-y-6">
      {/* Device Status Overview */}
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-[14px] leading-[20px] text-[#f9faff] flex items-center gap-2 mb-2" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
              <Network className="h-5 w-5 text-[#b24cff]" />
              Device Connection Status
            </h3>
            <p className="text-[12px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Monitor and manage your biometric device connectivity
            </p>
          </div>
          <Badge
            variant={primaryDevice?.isOnline ? "default" : "secondary"}
            className={`gap-2 ${primaryDevice?.isOnline ? 'bg-[rgba(34,197,94,0.2)] text-[#22c55e] border-[rgba(34,197,94,0.3)]' : 'bg-[rgba(38,52,83,0.5)] text-[#c3c8d9] border-[rgba(38,52,83,0.5)]'}`}
            style={{ fontFamily: "'Aeonik', sans-serif" }}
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
        <div className="space-y-4 pt-4">
          {deviceLoading ? (
            <div className="text-center py-4">
              <RefreshCw className="h-6 w-6 animate-spin text-[#c3c8d9] mx-auto" />
            </div>
          ) : devices.length === 0 ? (
            <div className="text-center py-6">
              <p className="text-sm text-[#c3c8d9] mb-4">No biometric devices configured</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="p-3 border rounded-md">
                  <p className="text-xs text-[#c3c8d9]">Device Name</p>
                  <p className="text-sm font-medium text-[#f9faff]">{primaryDevice?.deviceName || "N/A"}</p>
                </div>
                <div className="p-3 border rounded-md">
                  <p className="text-xs text-[#c3c8d9]">IP Address</p>
                  <p className="text-sm font-mono text-[#f9faff]">{primaryDevice?.ipAddress || "N/A"}</p>
                </div>
                <div className="p-3 border rounded-md">
                  <p className="text-xs text-[#c3c8d9]">Model</p>
                  <p className="text-sm font-medium text-[#f9faff]">{primaryDevice?.deviceModel || "N/A"}</p>
                </div>
                <div className="p-3 border rounded-md">
                  <p className="text-xs text-[#c3c8d9]">Last Sync</p>
                  <p className="text-sm font-mono text-[#f9faff]">
                    {primaryDevice?.lastSyncAt
                      ? format(new Date(primaryDevice.lastSyncAt), "MMM dd, HH:mm")
                      : "Never"}
                  </p>
                </div>
              </div>

              <div className="flex gap-2">
                <PurpleLiquidButton
                  onClick={() => runDiagnosticsMutation.mutate()}
                  disabled={runDiagnosticsMutation.isPending}
                  icon={Activity}
                  iconSize={16}
                  height={32}
                  borderRadius={8}
                >
                  {runDiagnosticsMutation.isPending ? "Running..." : "Run Diagnostics"}
                </PurpleLiquidButton>
                <PurpleLiquidButton
                  onClick={() => primaryDevice && deviceSyncMutation.mutate(primaryDevice.id)}
                  disabled={deviceSyncMutation.isPending || !primaryDevice}
                  icon={Download}
                  iconSize={16}
                  height={32}
                  borderRadius={8}
                >
                  {deviceSyncMutation.isPending ? "Syncing..." : "Sync Now"}
                </PurpleLiquidButton>
                <PurpleLiquidButton
                  onClick={() => setShowRebuildConfirm(true)}
                  disabled={rebuildMutation.isPending}
                  icon={rebuildMutation.isPending ? RefreshCw : Database}
                  iconSize={16}
                  height={32}
                  borderRadius={8}
                >
                  {rebuildMutation.isPending ? "Rebuilding..." : "Rebuild Attendance"}
                </PurpleLiquidButton>
              </div>
              <div className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Automatic sync runs every 30 seconds. Click "Sync Now" for immediate sync.
              </div>
            </>
          )}
        </div>
      </div>

      {/* Diagnostics */}
      {diagnostics && (
        <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
          <h3 className="text-[14px] leading-[20px] text-[#f9faff] flex items-center gap-2 mb-4" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            <Activity className="h-5 w-5 text-[#b24cff]" />
            Device Diagnostics
          </h3>
          <div className="space-y-4 pt-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="flex items-center gap-3 p-4 border border-border rounded-md">
                <div className={`p-2 rounded-full ${diagnostics.configured ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                  {diagnostics.configured ? (
                    <CheckCircle2 className="h-5 w-5 text-green-600" />
                  ) : (
                    <XCircle className="h-5 w-5 text-red-600" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-medium text-[#f9faff]">Configuration</p>
                  <p className="text-xs text-[#c3c8d9]">
                    {diagnostics.configured ? "Valid" : "Invalid"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 p-4 border border-border rounded-md">
                <div className={`p-2 rounded-full ${diagnostics.connectivity.canConnect ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                  {diagnostics.connectivity.canConnect ? (
                    <Network className="h-5 w-5 text-green-600" />
                  ) : (
                    <WifiOff className="h-5 w-5 text-red-600" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-medium text-[#f9faff]">Connectivity</p>
                  <p className="text-xs text-[#c3c8d9]">
                    {diagnostics.connectivity.canConnect ? "Online" : "Offline"}
                  </p>
                </div>
              </div>

              {diagnostics.connectivity.responseTime && (
                <div className="flex items-center gap-3 p-4 border border-border rounded-md">
                  <div className="p-2 rounded-full bg-blue-500/10">
                    <Clock className="h-5 w-5 text-blue-600" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#f9faff]">Response Time</p>
                    <p className="text-xs text-[#c3c8d9]">
                      {diagnostics.connectivity.responseTime}ms
                    </p>
                  </div>
                </div>
              )}

              {diagnostics.deviceInfo?.serialNumber && (
                <div className="flex items-center gap-3 p-4 border border-border rounded-md">
                  <div className="p-2 rounded-full bg-purple-500/10">
                    <Hash className="h-5 w-5 text-purple-600" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#f9faff]">Device Serial#</p>
                    <p className="text-xs text-[#c3c8d9]">
                      {diagnostics.deviceInfo.serialNumber}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {diagnostics.connectivity.error && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="ml-2 text-[#f9faff]">
                  <strong>Connection Error:</strong> {diagnostics.connectivity.error}
                </AlertDescription>
              </Alert>
            )}

            {diagnostics.recommendations.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-sm font-semibold flex items-center gap-2 text-[#f9faff]">
                  <Info className="h-4 w-4" />
                  Recommendations
                </h4>
                <div className="space-y-2">
                  {diagnostics.recommendations.map((rec, index) => (
                    <div
                      key={index}
                      className="relative overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {/* Liquid-button border effect */}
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
                      
                      {/* Background layers */}
                      <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                      <div className="absolute inset-0 bg-gradient-to-b from-[#b24cff] to-[#ff3fbf] opacity-10 z-0 rounded-[10px]" />
                      
                      {/* Content */}
                      <div className="relative z-10 px-4 py-3">
                        <p className="text-sm text-[#f9faff] leading-5" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          {rec}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Employee Management Tabs */}
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="mb-4">
          <h3 className="text-[14px] leading-[20px] text-[#f9faff] flex items-center gap-2 mb-2" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            <UserPlus className="h-5 w-5 text-[#b24cff]" />
            Employee & Device Management
          </h3>
          <p className="text-[12px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Manage employee sync status and device user management
          </p>
        </div>
        <div className="pt-4">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="grid w-full grid-cols-3 bg-[rgba(8,13,31,0.6)] border border-[rgba(38,52,83,0.5)] rounded-[10px] p-1">
              <TabsTrigger
                value="status"
                className="data-[state=active]:bg-[rgba(178,76,255,0.2)] data-[state=active]:text-[#b24cff] text-[#c3c8d9] data-[state=active]:border-[rgba(178,76,255,0.3)] rounded-[8px]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Sync Status
              </TabsTrigger>
              <TabsTrigger
                value="manage"
                className="data-[state=active]:bg-[rgba(178,76,255,0.2)] data-[state=active]:text-[#b24cff] text-[#c3c8d9] data-[state=active]:border-[rgba(178,76,255,0.3)] rounded-[8px]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Manage Users
              </TabsTrigger>
              <TabsTrigger
                value="unmapped"
                className="data-[state=active]:bg-[rgba(178,76,255,0.2)] data-[state=active]:text-[#b24cff] text-[#c3c8d9] data-[state=active]:border-[rgba(178,76,255,0.3)] rounded-[8px]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Unmapped
              </TabsTrigger>
            </TabsList>

            <TabsContent value="status" className="space-y-4 mt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee Sync Status</h3>
                <div className="flex items-center gap-3">
                  <div className="flex gap-2 text-xs">
                    <span className="flex items-center gap-1 text-[#22c55e]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      <CheckCircle2 className="h-3 w-3" />
                      Synced ({syncedEmployees.length})
                    </span>
                    <span className="flex items-center gap-1 text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      <XCircle className="h-3 w-3" />
                      Not Synced ({notSyncedEmployees.length})
                    </span>
                  </div>
                  <PurpleLiquidButton
                    onClick={() => syncUsersFromDeviceMutation.mutate()}
                    disabled={syncUsersFromDeviceMutation.isPending}
                    icon={syncUsersFromDeviceMutation.isPending ? RefreshCw : RefreshCw}
                    iconSize={14}
                    height={32}
                    borderRadius={8}
                    className={syncUsersFromDeviceMutation.isPending ? "opacity-50 cursor-not-allowed" : ""}
                  >
                    {syncUsersFromDeviceMutation.isPending ? "Syncing..." : "Sync from Device"}
                  </PurpleLiquidButton>
                </div>
              </div>

              {syncStatusLoading ? (
                <div className="text-center py-4 text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Loading sync status...
                </div>
              ) : syncStatus.length === 0 ? (
                <div className="text-center py-4 text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  No employees found
                </div>
              ) : (
                <div className="border border-[rgba(38,52,83,0.5)] rounded-md max-h-96 overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-[rgba(38,52,83,0.5)]">
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee ID</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Biometric ID</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Status</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Last Attendance</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {syncStatus.map((emp, index) => (
                        <TableRow key={`sync-${emp.id}-${index}`} className={`border-[rgba(38,52,83,0.5)] ${index % 2 === 0 ? 'bg-[rgba(38,52,83,0.3)]' : 'bg-[rgba(20,27,43,0.3)]'}`}>
                          <TableCell className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {emp.firstName} {emp.lastName}
                          </TableCell>
                          <TableCell className="font-mono text-sm text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{emp.employeeId}</TableCell>
                          <TableCell className="font-mono text-sm text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {emp.biometricId || (
                              <span className="text-[#c3c8d9]">Not set</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {emp.isSynced ? (
                              <Badge className="bg-[rgba(34,197,94,0.2)] text-[#22c55e] border border-[rgba(34,197,94,0.3)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                Synced
                              </Badge>
                            ) : (
                              <Badge className="bg-[rgba(255,62,122,0.2)] text-[#ff3e7a] border border-[rgba(255,62,122,0.3)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                <XCircle className="h-3 w-3 mr-1" />
                                Not Synced
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {emp.lastAttendanceDate ? (
                              <div className="flex items-center gap-1">
                                <Clock className="h-3 w-3" />
                                {format(new Date(emp.lastAttendanceDate), "MMM dd, yyyy")}
                              </div>
                            ) : (
                              <span>Never</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>

            <TabsContent value="manage" className="space-y-4 mt-4">
              <div>
                <label className="text-sm font-medium mb-2 block text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Select Employee</label>
                <Select value={selectedEmployeeId} onValueChange={setSelectedEmployeeId}>
                  <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    <SelectValue placeholder="Choose employee" />
                  </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                    {employees?.map((emp) => (
                      <SelectItem key={emp.id} value={emp.id.toString()} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {emp.firstName} {emp.lastName}
                        {emp.biometricId && (
                          <Badge className="ml-2 bg-[rgba(178,76,255,0.2)] text-[#b24cff] border border-[rgba(178,76,255,0.3)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            ID: {emp.biometricId}
                          </Badge>
                        )}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedEmployee && (
                <div className="p-4 bg-[rgba(8,13,31,0.6)] border border-[rgba(38,52,83,0.5)] rounded-md space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Name:</span>
                    <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {selectedEmployee.firstName} {selectedEmployee.lastName}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee ID:</span>
                    <span className="font-mono text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{selectedEmployee.employeeId}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Biometric ID:</span>
                    <span className="font-mono text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {selectedEmployee.biometricId || "Not set"}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex gap-3 pt-4 border-t border-[rgba(38,52,83,0.5)]">
                <PurpleLiquidButton
                  onClick={() => setShowAddConfirm(true)}
                  disabled={!selectedEmployeeId || addUserMutation.isPending || removeUserMutation.isPending}
                  icon={addUserMutation.isPending ? RefreshCw : UserPlus}
                  iconSize={16}
                  height={36}
                  borderRadius={10}
                  className="flex-1"
                >
                  {addUserMutation.isPending ? "Adding..." : "Add to Device"}
                </PurpleLiquidButton>
                <Button
                  onClick={() => setShowRemoveConfirm(true)}
                  disabled={!selectedEmployeeId || addUserMutation.isPending || removeUserMutation.isPending}
                  variant="destructive"
                  className="flex-1 bg-[rgba(255,62,122,0.2)] hover:bg-[rgba(255,62,122,0.3)] text-[#ff3e7a] border border-[rgba(255,62,122,0.3)] h-[36px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  {removeUserMutation.isPending ? (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      Removing...
                    </>
                  ) : (
                    <>
                      <UserMinus className="h-4 w-4 mr-2" />
                      Remove from Device
                    </>
                  )}
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="unmapped" className="space-y-4 mt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Unmapped Device Users</h3>
                <PurpleLiquidButton
                  onClick={() => void refetchUnmapped()}
                  icon={RefreshCw}
                  iconSize={14}
                  height={32}
                  borderRadius={8}
                >
                  Refresh
                </PurpleLiquidButton>
              </div>
              {unmappedLoading ? (
                <div className="text-center py-4 text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loading...</div>
              ) : unmappedUsers.length === 0 ? (
                <div className="text-center py-6">
                  <CheckCircle2 className="h-8 w-8 text-[#22c55e] mx-auto mb-2" />
                  <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>All device users are mapped to employees</p>
                </div>
              ) : (
                <div className="border border-[rgba(38,52,83,0.5)] rounded-md max-h-96 overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-[rgba(38,52,83,0.5)]">
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Device User ID</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Punches</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Last Seen</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Map to Employee</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {unmappedUsers.map((u, idx) => (
                        <TableRow key={`${u.biometricId}-${idx}`} className={`border-[rgba(38,52,83,0.5)] ${idx % 2 === 0 ? 'bg-[rgba(38,52,83,0.3)]' : 'bg-[rgba(20,27,43,0.3)]'}`}>
                          <TableCell className="font-mono text-[#f9faff]">{u.biometricId}</TableCell>
                          <TableCell className="text-[#c3c8d9]">{u.occurrences}</TableCell>
                          <TableCell className="text-[#c3c8d9]">{u.lastSeen ? format(new Date(u.lastSeen), "MMM dd, yyyy") : "—"}</TableCell>
                          <TableCell>
                            <div className="flex gap-2">
                              <Select
                                value={mapDeviceUserId === u.biometricId ? mapTargetEmployeeId : ""}
                                onValueChange={(val) => { setMapDeviceUserId(u.biometricId); setMapTargetEmployeeId(val); }}
                              >
                                <SelectTrigger className="h-8 bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] w-44" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                  <SelectValue placeholder="Select employee" />
                                </SelectTrigger>
                                <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                                  {employees?.map((emp) => (
                                    <SelectItem key={emp.id} value={emp.id.toString()} className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                      {emp.firstName} {emp.lastName}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <Button
                                size="sm"
                                disabled={mapDeviceUserId !== u.biometricId || !mapTargetEmployeeId || mapBiometricIdMutation.isPending}
                                onClick={() => { setMapDeviceUserId(u.biometricId); setShowMapConfirm(true); }}
                                className="h-8 bg-[rgba(178,76,255,0.2)] hover:bg-[rgba(178,76,255,0.3)] text-[#b24cff] border border-[rgba(178,76,255,0.3)]"
                                style={{ fontFamily: "'Aeonik', sans-serif" }}
                              >
                                <Link className="h-3 w-3 mr-1" />
                                Map
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <ConfirmDialog
        open={showAddConfirm}
        onOpenChange={setShowAddConfirm}
        onConfirm={() => addUserMutation.mutate(parseInt(selectedEmployeeId))}
        title="Add User to Device"
        description={`Are you sure you want to add ${selectedEmployee?.firstName} ${selectedEmployee?.lastName} to the ZKTeco biometric device?`}
        confirmText="Add to Device"
      />

      <ConfirmDialog
        open={showRemoveConfirm}
        onOpenChange={setShowRemoveConfirm}
        onConfirm={() => removeUserMutation.mutate(parseInt(selectedEmployeeId))}
        title="Remove User from Device"
        description={`Are you sure you want to remove ${selectedEmployee?.firstName} ${selectedEmployee?.lastName} from the ZKTeco biometric device?`}
        confirmText="Remove from Device"
        variant="destructive"
      />

      <ConfirmDialog
        open={showRebuildConfirm}
        onOpenChange={setShowRebuildConfirm}
        onConfirm={() => rebuildMutation.mutate()}
        title="Rebuild Attendance"
        description="This will delete ALL attendance records and replay every raw biometric log from scratch. This cannot be undone. Ensure all employees have their biometricId set before rebuilding."
        confirmText="Rebuild"
        variant="destructive"
      />

      <ConfirmDialog
        open={showMapConfirm}
        onOpenChange={setShowMapConfirm}
        onConfirm={() => mapBiometricIdMutation.mutate({ employeeId: mapTargetEmployeeId, biometricId: mapDeviceUserId })}
        title="Map Biometric ID"
        description={`Assign device user ID "${mapDeviceUserId}" to ${employees?.find(e => e.id === parseInt(mapTargetEmployeeId))?.firstName} ${employees?.find(e => e.id === parseInt(mapTargetEmployeeId))?.lastName}?`}
        confirmText="Map"
      />
    </div>
  );
}

