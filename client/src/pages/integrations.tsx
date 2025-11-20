import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { RefreshCw, CheckCircle, Activity, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { format } from "date-fns";
import type { SyncLog } from "@shared/schema";
import { ManualBitrixSync } from "@/components/manual-bitrix-sync";
import { ConfirmDialog } from "@/components/confirm-dialog";

export default function Integrations() {
  const { toast } = useToast();
  const [showBitrixSyncConfirm, setShowBitrixSyncConfirm] = useState(false);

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


  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold text-foreground" data-testid="heading-integrations">
          Integrations
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Manage connections with Bitrix24 CRM
        </p>
      </div>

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

      {/* Manual Integration Tools */}
      <div>
        <h2 className="text-2xl font-semibold text-foreground mb-1">
          Manual Integration Tools
        </h2>
        <p className="text-sm text-muted-foreground mb-6">
          Use these tools when automatic sync is unavailable or for manual data entry
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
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
    </div>
  );
}
