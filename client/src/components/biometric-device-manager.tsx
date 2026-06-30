import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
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
import { PasswordInput } from "@/components/ui/password-input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { invalidateAttendanceQueries } from "@/lib/attendance-sync";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DeviceAccessOverrideModal } from "@/components/biometric-device-override-modal";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Plus,
  Edit,
  Trash2,
  Wifi,
  WifiOff,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Clock,
  Fingerprint,
  Network,
  Settings,
  History,
  X,
  Download,
  Upload,
  FileText,
  FileSpreadsheet,
} from "lucide-react";

// Device models supported
const DEVICE_MODELS = [
  "ZK4500", "ZK6000", "ZK6020", "ZK8000", "ZK8200", "ZK9000", "ZK9500",
  "X628", "X928", "K50", "K30", "K40", "F7", "F7X", "AC1", "AC10",
  "VMS3000", "VMS5000",
];

const DEVICE_TYPES = ["ZKTeco", "Suprema", "Hikvision", "Other"];

const PROTOCOLS = ["TCP/IP", "UDP", "HTTP"];

const CONNECTION_TYPES = [
  { value: "Ethernet", label: "Ethernet" },
  { value: "USB", label: "USB" },
  { value: "Serial", label: "Serial" },
];

const SYNC_MODES = [
  { value: "realtime", label: "Real-time" },
  { value: "scheduled", label: "Scheduled" },
  { value: "manual", label: "Manual" },
];

const CONFLICT_RESOLUTIONS = [
  { value: "server_wins", label: "Server Wins" },
  { value: "device_wins", label: "Device Wins" },
  { value: "merge", label: "Merge" },
];

// Form schema - updated with new fields
const deviceFormSchema = z.object({
  deviceName: z.string().min(1, "Device name is required"),
  branch: z.string().optional(), // Branch field (not mandatory)
  departmentId: z.coerce.number().optional(), // Department field (not mandatory)
  deviceModel: z.string().min(1, "Device model is required"),
  deviceType: z.string().default("ZKTeco"),
  connectionType: z.string().default("Ethernet"),
  ipAddress: z.string().optional().refine((val) => {
    if (!val || val === '') return true; // Allow empty if DHCP is enabled
    return z.string().ip({ version: "v4" }).safeParse(val).success;
  }, { message: "Invalid IP address" }),
  domainName: z.string().optional(), // Domain name field
  gatewayIp: z.string().optional().refine((val) => {
    if (!val || val === '') return true;
    return z.string().ip({ version: "v4" }).safeParse(val).success;
  }, { message: "Invalid gateway IP address" }),
  dhcpEnabled: z.boolean().default(false),
  port: z.coerce.number().min(1).max(65535),
  protocol: z.string().default("TCP/IP"),
  timeout: z.coerce.number().min(1000).max(60000).default(10000),
  retryCount: z.coerce.number().min(0).max(10).default(3),
  retryDelay: z.coerce.number().min(100).max(10000).default(1000),
  adminUsername: z.string().optional(),
  adminPassword: z.string().optional(),
  passcode: z.string().optional(), // Passcode field
  passcodeEnabled: z.boolean().default(false), // Enable/disable passcode
  encryptionEnabled: z.boolean().default(false),
  syncMode: z.string().default("scheduled"),
  syncInterval: z.coerce.number().min(60).max(86400).default(300),
  syncFingerprints: z.boolean().default(true),
  syncFaceTemplates: z.boolean().default(false),
  syncCardTemplates: z.boolean().default(false),
  syncAttendanceLogs: z.boolean().default(true),
  conflictResolution: z.string().default("server_wins"),
  isActive: z.boolean().default(true),
  location: z.string().optional(),
  timezone: z.string().default("UTC"),
  accessControlEnabled: z.boolean().default(false),
  allowRemoteAdminAccess: z.boolean().default(false),
  notes: z.string().optional(),
});

type DeviceFormData = z.infer<typeof deviceFormSchema>;

type BiometricDevice = {
  id: number;
  deviceName: string;
  deviceId: string;
  deviceModel: string;
  deviceType: string;
  ipAddress: string;
  port: number;
  isOnline: boolean;
  isActive: boolean;
  connectionStatus: string;
  lastSyncAt?: string;
  lastSyncStatus?: string;
  syncMode: string;
  [key: string]: any;
};

export function BiometricDeviceManager() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<BiometricDevice | null>(null);
  const [testingDeviceId, setTestingDeviceId] = useState<number | null>(null);
  const [syncingDeviceId, setSyncingDeviceId] = useState<number | null>(null);
  const [logsDeviceId, setLogsDeviceId] = useState<number | null>(null);
  const [downloadingDeviceId, setDownloadingDeviceId] = useState<number | null>(null);
  const [uploadModalDeviceId, setUploadModalDeviceId] = useState<number | null>(null);
  const [overrideModal, setOverrideModal] = useState<{
    open: boolean;
    deviceId: number | null;
    action: "test-connection" | "sync-attendance" | "sync-users" | null;
  }>({
    open: false,
    deviceId: null,
    action: null,
  });
  const [pendingOverrideReason, setPendingOverrideReason] = useState<string>("");

  // Fetch devices
  const { data: devices = [], isLoading } = useQuery<BiometricDevice[]>({
    queryKey: ["/api/biometric-devices"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/biometric-devices");
      if (!res.ok) throw new Error("Failed to fetch devices");
      return await res.json();
    },
  });

  // Fetch current user to check role
  const { data: currentUser } = useQuery<any>({
    queryKey: ["/api/auth/user"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/auth/user");
      if (!res.ok) return null;
      return await res.json();
    },
  });
  
  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = normalizedRole === "super_admin";

  const form = useForm<DeviceFormData>({
    resolver: zodResolver(deviceFormSchema),
    defaultValues: {
      deviceName: "",
      branch: "",
      departmentId: undefined,
      deviceModel: "",
      deviceType: "ZKTeco",
      connectionType: "Ethernet",
      ipAddress: "",
      domainName: "",
      gatewayIp: "",
      dhcpEnabled: false,
      port: 4370,
      protocol: "TCP/IP",
      timeout: 10000,
      retryCount: 3,
      retryDelay: 1000,
      syncMode: "scheduled",
      syncInterval: 300,
      syncFingerprints: true,
      syncFaceTemplates: false,
      syncCardTemplates: false,
      syncAttendanceLogs: true,
      conflictResolution: "server_wins",
      isActive: true,
      timezone: "UTC",
      encryptionEnabled: false,
      accessControlEnabled: false,
      allowRemoteAdminAccess: false,
      passcode: "",
      passcodeEnabled: false,
    },
  });

  // Create/Update device
  const saveMutation = useMutation({
    mutationFn: async (data: DeviceFormData) => {
      const url = editingDevice
        ? `/api/biometric-devices/${editingDevice.id}`
        : "/api/biometric-devices";
      const method = editingDevice ? "PATCH" : "POST";
      
      // Clean up data - remove empty strings
      const cleanedData: any = { ...data };
      
      // Handle optional fields
      if (!cleanedData.ipAddress || cleanedData.ipAddress === '') {
        cleanedData.ipAddress = undefined;
      }
      if (!cleanedData.domainName || cleanedData.domainName === '') {
        cleanedData.domainName = undefined;
      }
      if (!cleanedData.branch || cleanedData.branch === '') {
        cleanedData.branch = undefined;
      }
      if (!cleanedData.departmentId) {
        cleanedData.departmentId = undefined;
      }
      
      // Handle passcode - only send if enabled and provided
      if (!cleanedData.passcodeEnabled) {
        cleanedData.passcode = undefined;
      } else if (!cleanedData.passcode || cleanedData.passcode === '') {
        // If enabled but empty, only clear on edit (to keep existing), otherwise undefined
        if (editingDevice) {
          cleanedData.passcode = undefined; // Don't update if empty on edit
        } else {
          cleanedData.passcode = undefined; // Required if enabled on create
        }
      }
      
      // Keep adminPassword for backward compatibility (hidden but may be used)
      if (!cleanedData.adminPassword || cleanedData.adminPassword === '') {
        cleanedData.adminPassword = undefined;
      }
      
      const res = await apiRequest(method, url, cleanedData);
      if (!res.ok) {
        const errorText = await res.text();
        let errorMessage = "Failed to save device";
        try {
          const errorJson = JSON.parse(errorText);
          errorMessage = errorJson.error || errorMessage;
        } catch {
          // If response is not JSON, use the text or default message
          if (errorText.includes("<!DOCTYPE")) {
            errorMessage = "Server error: Invalid response. Please check server logs.";
          } else {
            errorMessage = errorText || errorMessage;
          }
        }
        throw new Error(errorMessage);
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
      toast({
        title: "Success",
        description: editingDevice
          ? "Device updated successfully"
          : "Device created successfully",
      });
      setIsDialogOpen(false);
      setEditingDevice(null);
      form.reset();
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to save device",
        variant: "destructive",
      });
    },
  });

  // Delete device
  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("DELETE", `/api/biometric-devices/${id}`);
      if (!res.ok) throw new Error("Failed to delete device");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
      toast({
        title: "Success",
        description: "Device deleted successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete device",
        variant: "destructive",
      });
    },
  });

  // Test connection
  const testConnectionMutation = useMutation({
    mutationFn: async ({ id, overrideReason }: { id: number; overrideReason?: string }) => {
      setTestingDeviceId(id);
      const body = overrideReason ? { overrideReason } : {};
      const res = await apiRequest("POST", `/api/biometric-devices/${id}/test-connection`, body);
      if (!res.ok) {
        const errorText = await res.text();
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { error: errorText };
        }
        if (errorData.errorCode === "DEVICE_IP_RESTRICTED") {
          setOverrideModal({ open: true, deviceId: id, action: "test-connection" });
          throw new Error("IP_RESTRICTED");
        }
        throw new Error(errorData.message || errorData.error || "Connection test failed");
      }
      return await res.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
      toast({
        title: result.success ? "Connection Successful" : "Connection Failed",
        description: result.message,
        variant: result.success ? "default" : "destructive",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Connection Test Failed",
        description: error.message,
        variant: "destructive",
      });
    },
    onSettled: () => {
      setTestingDeviceId(null);
    },
  });

  // Sync attendance
  const syncAttendanceMutation = useMutation({
    mutationFn: async ({ id, overrideReason }: { id: number; overrideReason?: string }) => {
      setSyncingDeviceId(id);
      const body = overrideReason ? { overrideReason } : {};
      const res = await apiRequest("POST", `/api/biometric-devices/${id}/sync-attendance`, body);
      if (!res.ok) {
        const errorText = await res.text();
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { error: errorText };
        }
        if (errorData.errorCode === "DEVICE_IP_RESTRICTED") {
          setOverrideModal({ open: true, deviceId: id, action: "sync-attendance" });
          throw new Error("IP_RESTRICTED");
        }
        throw new Error(errorData.message || errorData.error || "Sync failed");
      }
      return await res.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
      void invalidateAttendanceQueries(queryClient);
      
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
        title: "Sync Failed",
        description: error.message || "Failed to sync attendance",
        variant: "destructive",
      });
    },
    onSettled: () => {
      setSyncingDeviceId(null);
    },
  });


  const handleEdit = (device: BiometricDevice) => {
    setEditingDevice(device);
    form.reset({
      deviceName: device.deviceName,
      branch: device.branch || "",
      departmentId: device.departmentId,
      deviceModel: device.deviceModel,
      deviceType: device.deviceType || "ZKTeco",
      connectionType: device.connectionType || "Ethernet",
      ipAddress: device.ipAddress || "",
      domainName: device.domainName || "",
      gatewayIp: device.gatewayIp || "",
      dhcpEnabled: device.dhcpEnabled || false,
      port: device.port,
      protocol: device.protocol || "TCP/IP",
      timeout: device.timeout || 10000,
      retryCount: device.retryCount || 3,
      retryDelay: device.retryDelay || 1000,
      adminUsername: device.adminUsername || "",
      adminPassword: "", // Don't populate password
      passcode: "", // Don't populate passcode
      passcodeEnabled: device.passcodeEnabled || false,
      encryptionEnabled: device.encryptionEnabled || false,
      syncMode: device.syncMode || "scheduled",
      syncInterval: device.syncInterval || 300,
      syncFingerprints: device.syncFingerprints ?? true,
      syncFaceTemplates: device.syncFaceTemplates ?? false,
      syncCardTemplates: device.syncCardTemplates ?? false,
      syncAttendanceLogs: device.syncAttendanceLogs ?? true,
      conflictResolution: device.conflictResolution || "server_wins",
      isActive: device.isActive ?? true,
      location: device.location || "",
      timezone: device.timezone || "UTC",
      accessControlEnabled: device.accessControlEnabled || false,
      allowRemoteAdminAccess: device.allowRemoteAdminAccess || false,
      notes: device.notes || "",
    });
    setIsDialogOpen(true);
  };

  const handleDelete = (id: number) => {
    deleteMutation.mutate(id);
  };

  const handleTestConnection = (id: number) => {
    testConnectionMutation.mutate({ id });
  };

  const handleSyncAttendance = (id: number) => {
    syncAttendanceMutation.mutate({ id });
  };

  const handleOverrideConfirm = (overrideReason: string) => {
    if (!overrideModal.deviceId || !overrideModal.action) return;
    
    setPendingOverrideReason(overrideReason);
    
    if (overrideModal.action === "test-connection") {
      testConnectionMutation.mutate({ id: overrideModal.deviceId, overrideReason });
    } else if (overrideModal.action === "sync-attendance") {
      syncAttendanceMutation.mutate({ id: overrideModal.deviceId, overrideReason });
    }
    
    setOverrideModal({ open: false, deviceId: null, action: null });
  };

  const handleOverrideCancel = () => {
    setOverrideModal({ open: false, deviceId: null, action: null });
    setPendingOverrideReason("");
  };

  const handleViewLogs = (id: number) => {
    setLogsDeviceId(id);
  };

  const handleDownloadLogs = async (id: number, format: "csv" | "pdf") => {
    setDownloadingDeviceId(id);
    try {
      const res = await apiRequest("GET", `/api/biometric-devices/${id}/logs/download/${format}`);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || `Failed to download ${format.toUpperCase()}`);
      }
      
      const blob = await res.blob();
      const contentDisposition = res.headers.get("Content-Disposition");
      let filename = `biometric-logs.${format}`;
      if (contentDisposition) {
        const match = contentDisposition.match(/filename="?([^"]+)"?/);
        if (match) filename = match[1];
      }
      
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      
      toast({
        title: "Download started",
        description: `${format.toUpperCase()} file download initiated`,
      });
    } catch (error: any) {
      toast({
        title: "Download failed",
        description: error.message || `Failed to download ${format.toUpperCase()}`,
        variant: "destructive",
      });
    } finally {
      setDownloadingDeviceId(null);
    }
  };

  const handleOpenUploadModal = (id: number) => {
    setUploadModalDeviceId(id);
  };

  const onSubmit = (data: DeviceFormData) => {
    saveMutation.mutate(data);
  };

  const getStatusBadge = (device: BiometricDevice) => {
    if (!device.isActive) {
      return (
        <Badge className="bg-[rgba(38,52,83,0.5)] text-[#c3c8d9] border border-[rgba(38,52,83,0.5)] h-[18px]" style={{ fontFamily: "'Aeonik', sans-serif", fontSize: '10px' }}>
          Inactive
        </Badge>
      );
    }
    if (device.isOnline) {
      return (
        <Badge className="bg-[rgba(34,197,94,0.2)] text-[#22c55e] border border-[rgba(34,197,94,0.3)] h-[18px]" style={{ fontFamily: "'Aeonik', sans-serif", fontSize: '10px' }}>
          Online
        </Badge>
      );
    }
    return (
      <Badge className="bg-[rgba(255,62,122,0.2)] text-[#ff3e7a] border border-[rgba(255,62,122,0.3)] h-[18px]" style={{ fontFamily: "'Aeonik', sans-serif", fontSize: '10px' }}>
        Offline
      </Badge>
    );
  };

  if (isLoading) {
    return (
      <div className="text-center py-8">
        <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loading devices...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[14px] leading-[20px] text-[#f9faff] mb-2" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Biometric Devices
          </h2>
          <p className="text-[12px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Manage and configure your biometric attendance devices
          </p>
        </div>
        <PurpleLiquidButton 
          onClick={() => {
            setEditingDevice(null);
            form.reset();
            setIsDialogOpen(true);
          }}
          icon={Plus}
        >
          Add Device
        </PurpleLiquidButton>
      </div>

      {/* Devices Table */}
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="flex items-center gap-2 mb-2">
          <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Configured Devices
          </h3>
        </div>
        <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          {devices.length} device(s) configured
        </p>
        <div className="pt-4">
          {devices.length === 0 ? (
            <div className="text-center py-8 text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              No devices configured. Click "Add Device" to get started.
            </div>
          ) : (
            <div className="border border-[rgba(38,52,83,0.5)] rounded-[10px] overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-[rgba(38,52,83,0.5)]">
                    <TableHead className="text-[#c3c8d9] align-middle whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>Device Name</TableHead>
                    <TableHead className="text-[#c3c8d9] align-middle whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>Model</TableHead>
                    <TableHead className="text-[#c3c8d9] align-middle whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>IP Address</TableHead>
                    <TableHead className="text-[#c3c8d9] align-middle whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>Status</TableHead>
                    <TableHead className="text-[#c3c8d9] align-middle whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>Sync Mode</TableHead>
                    <TableHead className="text-[#c3c8d9] align-middle whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>Last Sync</TableHead>
                    <TableHead className="text-[#c3c8d9] align-middle whitespace-nowrap max-w-[140px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Note</TableHead>
                    <TableHead className="text-[#c3c8d9] align-middle whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {devices.map((device, index) => (
                    <TableRow key={device.id} className={`border-[rgba(38,52,83,0.5)] ${index % 2 === 0 ? 'bg-[rgba(38,52,83,0.3)]' : 'bg-[rgba(20,27,43,0.3)]'}`}>
                      <TableCell className="font-medium text-[#f9faff] align-middle" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {device.deviceName}
                      </TableCell>
                      <TableCell className="text-[#f9faff] align-middle" style={{ fontFamily: "'Aeonik', sans-serif" }}>{device.deviceModel}</TableCell>
                      <TableCell className="text-[#f9faff] align-middle" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        <div className="flex items-center gap-2">
                          <Network className="w-4 h-4 text-[#b24cff] flex-shrink-0" />
                          <span>{device.ipAddress}:{device.port}</span>
                        </div>
                      </TableCell>
                      <TableCell className="align-middle">
                        <div className="flex items-center">
                          {getStatusBadge(device)}
                        </div>
                      </TableCell>
                      <TableCell className="text-[#f9faff] align-middle" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        <div className="flex flex-col gap-1 items-start">
                          <Badge 
                            className={`h-[18px] ${
                              device.syncMode === 'realtime' 
                                ? "bg-[rgba(34,197,94,0.2)] text-[#22c55e] border-[rgba(34,197,94,0.3)]"
                                : device.syncMode === 'scheduled'
                                ? "bg-[rgba(59,130,246,0.2)] text-[#3b82f6] border-[rgba(59,130,246,0.3)]"
                                : "bg-[rgba(38,52,83,0.5)] text-[#c3c8d9] border-[rgba(38,52,83,0.5)]"
                            }`}
                            style={{ fontFamily: "'Aeonik', sans-serif", fontSize: '10px', lineHeight: '1.2' }}
                          >
                            {device.syncMode || 'scheduled'}
                          </Badge>
                          {device.syncMode === 'scheduled' && device.syncInterval && (
                            <span className="text-[10px] text-[#c3c8d9] leading-tight whitespace-nowrap">
                              Every {Math.floor(device.syncInterval / 60)}m
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-[#f9faff] align-middle" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {device.lastSyncAt ? (
                          <div className="flex flex-col gap-1 items-start">
                            <div className="flex items-center gap-2 text-sm leading-tight whitespace-nowrap">
                              <Clock className="w-4 h-4 text-[#c3c8d9] flex-shrink-0" />
                              <span>
                                {(() => {
                                  const d = new Date(device.lastSyncAt);
                                  const day = d.getDate().toString().padStart(2, '0');
                                  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                                  const month = months[d.getMonth()];
                                  const year = d.getFullYear();
                                  const hours = d.getHours().toString().padStart(2, '0');
                                  const minutes = d.getMinutes().toString().padStart(2, '0');
                                  return `${day} ${month} ${year}, ${hours}:${minutes}`;
                                })()}
                              </span>
                            </div>
                            {device.lastSyncStatus && (
                              <Badge 
                                className={
                                  device.lastSyncStatus === 'success'
                                    ? "bg-[rgba(34,197,94,0.2)] text-[#22c55e] border-[rgba(34,197,94,0.3)] h-[18px]"
                                    : device.lastSyncStatus === 'partial'
                                    ? "bg-[rgba(251,191,36,0.2)] text-[#fbbf24] border-[rgba(251,191,36,0.3)] h-[18px]"
                                    : "bg-[rgba(255,62,122,0.2)] text-[#ff3e7a] border-[rgba(255,62,122,0.3)] h-[18px]"
                                }
                                style={{ fontFamily: "'Aeonik', sans-serif", fontSize: '10px', lineHeight: '1.2' }}
                              >
                                {device.lastSyncStatus}
                              </Badge>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-[#c3c8d9]">
                            <Clock className="w-4 h-4 flex-shrink-0" />
                            <span className="text-sm">Not synced yet</span>
                          </div>
                        )}
                      </TableCell>
                      {/* Note Column */}
                      <TableCell className="align-middle max-w-[140px]">
                        <p className="text-[10px] text-[#8b8fa3] leading-tight" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Biometric devices may take up to 60 seconds to register logs.
                        </p>
                      </TableCell>
                      <TableCell className="align-middle min-w-[280px]">
                        <div className="flex items-center gap-1 flex-nowrap">
                          {/* Test Connection */}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleTestConnection(device.id)}
                            disabled={testingDeviceId === device.id || syncingDeviceId === device.id}
                            title="Test Connection"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[26px] w-[26px] min-w-[26px] p-0 flex-shrink-0"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {testingDeviceId === device.id ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : (
                              <Wifi className="w-3 h-3" />
                            )}
                          </Button>
                          {/* Sync Attendance */}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleSyncAttendance(device.id)}
                            disabled={syncingDeviceId === device.id || testingDeviceId === device.id}
                            title="Sync Attendance"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[26px] w-[26px] min-w-[26px] p-0 flex-shrink-0"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {syncingDeviceId === device.id ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3" />
                            )}
                          </Button>
                          {/* View Sync Logs */}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleViewLogs(device.id)}
                            title="View Sync Logs"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[26px] w-[26px] min-w-[26px] p-0 flex-shrink-0"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            <History className="w-3 h-3" />
                          </Button>
                          {/* Download CSV */}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleDownloadLogs(device.id, "csv")}
                            disabled={downloadingDeviceId === device.id}
                            title="Download Raw Logs (CSV)"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(34,197,94,0.3)] text-[#22c55e] hover:bg-[rgba(34,197,94,0.1)] hover:border-[rgba(34,197,94,0.5)] h-[26px] w-[26px] min-w-[26px] p-0 flex-shrink-0"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {downloadingDeviceId === device.id ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : (
                              <FileSpreadsheet className="w-3 h-3" />
                            )}
                          </Button>
                          {/* Download PDF */}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleDownloadLogs(device.id, "pdf")}
                            disabled={downloadingDeviceId === device.id}
                            title="Download Raw Logs (PDF)"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(59,130,246,0.3)] text-[#3b82f6] hover:bg-[rgba(59,130,246,0.1)] hover:border-[rgba(59,130,246,0.5)] h-[26px] w-[26px] min-w-[26px] p-0 flex-shrink-0"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            <FileText className="w-3 h-3" />
                          </Button>
                          {/* Upload CSV */}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenUploadModal(device.id)}
                            title="Upload Logs (CSV)"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(251,191,36,0.3)] text-[#fbbf24] hover:bg-[rgba(251,191,36,0.1)] hover:border-[rgba(251,191,36,0.5)] h-[26px] w-[26px] min-w-[26px] p-0 flex-shrink-0"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            <Upload className="w-3 h-3" />
                          </Button>
                          {/* Edit Device */}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleEdit(device)}
                            title="Edit Device"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[26px] w-[26px] min-w-[26px] p-0 flex-shrink-0"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            <Edit className="w-3 h-3" />
                          </Button>
                          {/* Delete Device */}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleDelete(device.id)}
                            title="Delete Device"
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(255,62,122,0.3)] text-[#ff3e7a] hover:bg-[rgba(255,62,122,0.1)] hover:border-[rgba(255,62,122,0.5)] h-[26px] w-[26px] min-w-[26px] p-0 flex-shrink-0"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </div>

      {/* Add/Edit Device Dialog */}
      {isDialogOpen && (
        <DeviceFormDialog
          open={isDialogOpen}
          onOpenChange={(open) => {
            setIsDialogOpen(open);
            if (!open) {
              setEditingDevice(null);
              form.reset();
            }
          }}
          form={form}
          onSubmit={onSubmit}
          editingDevice={editingDevice}
          onCancel={() => {
            setIsDialogOpen(false);
            setEditingDevice(null);
            form.reset();
          }}
          isSuperAdmin={isSuperAdmin}
        />
      )}

      {/* Sync Logs Dialog */}
      {logsDeviceId && (
        <SyncLogsDialog
          deviceId={logsDeviceId}
          deviceName={devices.find(d => d.id === logsDeviceId)?.deviceName || 'Device'}
          open={logsDeviceId !== null}
          onOpenChange={(open) => {
            if (!open) setLogsDeviceId(null);
          }}
        />
      )}

      {/* Device Access Override Modal */}
      {overrideModal.open && (
        <DeviceAccessOverrideModal
          open={overrideModal.open}
          onOpenChange={(open: boolean) => {
            if (!open) handleOverrideCancel();
          }}
          onConfirm={handleOverrideConfirm}
          onCancel={handleOverrideCancel}
          isSuperAdmin={isSuperAdmin}
        />
      )}

      {/* Upload Logs Modal */}
      {uploadModalDeviceId && (
        <UploadLogsModal
          deviceId={uploadModalDeviceId}
          deviceName={devices.find(d => d.id === uploadModalDeviceId)?.deviceName || 'Device'}
          open={uploadModalDeviceId !== null}
          onOpenChange={(open) => {
            if (!open) setUploadModalDeviceId(null);
          }}
        />
      )}
    </div>
  );
}

// Sync Logs Dialog Component
function SyncLogsDialog({
  deviceId,
  deviceName,
  open,
  onOpenChange,
}: {
  deviceId: number;
  deviceName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: logs = [], isLoading } = useQuery<any[]>({
    queryKey: [`/api/biometric-devices/${deviceId}/sync-logs`],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/biometric-devices/${deviceId}/sync-logs?limit=100`);
      if (!res.ok) throw new Error("Failed to fetch sync logs");
      return await res.json();
    },
    enabled: open,
  });

  const getStatusBadge = (status: string) => {
    if (status === 'success') {
      return (
        <Badge className="bg-[rgba(34,197,94,0.2)] text-[#22c55e] border-[rgba(34,197,94,0.3)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Success
        </Badge>
      );
    }
    if (status === 'partial') {
      return (
        <Badge className="bg-[rgba(251,191,36,0.2)] text-[#fbbf24] border-[rgba(251,191,36,0.3)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Partial
        </Badge>
      );
    }
    return (
      <Badge className="bg-[rgba(255,62,122,0.2)] text-[#ff3e7a] border-[rgba(255,62,122,0.3)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        Failed
      </Badge>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
        <DialogHeader>
          <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Sync Logs - {deviceName}
          </DialogTitle>
          <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            View synchronization history for this device
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <div className="text-center py-8">
            <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loading sync logs...</p>
          </div>
        ) : logs.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No sync logs found</p>
          </div>
        ) : (
          <div className="border border-[rgba(38,52,83,0.5)] rounded-[10px] overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-[rgba(38,52,83,0.5)]">
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Time</TableHead>
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Type</TableHead>
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Status</TableHead>
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Processed</TableHead>
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Created</TableHead>
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Updated</TableHead>
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Failed</TableHead>
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Duration</TableHead>
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Error</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log, index) => (
                  <TableRow key={log.id || index} className={`border-[rgba(38,52,83,0.5)] ${index % 2 === 0 ? 'bg-[rgba(38,52,83,0.3)]' : 'bg-[rgba(20,27,43,0.3)]'}`}>
                    <TableCell className="text-[#f9faff] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {log.completedAt ? new Date(log.completedAt).toLocaleString() : log.startedAt ? new Date(log.startedAt).toLocaleString() : 'N/A'}
                    </TableCell>
                    <TableCell className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      <Badge className="bg-[rgba(38,52,83,0.5)] text-[#c3c8d9] border-[rgba(38,52,83,0.5)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {log.syncType || 'attendance'}
                      </Badge>
                    </TableCell>
                    <TableCell>{getStatusBadge(log.status)}</TableCell>
                    <TableCell className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{log.recordsProcessed || 0}</TableCell>
                    <TableCell className="text-[#22c55e]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{log.recordsCreated || 0}</TableCell>
                    <TableCell className="text-[#3b82f6]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{log.recordsUpdated || 0}</TableCell>
                    <TableCell className="text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{log.recordsFailed || 0}</TableCell>
                    <TableCell className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {log.duration ? `${(log.duration / 1000).toFixed(1)}s` : 'N/A'}
                    </TableCell>
                    <TableCell className="text-[#c3c8d9] text-xs max-w-[200px] truncate" style={{ fontFamily: "'Aeonik', sans-serif" }} title={log.errorMessage}>
                      {log.errorMessage || '-'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Upload Logs Modal Component
function UploadLogsModal({
  deviceId,
  deviceName,
  open,
  onOpenChange,
}: {
  deviceId: number;
  deviceName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [csvContent, setCsvContent] = useState("");
  const [parsedLogs, setParsedLogs] = useState<any[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState("");
  const fileInputId = `biometric-log-upload-${deviceId}`;

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      setSelectedFileName("");
      return;
    }
    setSelectedFileName(file.name);

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      setCsvContent(content);
      parseCSV(content);
    };
    reader.readAsText(file);
  };

  const parseCSV = (content: string) => {
    try {
      setParseError(null);
      const lines = content.trim().split("\n");
      if (lines.length < 2) {
        setParseError("CSV must have a header row and at least one data row");
        setParsedLogs([]);
        return;
      }

      // Parse header
      const header = lines[0].split(",").map(h => h.replace(/"/g, "").trim().toLowerCase());
      
      // Find column indices (flexible aliases)
      const biometricIdIdx = header.findIndex(
        h => (h.includes("biometric") && h.includes("id")) || h.includes("device user") || h === "user id" || h === "userid"
      );
      const punchTimeIdx = header.findIndex(
        h => (h.includes("punch") && h.includes("time")) || h.includes("log time") || h.includes("timestamp")
      );
      const directionIdx = header.findIndex(
        h => (h.includes("punch") && h.includes("type")) || h === "type" || h.includes("direction")
      );
      const deviceIdIdx = header.findIndex(h => h.includes("device") && h.includes("id"));

      if (biometricIdIdx === -1) {
        setParseError("CSV must have a 'Biometric ID' column");
        setParsedLogs([]);
        return;
      }
      if (punchTimeIdx === -1) {
        setParseError("CSV must have a 'Punch Time' column");
        setParsedLogs([]);
        return;
      }
      if (directionIdx === -1) {
        setParseError("CSV must have a 'Punch Type', 'Type', or 'Direction' column");
        setParsedLogs([]);
        return;
      }

      // Parse data rows
      const logs: any[] = [];
      for (let i = 1; i < lines.length; i++) {
        const values = lines[i].split(",").map(v => v.replace(/"/g, "").trim());
        if (values.length < Math.max(biometricIdIdx, punchTimeIdx, directionIdx) + 1) {
          continue; // Skip malformed rows
        }

        const deviceUserId = values[biometricIdIdx];
        const punchTimeUTC = values[punchTimeIdx];
        const direction = values[directionIdx]?.toUpperCase();
        const deviceIdFromCsv = deviceIdIdx >= 0 ? values[deviceIdIdx] : "";

        if (deviceUserId && punchTimeUTC && (direction === "IN" || direction === "OUT")) {
          logs.push({
            deviceUserId,
            punchTimeUTC,
            direction,
            deviceId: deviceIdFromCsv || undefined,
            biometricId: deviceUserId,
          });
        }
      }

      if (logs.length === 0) {
        setParseError("No valid log entries found in CSV");
        setParsedLogs([]);
        return;
      }

      setParsedLogs(logs);
    } catch (err: any) {
      setParseError(`Error parsing CSV: ${err.message}`);
      setParsedLogs([]);
    }
  };

  const handleUpload = async () => {
    if (parsedLogs.length === 0) {
      toast({
        title: "No logs to upload",
        description: "Please select a valid CSV file first",
        variant: "destructive",
      });
      return;
    }

    setIsUploading(true);
    try {
      const res = await apiRequest("POST", `/api/biometric-devices/${deviceId}/logs/upload`, {
        logs: parsedLogs,
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Upload failed");
      }

      const result = await res.json();
      
      toast({
        title: "Upload successful",
        description: `Imported ${result.imported} of ${result.total} logs${result.skipped > 0 ? ` (${result.skipped} skipped)` : ""}`,
      });

      queryClient.invalidateQueries({ queryKey: [`/api/biometric-devices/${deviceId}/sync-logs`] });
      void invalidateAttendanceQueries(queryClient);
      onOpenChange(false);
    } catch (error: any) {
      toast({
        title: "Upload failed",
        description: error.message || "Failed to upload logs",
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
        <DialogHeader>
          <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Upload Biometric Logs - {deviceName}
          </DialogTitle>
          <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Import biometric logs from a CSV file (for data migration from old devices)
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* File Input */}
          <div className="space-y-2">
            <label className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Select CSV File
            </label>
            <div className="flex min-h-12 items-center gap-3 rounded-lg border border-[rgba(38,52,83,0.65)] bg-[rgba(8,13,31,0.6)] px-3 py-2 focus-within:ring-2 focus-within:ring-[#b24cff]/45">
              <input
                id={fileInputId}
                type="file"
                accept=".csv"
                onChange={handleFileSelect}
                className="sr-only"
              />
              <label
                htmlFor={fileInputId}
                className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-md bg-[rgba(178,76,255,0.18)] px-4 py-2 text-sm font-medium text-[#c784ff] transition hover:bg-[rgba(178,76,255,0.28)]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                <Upload className="h-4 w-4" />
                Choose File
              </label>
              <span
                className="min-w-0 truncate text-sm text-[#f9faff]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
                title={selectedFileName || "No file selected"}
              >
                {selectedFileName || "No file selected"}
              </span>
            </div>
          </div>

          {/* CSV Format Info */}
          <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-4 border border-[rgba(38,52,83,0.5)]">
            <h4 className="text-sm font-medium text-[#f9faff] mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Expected CSV Format
            </h4>
            <p className="text-xs text-[#c3c8d9] mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Your CSV should have the following columns:
            </p>
            <code className="text-xs text-[#22c55e] bg-[rgba(0,0,0,0.3)] p-2 rounded block overflow-x-auto">
              Biometric ID, Punch Time, Type, Device ID
            </code>
            <p className="text-xs text-[#8b8fa3] mt-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Example: "EMP001", "2026-02-03T09:00:00.000Z", "IN", "DEVICE_1"
            </p>
          </div>

          {/* Parse Error */}
          {parseError && (
            <div className="bg-[rgba(255,62,122,0.1)] border border-[rgba(255,62,122,0.3)] rounded-lg p-3">
              <p className="text-sm text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                {parseError}
              </p>
            </div>
          )}

          {/* Parsed Preview */}
          {parsedLogs.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm text-[#22c55e]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {parsedLogs.length} valid log entries found
                </span>
              </div>
              <div className="max-h-48 overflow-y-auto border border-[rgba(38,52,83,0.5)] rounded-lg">
                <Table>
                  <TableHeader>
                    <TableRow className="border-[rgba(38,52,83,0.5)]">
                      <TableHead className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Biometric ID</TableHead>
                      <TableHead className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Punch Time</TableHead>
                      <TableHead className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Work Date</TableHead>
                      <TableHead className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>Type</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {parsedLogs.slice(0, 10).map((log, idx) => (
                      <TableRow key={idx} className="border-[rgba(38,52,83,0.5)]">
                        <TableCell className="text-[#f9faff] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>{log.biometricId}</TableCell>
                        <TableCell className="text-[#f9faff] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>{log.punchTimeUTC}</TableCell>
                        <TableCell className="text-[#f9faff] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>{log.workDate}</TableCell>
                        <TableCell className="text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          <Badge className={log.punchType === "IN" ? "bg-[rgba(34,197,94,0.2)] text-[#22c55e]" : "bg-[rgba(255,62,122,0.2)] text-[#ff3e7a]"}>
                            {log.punchType}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {parsedLogs.length > 10 && (
                  <p className="text-xs text-[#8b8fa3] p-2 text-center" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    ... and {parsedLogs.length - 10} more
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-4">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleUpload}
              disabled={parsedLogs.length === 0 || isUploading}
              className="bg-[#b24cff] hover:bg-[#9333ea] text-white"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              {isUploading ? (
                <>
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                  Uploading...
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4 mr-2" />
                  Upload {parsedLogs.length} Logs
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Device Form Dialog Component
function DeviceFormDialog({
  open,
  onOpenChange,
  form,
  onSubmit,
  editingDevice,
  onCancel,
  isSuperAdmin,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: any;
  onSubmit: (data: DeviceFormData) => void;
  editingDevice: BiometricDevice | null;
  onCancel: () => void;
  isSuperAdmin: boolean;
}) {
  // Fetch departments for dropdown
  const { data: departments } = useQuery<any[]>({
    queryKey: ["/api/departments"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/departments");
      if (!res.ok) return [];
      return await res.json();
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
        <DialogHeader>
          <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            {editingDevice ? "Edit Device" : "Add New Device"}
          </DialogTitle>
          <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Configure your biometric device settings
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            {/* Device Identification */}
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <h3 className="text-[14px] leading-[20px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                Device Identification
              </h3>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="deviceName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Device Name *</FormLabel>
                        <FormControl>
                          <Input 
                            placeholder="Main Entrance Device" 
                            {...field}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="branch"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Branch</FormLabel>
                        <FormControl>
                          <Input 
                            placeholder="Branch name (optional)" 
                            {...field}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="departmentId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Department</FormLabel>
                        <Select
                          onValueChange={(value) => {
                            if (value === "none") {
                              field.onChange(undefined);
                            } else {
                              field.onChange(value ? parseInt(value) : undefined);
                            }
                          }}
                          value={field.value ? field.value.toString() : "none"}
                        >
                          <FormControl>
                            <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              <SelectValue placeholder="Select department (optional)" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                            <SelectItem value="none" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>None</SelectItem>
                            {departments && departments.length > 0 ? (
                              departments.map((dept) => (
                                <SelectItem key={dept.id} value={dept.id.toString()} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                  {dept.name}
                                </SelectItem>
                              ))
                            ) : null}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="deviceModel"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Device Model *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              <SelectValue placeholder="Select model" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                            {DEVICE_MODELS.map((model) => (
                              <SelectItem key={model} value={model} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                {model}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="deviceType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Device Type</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                            {DEVICE_TYPES.map((type) => (
                              <SelectItem key={type} value={type} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                {type}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="location"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Location</FormLabel>
                        <FormControl>
                          <Input 
                            placeholder="Building A, Floor 1" 
                            {...field}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>
            </div>

            {/* Connectivity */}
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <h3 className="text-[14px] leading-[20px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                Connectivity Settings
              </h3>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="connectionType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Connection Type *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                            {CONNECTION_TYPES.map((type) => (
                              <SelectItem key={type.value} value={type.value} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                {type.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="port"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Port *</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="ipAddress"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>IP Address</FormLabel>
                        <FormControl>
                          <Input 
                            placeholder="192.168.1.201" 
                            {...field}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Static IP address</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="domainName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Domain Name</FormLabel>
                        <FormControl>
                          <Input 
                            placeholder="device.example.com" 
                            {...field}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Domain name for device connection</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>
            </div>

            {/* Authentication */}
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <h3 className="text-[14px] leading-[20px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                Authentication & Security
              </h3>
              <div className="space-y-4">
                <FormField
                  control={form.control}
                  name="passcodeEnabled"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Enable Passcode</FormLabel>
                        <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Enable passcode authentication for device
                        </FormDescription>
                      </div>
                    </FormItem>
                  )}
                />
                {form.watch("passcodeEnabled") && (
                  <FormField
                    control={form.control}
                    name="passcode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Passcode</FormLabel>
                        <FormControl>
                          <PasswordInput 
                            placeholder={editingDevice ? "Leave empty to keep current" : "Enter passcode"} 
                            {...field}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          {editingDevice ? "Leave empty to keep current passcode" : "Device passcode for authentication"}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                <FormField
                  control={form.control}
                  name="encryptionEnabled"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Enable Encryption</FormLabel>
                        <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Enable encrypted communication with device
                        </FormDescription>
                      </div>
                    </FormItem>
                  )}
                />
              </div>
            </div>

            {/* Synchronization */}
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <h3 className="text-[14px] leading-[20px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                Data Synchronization
              </h3>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="syncMode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Sync Mode</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                            {SYNC_MODES.map((mode) => (
                              <SelectItem key={mode.value} value={mode.value} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                {mode.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="syncInterval"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Sync Interval (seconds)</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            {...field}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>For scheduled sync mode</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="space-y-2">
                  <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Sync Options</FormLabel>
                  <FormField
                    control={form.control}
                    name="syncFingerprints"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                  <div className="space-y-1 leading-none">
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Sync Fingerprints</FormLabel>
                  </div>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="syncAttendanceLogs"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                  <div className="space-y-1 leading-none">
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Sync Attendance Logs</FormLabel>
                  </div>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="syncFaceTemplates"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                  <div className="space-y-1 leading-none">
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Sync Face Templates</FormLabel>
                  </div>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="syncCardTemplates"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                  <div className="space-y-1 leading-none">
                    <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Sync Card Templates</FormLabel>
                  </div>
                      </FormItem>
                    )}
                  />
                </div>
              </div>
            </div>

            {/* Additional Settings */}
            <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
              <h3 className="text-[14px] leading-[20px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                Additional Settings
              </h3>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="timezone"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Timezone</FormLabel>
                        <FormControl>
                          <Input 
                            placeholder="UTC" 
                            {...field}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="isActive"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start space-x-3 space-y-0 pt-8">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <div className="space-y-1 leading-none">
                          <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Device Active</FormLabel>
                          <FormDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            Enable or disable this device
                          </FormDescription>
                        </div>
                      </FormItem>
                    )}
                  />
                </div>
                {isSuperAdmin && (
                  <FormField
                    control={form.control}
                    name="allowRemoteAdminAccess"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <div className="space-y-1 leading-none">
                          <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            Allow Remote Admin Access
                          </FormLabel>
                          <FormDescription className="text-[#8b8fa3] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            Enable remote device access for admin/super_admin users. Office IP access is always allowed.
                          </FormDescription>
                        </div>
                      </FormItem>
                    )}
                  />
                )}
                <FormField
                  control={form.control}
                  name="notes"
                  render={({ field }) => (
                    <FormItem>
                        <FormLabel className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Notes</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Additional notes about this device..."
                            {...field}
                            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button 
                type="button" 
                variant="outline" 
                onClick={onCancel}
                className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[36px]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Cancel
              </Button>
              <PurpleLiquidButton 
                type="submit"
                height={36}
              >
                Save Device
              </PurpleLiquidButton>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
