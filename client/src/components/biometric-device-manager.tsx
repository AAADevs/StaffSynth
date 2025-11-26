import { useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { ConfirmDialog } from "@/components/confirm-dialog";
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
  Download,
  AlertCircle,
  CheckCircle2,
  Clock,
  Fingerprint,
  Network,
  Settings,
  Activity,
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
  { value: "manual", label: "Manual" },
  { value: "scheduled", label: "Scheduled" },
];

const PUSH_MODES = [
  { value: "none", label: "Direct Connection (LAN)" },
  { value: "zkteco_push", label: "Push Mode (Cloud)" },
];

// Simplified form schema - only essential fields
const deviceFormSchema = z.object({
  deviceName: z.string().min(1, "Device name is required"),
  deviceModel: z.string().min(1, "Device model is required"),
  deviceType: z.string().default("ZKTeco"),
  connectionType: z.string().default("Ethernet"),
  pushMode: z.string().default("none"),
  ipAddress: z.string().optional().refine((val) => {
    if (!val || val === '') return true; // Allow empty for push mode
    return z.string().ip({ version: "v4" }).safeParse(val).success;
  }, { message: "Invalid IP address" }),
  port: z.coerce.number().min(1).max(65535).default(4370),
  syncMode: z.string().default("manual"),
  syncInterval: z.coerce.number().min(60).max(86400).default(300).optional(),
  isActive: z.boolean().default(true),
  location: z.string().optional(),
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
  const [diagnosingDeviceId, setDiagnosingDeviceId] = useState<number | null>(null);

  // Fetch devices
  const { data: devices = [], isLoading } = useQuery<BiometricDevice[]>({
    queryKey: ["/api/biometric-devices"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/biometric-devices");
      if (!res.ok) throw new Error("Failed to fetch devices");
      return await res.json();
    },
  });

  const form = useForm<DeviceFormData>({
    resolver: zodResolver(deviceFormSchema),
    defaultValues: {
      deviceName: "",
      deviceModel: "",
      deviceType: "ZKTeco",
      connectionType: "Ethernet",
      pushMode: "none",
      ipAddress: "",
      port: 4370,
      syncMode: "manual",
      syncInterval: 300,
      isActive: true,
      location: "",
    },
  });

  // Create/Update device
  const saveMutation = useMutation({
    mutationFn: async (data: DeviceFormData) => {
      const url = editingDevice
        ? `/api/biometric-devices/${editingDevice.id}`
        : "/api/biometric-devices";
      const method = editingDevice ? "PATCH" : "POST";
      
      // Clean up data - remove empty strings, handle push mode
      const cleanedData: any = { ...data };
      
      // For push mode, IP address is not required
      if (cleanedData.pushMode === "zkteco_push") {
        cleanedData.ipAddress = cleanedData.ipAddress || undefined;
      } else {
        // For direct connection, IP is required
        if (!cleanedData.ipAddress || cleanedData.ipAddress === '') {
          cleanedData.ipAddress = undefined;
        }
      }
      
      // Remove optional empty fields
      if (!cleanedData.location || cleanedData.location === '') {
        cleanedData.location = undefined;
      }
      if (!cleanedData.syncInterval || cleanedData.syncMode === 'manual') {
        cleanedData.syncInterval = undefined;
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
    mutationFn: async (id: number) => {
      setTestingDeviceId(id);
      const res = await apiRequest("POST", `/api/biometric-devices/${id}/test-connection`);
      if (!res.ok) throw new Error("Connection test failed");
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

  // Run diagnostics
  const diagnosticsMutation = useMutation({
    mutationFn: async (id: number) => {
      setDiagnosingDeviceId(id);
      const res = await apiRequest("GET", `/api/device/diagnostics`);
      if (!res.ok) throw new Error("Diagnostics failed");
      return await res.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
      toast({
        title: "Diagnostics Complete",
        description: result.message || "Device diagnostics completed successfully",
        variant: "default",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Diagnostics Failed",
        description: error.message || "Failed to run diagnostics",
        variant: "destructive",
      });
    },
    onSettled: () => {
      setDiagnosingDeviceId(null);
    },
  });

  // Sync attendance
  const syncAttendanceMutation = useMutation({
    mutationFn: async (id: number) => {
      setSyncingDeviceId(id);
      const res = await apiRequest("POST", `/api/biometric-devices/${id}/sync-attendance`);
      if (!res.ok) throw new Error("Sync failed");
      return await res.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      toast({
        title: result.success ? "Sync Successful" : "Sync Completed with Errors",
        description: result.message || `Processed ${result.recordsProcessed || 0} records`,
        variant: result.success ? "default" : "destructive",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Sync Failed",
        description: error.message,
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
      deviceModel: device.deviceModel,
      deviceType: device.deviceType || "ZKTeco",
      connectionType: device.connectionType || "Ethernet",
      pushMode: device.pushMode || "none",
      ipAddress: device.ipAddress || "",
      port: device.port || 4370,
      syncMode: device.syncMode || "manual",
      syncInterval: device.syncInterval || 300,
      isActive: device.isActive ?? true,
      location: device.location || "",
    });
    setIsDialogOpen(true);
  };

  const handleRunDiagnostics = (id: number) => {
    diagnosticsMutation.mutate(id);
  };

  const handleDelete = (id: number) => {
    deleteMutation.mutate(id);
  };

  const handleTestConnection = (id: number) => {
    testConnectionMutation.mutate(id);
  };

  const handleSyncAttendance = (id: number) => {
    syncAttendanceMutation.mutate(id);
  };

  const onSubmit = (data: DeviceFormData) => {
    saveMutation.mutate(data);
  };

  const getStatusBadge = (device: BiometricDevice) => {
    if (!device.isActive) {
      return <Badge variant="secondary">Inactive</Badge>;
    }
    if (device.isOnline) {
      return <Badge className="bg-green-500">Online</Badge>;
    }
    return <Badge variant="destructive">Offline</Badge>;
  };

  if (isLoading) {
    return <div>Loading devices...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold">Biometric Devices</h2>
          <p className="text-sm text-muted-foreground">
            Manage and configure your biometric attendance devices
          </p>
        </div>
        <Button onClick={() => setIsDialogOpen(true)}>
          <Plus className="w-4 h-4 mr-2" />
          Add Device
        </Button>
      </div>

      {/* Devices Table */}
      <Card>
        <CardHeader>
          <CardTitle>Configured Devices</CardTitle>
          <CardDescription>
            {devices.length} device(s) configured
          </CardDescription>
        </CardHeader>
        <CardContent>
          {devices.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No devices configured. Click "Add Device" to get started.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Device Name</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>IP Address</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last Sync</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {devices.map((device) => (
                  <TableRow key={device.id}>
                    <TableCell className="font-medium">
                      {device.deviceName}
                    </TableCell>
                    <TableCell>{device.deviceModel}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Network className="w-4 h-4" />
                        {device.ipAddress}:{device.port}
                      </div>
                    </TableCell>
                    <TableCell>{getStatusBadge(device)}</TableCell>
                    <TableCell>
                      {device.lastSyncAt ? (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Clock className="w-4 h-4" />
                          {new Date(device.lastSyncAt).toLocaleString()}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Never</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {/* 1. Run Diagnostic */}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleRunDiagnostics(device.id)}
                          disabled={diagnosingDeviceId === device.id}
                          title="Run Diagnostics"
                        >
                          {diagnosingDeviceId === device.id ? (
                            <RefreshCw className="w-4 h-4 animate-spin" />
                          ) : (
                            <Activity className="w-4 h-4" />
                          )}
                        </Button>
                        {/* 2. Sync Now */}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleSyncAttendance(device.id)}
                          disabled={syncingDeviceId === device.id}
                          title="Sync Attendance Now"
                        >
                          {syncingDeviceId === device.id ? (
                            <RefreshCw className="w-4 h-4 animate-spin" />
                          ) : (
                            <Download className="w-4 h-4" />
                          )}
                        </Button>
                        {/* 3. Test Connection (Wifi Icon) */}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleTestConnection(device.id)}
                          disabled={testingDeviceId === device.id}
                          title="Test Connection"
                        >
                          {testingDeviceId === device.id ? (
                            <RefreshCw className="w-4 h-4 animate-spin" />
                          ) : (
                            <Wifi className="w-4 h-4" />
                          )}
                        </Button>
                        {/* Edit and Delete */}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleEdit(device)}
                          title="Edit Device"
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDelete(device.id)}
                          title="Delete Device"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add/Edit Device Dialog */}
      {isDialogOpen && (
        <DeviceFormDialog
          open={isDialogOpen}
          onOpenChange={setIsDialogOpen}
          form={form}
          onSubmit={onSubmit}
          editingDevice={editingDevice}
          onCancel={() => {
            setIsDialogOpen(false);
            setEditingDevice(null);
            form.reset();
          }}
        />
      )}
    </div>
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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: any;
  onSubmit: (data: DeviceFormData) => void;
  editingDevice: BiometricDevice | null;
  onCancel: () => void;
}) {

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editingDevice ? "Edit Device" : "Add New Device"}
          </DialogTitle>
          <DialogDescription>
            Configure your biometric device settings
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            {/* Device Identification */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Device Identification</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="deviceName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Device Name *</FormLabel>
                        <FormControl>
                          <Input placeholder="Main Entrance Device" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="deviceModel"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Device Model *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select model" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {DEVICE_MODELS.map((model) => (
                              <SelectItem key={model} value={model}>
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
                        <FormLabel>Device Type</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {DEVICE_TYPES.map((type) => (
                              <SelectItem key={type} value={type}>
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
                        <FormLabel>Location</FormLabel>
                        <FormControl>
                          <Input placeholder="Building A, Floor 1" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Connection Mode */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Connection Mode</CardTitle>
                <CardDescription>
                  Choose how the device connects to the server
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="pushMode"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Connection Type *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {PUSH_MODES.map((mode) => (
                            <SelectItem key={mode.value} value={mode.value}>
                              {mode.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        {form.watch("pushMode") === "zkteco_push" 
                          ? "Device will push attendance data to server (recommended for cloud deployments)"
                          : "Server will connect directly to device (requires device to be on same network)"}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Direct Connection Settings */}
                {form.watch("pushMode") === "none" && (
                  <div className="space-y-4 border-t pt-4">
                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="connectionType"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Connection Type *</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {CONNECTION_TYPES.map((type) => (
                                  <SelectItem key={type.value} value={type.value}>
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
                            <FormLabel>Port *</FormLabel>
                            <FormControl>
                              <Input type="number" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <FormField
                      control={form.control}
                      name="ipAddress"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>IP Address *</FormLabel>
                          <FormControl>
                            <Input placeholder="192.168.1.201" {...field} />
                          </FormControl>
                          <FormDescription>
                            Device IP address (must be accessible from server)
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                )}

                {/* Push Mode Settings */}
                {form.watch("pushMode") === "zkteco_push" && (
                  <div className="space-y-4 border-t pt-4 bg-muted/50 p-4 rounded-lg">
                    <div className="space-y-2">
                      <FormLabel className="text-sm font-semibold">Push Configuration</FormLabel>
                      <FormDescription>
                        {editingDevice && editingDevice.pushDeviceId && editingDevice.pushSecret
                          ? "Configure your device to send data to this URL:"
                          : "After saving, you'll receive a push URL and credentials to configure your device."}
                      </FormDescription>
                      {editingDevice && editingDevice.pushDeviceId && editingDevice.pushSecret && (
                        <>
                          <div className="bg-background p-3 rounded border font-mono text-sm break-all">
                            {typeof window !== 'undefined' && `${window.location.origin}/api/attendance/push/zkteco?deviceId=${editingDevice.pushDeviceId}&token=${editingDevice.pushSecret}`}
                          </div>
                          <div className="grid grid-cols-2 gap-4 mt-4">
                            <div>
                              <FormLabel className="text-xs text-muted-foreground">Device ID</FormLabel>
                              <div className="bg-background p-2 rounded border font-mono text-xs break-all">
                                {editingDevice.pushDeviceId}
                              </div>
                            </div>
                            <div>
                              <FormLabel className="text-xs text-muted-foreground">Secret Token</FormLabel>
                              <div className="bg-background p-2 rounded border font-mono text-xs break-all">
                                {editingDevice.pushSecret}
                              </div>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Sync Settings */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Sync Settings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="syncMode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Sync Mode</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {SYNC_MODES.map((mode) => (
                              <SelectItem key={mode.value} value={mode.value}>
                                {mode.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {form.watch("syncMode") === "scheduled" && (
                    <FormField
                      control={form.control}
                      name="syncInterval"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Sync Interval (seconds)</FormLabel>
                          <FormControl>
                            <Input type="number" {...field} />
                          </FormControl>
                          <FormDescription>How often to sync (minimum 60 seconds)</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>
                <FormField
                  control={form.control}
                  name="isActive"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel>Device Active</FormLabel>
                        <FormDescription>
                          Enable or disable this device
                        </FormDescription>
                      </div>
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onCancel}>
                Cancel
              </Button>
              <Button type="submit">Save Device</Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

