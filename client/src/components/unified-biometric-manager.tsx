import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
    refetchInterval: 20000,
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
      return await apiRequest("POST", "/api/device/sync-users-from-logs");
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
      return await apiRequest("POST", `/api/biometric-devices/${deviceId}/sync-attendance`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
      toast({
        title: "Sync Complete",
        description: "Attendance data synced from biometric device",
      });
    },
    onError: () => {
      toast({
        title: "Sync Failed",
        description: "Failed to sync with biometric device",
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

  const selectedEmployee = employees?.find((e) => e.id === parseInt(selectedEmployeeId));
  const syncedEmployees = syncStatus.filter(emp => emp.isSynced);
  const notSyncedEmployees = syncStatus.filter(emp => !emp.isSynced);

  return (
    <div className="space-y-6">
      {/* Device Status Overview */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Network className="h-5 w-5" />
                Device Connection Status
              </CardTitle>
              <CardDescription className="mt-1">
                Monitor and manage your biometric device connectivity
              </CardDescription>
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
        </CardHeader>
        <CardContent className="space-y-4">
          {deviceLoading ? (
            <div className="text-center py-4">
              <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground mx-auto" />
            </div>
          ) : devices.length === 0 ? (
            <div className="text-center py-6">
              <p className="text-sm text-muted-foreground mb-4">No biometric devices configured</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="p-3 border rounded-md">
                  <p className="text-xs text-muted-foreground">Device Name</p>
                  <p className="text-sm font-medium">{primaryDevice?.deviceName || "N/A"}</p>
                </div>
                <div className="p-3 border rounded-md">
                  <p className="text-xs text-muted-foreground">IP Address</p>
                  <p className="text-sm font-mono">{primaryDevice?.ipAddress || "N/A"}</p>
                </div>
                <div className="p-3 border rounded-md">
                  <p className="text-xs text-muted-foreground">Model</p>
                  <p className="text-sm font-medium">{primaryDevice?.deviceModel || "N/A"}</p>
                </div>
                <div className="p-3 border rounded-md">
                  <p className="text-xs text-muted-foreground">Last Sync</p>
                  <p className="text-sm font-mono">
                    {primaryDevice?.lastSyncAt
                      ? format(new Date(primaryDevice.lastSyncAt), "MMM dd, HH:mm")
                      : "Never"}
                  </p>
                </div>
              </div>

              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => runDiagnosticsMutation.mutate()}
                  disabled={runDiagnosticsMutation.isPending}
                >
                  <Activity className="h-4 w-4 mr-2" />
                  {runDiagnosticsMutation.isPending ? "Running..." : "Run Diagnostics"}
                </Button>
                <Button
                  size="sm"
                  variant="default"
                  onClick={() => primaryDevice && deviceSyncMutation.mutate(primaryDevice.id)}
                  disabled={deviceSyncMutation.isPending || !primaryDevice}
                >
                  <Download className="h-4 w-4 mr-2" />
                  {deviceSyncMutation.isPending ? "Syncing..." : "Sync Now"}
                </Button>
              </div>
              <div className="text-xs text-muted-foreground">
                Automatic sync runs every 30 seconds. Click "Sync Now" for immediate sync.
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Diagnostics */}
      {diagnostics && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              Device Diagnostics
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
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
                  <p className="text-sm font-medium">Configuration</p>
                  <p className="text-xs text-muted-foreground">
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
                  <p className="text-sm font-medium">Connectivity</p>
                  <p className="text-xs text-muted-foreground">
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
                    <p className="text-sm font-medium">Response Time</p>
                    <p className="text-xs text-muted-foreground">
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
                    <p className="text-sm font-medium">Device Serial#</p>
                    <p className="text-xs text-muted-foreground">
                      {diagnostics.deviceInfo.serialNumber}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {diagnostics.connectivity.error && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="ml-2">
                  <strong>Connection Error:</strong> {diagnostics.connectivity.error}
                </AlertDescription>
              </Alert>
            )}

            {diagnostics.recommendations.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-sm font-semibold flex items-center gap-2">
                  <Info className="h-4 w-4" />
                  Recommendations
                </h4>
                <div className="space-y-2">
                  {diagnostics.recommendations.map((rec, index) => (
                    <Alert
                      key={index}
                      variant={diagnostics.connectivity.canConnect ? "default" : "destructive"}
                    >
                      <AlertDescription className="text-sm">{rec}</AlertDescription>
                    </Alert>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Employee Management Tabs */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5" />
            Employee & Device Management
          </CardTitle>
          <CardDescription>
            Manage employee sync status and device user management
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="status">Sync Status</TabsTrigger>
              <TabsTrigger value="manage">Manage Users</TabsTrigger>
            </TabsList>

            <TabsContent value="status" className="space-y-4 mt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Employee Sync Status</h3>
                <div className="flex items-center gap-3">
                  <div className="flex gap-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3 text-green-600" />
                      Synced ({syncedEmployees.length})
                    </span>
                    <span className="flex items-center gap-1">
                      <XCircle className="h-3 w-3 text-red-600" />
                      Not Synced ({notSyncedEmployees.length})
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => syncUsersFromDeviceMutation.mutate()}
                    disabled={syncUsersFromDeviceMutation.isPending}
                  >
                    {syncUsersFromDeviceMutation.isPending ? (
                      <RefreshCw className="h-3 w-3 mr-1 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3 mr-1" />
                    )}
                    Sync from Device
                  </Button>
                </div>
              </div>

              {syncStatusLoading ? (
                <div className="text-center py-4 text-sm text-muted-foreground">
                  Loading sync status...
                </div>
              ) : syncStatus.length === 0 ? (
                <div className="text-center py-4 text-sm text-muted-foreground">
                  No employees found
                </div>
              ) : (
                <div className="border rounded-md max-h-96 overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Employee</TableHead>
                        <TableHead>Employee ID</TableHead>
                        <TableHead>Biometric ID</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Last Attendance</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {syncStatus.map((emp) => (
                        <TableRow key={emp.id}>
                          <TableCell className="font-medium">
                            {emp.firstName} {emp.lastName}
                          </TableCell>
                          <TableCell className="font-mono text-sm">{emp.employeeId}</TableCell>
                          <TableCell className="font-mono text-sm">
                            {emp.biometricId || (
                              <span className="text-muted-foreground">Not set</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {emp.isSynced ? (
                              <Badge className="bg-green-600">
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                Synced
                              </Badge>
                            ) : (
                              <Badge variant="destructive">
                                <XCircle className="h-3 w-3 mr-1" />
                                Not Synced
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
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
                <label className="text-sm font-medium mb-2 block">Select Employee</label>
                <Select value={selectedEmployeeId} onValueChange={setSelectedEmployeeId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose employee" />
                  </SelectTrigger>
                  <SelectContent>
                    {employees?.map((emp) => (
                      <SelectItem key={emp.id} value={emp.id.toString()}>
                        {emp.firstName} {emp.lastName}
                        {emp.biometricId && (
                          <Badge variant="secondary" className="ml-2">
                            ID: {emp.biometricId}
                          </Badge>
                        )}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedEmployee && (
                <div className="p-4 bg-muted/50 rounded-md space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Name:</span>
                    <span className="font-medium">
                      {selectedEmployee.firstName} {selectedEmployee.lastName}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Employee ID:</span>
                    <span className="font-mono">{selectedEmployee.employeeId}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Biometric ID:</span>
                    <span className="font-mono">
                      {selectedEmployee.biometricId || "Not set"}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex gap-3 pt-4 border-t border-border">
                <Button
                  onClick={() => setShowAddConfirm(true)}
                  disabled={!selectedEmployeeId || addUserMutation.isPending || removeUserMutation.isPending}
                  className="flex-1"
                >
                  {addUserMutation.isPending ? (
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <UserPlus className="h-4 w-4 mr-2" />
                  )}
                  Add to Device
                </Button>
                <Button
                  onClick={() => setShowRemoveConfirm(true)}
                  disabled={!selectedEmployeeId || addUserMutation.isPending || removeUserMutation.isPending}
                  variant="destructive"
                  className="flex-1"
                >
                  {removeUserMutation.isPending ? (
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <UserMinus className="h-4 w-4 mr-2" />
                  )}
                  Remove from Device
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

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
    </div>
  );
}

