import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { 
  Activity, 
  AlertTriangle, 
  CheckCircle2, 
  XCircle, 
  WifiOff,
  RefreshCw,
  Network,
  Clock,
  Info,
  Hash
} from "lucide-react";
import { queryClient, apiRequest } from "@/lib/queryClient";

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

export function DeviceDiagnostics() {
  const [showDetails, setShowDetails] = useState(false);

  const { data: diagnostics, isLoading, refetch } = useQuery<DiagnosticsResult>({
    queryKey: ["/api/device/diagnostics"],
    refetchOnWindowFocus: false,
    retry: false,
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

  const handleRunDiagnostics = () => {
    runDiagnosticsMutation.mutate();
  };

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Device Diagnostics
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center py-8">
            <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Device Diagnostics
          </CardTitle>
          <Button
            size="sm"
            variant="outline"
            onClick={handleRunDiagnostics}
            disabled={runDiagnosticsMutation.isPending}
            data-testid="button-run-diagnostics"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${runDiagnosticsMutation.isPending ? 'animate-spin' : ''}`} />
            {runDiagnosticsMutation.isPending ? "Running..." : "Run Diagnostics"}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {diagnostics && (
          <>
            {/* Status Overview */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="flex items-center gap-3 p-4 border border-border rounded-md">
                <div className={`p-2 rounded-full ${diagnostics.configured ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                  {diagnostics.configured ? (
                    <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400" />
                  ) : (
                    <XCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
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
                    <Network className="h-5 w-5 text-green-600 dark:text-green-400" />
                  ) : (
                    <WifiOff className="h-5 w-5 text-red-600 dark:text-red-400" />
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
                    <Clock className="h-5 w-5 text-blue-600 dark:text-blue-400" />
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
                    <Hash className="h-5 w-5 text-purple-600 dark:text-purple-400" />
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

            {/* Configuration Details */}
            <div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowDetails(!showDetails)}
                className="mb-2"
                data-testid="button-toggle-details"
              >
                <Info className="h-4 w-4 mr-2" />
                {showDetails ? "Hide" : "Show"} Configuration Details
              </Button>

              {showDetails && (
                <div className="p-4 bg-muted/50 rounded-md space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">IP Address:</span>
                    <span className="font-mono">{diagnostics.configDetails.ip}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Port:</span>
                    <span className="font-mono">{diagnostics.configDetails.port}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Timeout:</span>
                    <span className="font-mono">{diagnostics.configDetails.timeout}ms</span>
                  </div>
                  {diagnostics.deviceInfo && (
                    <>
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Firmware:</span>
                        <span className="font-mono">{diagnostics.deviceInfo.firmwareVersion}</span>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Error Details */}
            {diagnostics.connectivity.error && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="ml-2">
                  <strong>Connection Error:</strong> {diagnostics.connectivity.error}
                </AlertDescription>
              </Alert>
            )}

            {/* Recommendations */}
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
                      <AlertDescription className="text-sm">
                        {rec}
                      </AlertDescription>
                    </Alert>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
