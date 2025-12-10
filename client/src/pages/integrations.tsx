import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { RefreshCw, CheckCircle, Activity, XCircle, Link2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { format } from "date-fns";
import type { SyncLog } from "@shared/schema";
import { ManualBitrixSync } from "@/components/manual-bitrix-sync";
import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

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
    <div className="space-y-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Bitrix24 Integration Container */}
      <div className="relative overflow-hidden rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] bg-transparent">
        {/* Background layers */}
        <div className="absolute bg-[rgba(8,13,31,0.6)] h-full left-0 top-0 w-full" />
        <div 
          className="absolute h-full left-0 top-0 w-full"
          style={{
            backgroundImage: "linear-gradient(166.0304053343266deg, rgba(178, 76, 255, 0.05) 0%, rgba(0, 0, 0, 0) 50%, rgba(47, 140, 255, 0.05) 100%)"
          }}
        />
        {/* Blur effect */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[200px] rounded-full size-[184px] top-[16px] pointer-events-none" />
        
        {/* Content */}
        <div className="relative flex flex-col gap-[20px] px-6 pt-6 pb-6 z-10">
          {/* Header */}
          <div className="flex items-center justify-between w-full">
            <div className="flex gap-[10px] items-center">
              {/* Icon with gradient border */}
              <div className="bg-gradient-to-b from-[rgba(47,140,255,0.2)] to-[rgba(178,76,255,0.2)] p-[2px] rounded-[10px] shadow-[0px_10px_15px_-3px_rgba(47,140,255,0.5),0px_4px_6px_-4px_rgba(47,140,255,0.5)] shrink-0 w-[40px] h-[40px]">
                <div className="bg-[#050814] flex h-[36px] w-[36px] items-center justify-center rounded-[10px]">
                  <Link2 className="w-5 h-5 text-[#f9faff]" />
                </div>
              </div>
              <div className="flex flex-col gap-1 justify-center">
                <h2 className="text-[16px] leading-[24px] text-[#f9faff] m-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Bitrix24 Integration
                </h2>
                <p className="text-[14px] leading-[20px] text-[#c3c8d9] m-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  View all shifts organized by day of the week
                </p>
              </div>
            </div>
            <div className="shrink-0">
              <PurpleLiquidButton
                onClick={() => setShowBitrixSyncConfirm(true)}
                disabled={syncMutation.isPending}
                icon={RefreshCw}
                iconSize={16}
                width={165}
                height={36}
                borderRadius={10}
                data-testid="button-sync-bitrix24"
                className={syncMutation.isPending ? "opacity-50" : ""}
              >
                {syncMutation.isPending ? "Syncing..." : "Sync Now"}
              </PurpleLiquidButton>
            </div>
          </div>

          {/* Connection Status */}
          <div className="relative bg-[rgba(8,13,31,0.2)] h-[80px] overflow-hidden rounded-[14px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] w-full">
            <div className="absolute bg-[rgba(14,22,42,0.6)] h-[80px] left-0 top-1/2 -translate-y-1/2 w-full" />
            <div 
              className="absolute h-[80px] left-0 rounded-[14px] top-1/2 -translate-y-1/2 w-full"
              style={{
                backgroundImage: "linear-gradient(176.0750512856962deg, rgba(47, 140, 255, 0.01) 0%, rgba(0, 0, 0, 0) 100%)"
              }}
            />
            {/* Blur effects */}
            <div className="absolute bg-[rgba(178,76,255,0.4)] blur-[100px] filter left-[-19px] rounded-[10px] size-[137px] top-[-34.5px] pointer-events-none" />
            <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] filter h-[92px] left-[806px] rounded-[10px] top-[34px] w-[376px] pointer-events-none" />
            
            <div className="relative flex items-center justify-between h-full pl-[30px] pr-[30px] z-10">
              <div className="flex flex-col justify-center">
                <p className="text-[20px] leading-[24px] text-[#c3c8d9] mb-0" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                  Connection Status
                </p>
                <p className="text-[14px] leading-[24px] text-[#c3c8d9] mt-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Webhook configured
                </p>
              </div>
              <div className="relative h-[28px] shrink-0 flex items-center">
                <div className="absolute bg-[rgba(47,140,255,0.3)] blur filter h-[28px] left-0 rounded-full top-1/2 -translate-y-1/2 w-[83px]" />
                <div className="relative bg-[rgba(47,140,255,0.2)] border border-[rgba(47,140,255,0.4)] flex h-[28px] items-center justify-center px-[13px] py-[7px] rounded-full w-[82.5px]">
                  <p className="text-[12px] leading-[16px] text-[#76b4ff] whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Connected
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Last Synced and Auto Sync */}
          <div className="flex flex-col gap-[10px] w-full">
            <div className="flex items-center justify-between w-full">
              <p className="text-[16px] leading-[24px] text-[#f9faff] m-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Last Synced
              </p>
              <p className="text-[16px] leading-[24px] text-[#8a90a3] m-0 shrink-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                {syncLogs && syncLogs.length > 0
                  ? format(new Date(syncLogs[0].createdAt), "MMM dd, hh:mm a")
                  : "Never"}
              </p>
            </div>
            <div className="flex items-center justify-between w-full">
              <p className="text-[16px] leading-[24px] text-[#f9faff] m-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Auto Sync
              </p>
              <div className="relative h-[30px] shrink-0 flex items-center">
                <div className="absolute bg-[rgba(92,255,113,0.3)] blur-lg filter h-[30px] left-0 opacity-[0.857] rounded-full top-1/2 -translate-y-1/2 w-[65px]" />
                <div className="relative bg-[rgba(92,255,113,0.2)] flex h-[30px] items-center justify-center px-[15px] py-0 rounded-full">
                  <p className="text-[12px] leading-[16px] text-[#c4ffd0] whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Enabled
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Manual Integration Tools */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ManualBitrixSync />
        
        {/* Syncing History Container */}
        <div className="relative overflow-hidden rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] bg-transparent min-h-[549px]">
          {/* Background layers */}
          <div className="absolute bg-[rgba(8,13,31,0.6)] h-full left-0 top-0 w-full" />
          <div 
            className="absolute h-full left-0 top-0 w-full"
            style={{
              backgroundImage: "linear-gradient(137.87229318520127deg, rgba(178, 76, 255, 0.05) 0%, rgba(0, 0, 0, 0) 50%, rgba(47, 140, 255, 0.05) 100%)"
            }}
          />
          {/* Blur effect */}
          <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-0 rounded-full size-[256px] top-[116px] pointer-events-none" />
          
          {/* Content */}
          <div className="relative px-6 pt-6 pb-6 z-10 min-h-[549px] flex flex-col">
            <p className="text-[16px] leading-[24px] text-[#f9faff] mb-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Syncing History
            </p>
            
            {logsLoading ? (
              <div className="space-y-3 mt-6">
                {[...Array(5)].map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            ) : syncLogs && syncLogs.length > 0 ? (
              <div className="space-y-3 mt-6" data-testid="list-sync-logs">
                {syncLogs.slice(0, 10).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between p-4 rounded-lg border border-[rgba(38,52,83,0.5)] hover:opacity-80 transition-opacity"
                  >
                    <div className="flex items-center gap-3">
                      {log.status === "success" ? (
                        <CheckCircle className="w-5 h-5 text-green-600" />
                      ) : log.status === "failed" ? (
                        <XCircle className="w-5 h-5 text-destructive" />
                      ) : (
                        <RefreshCw className="w-5 h-5 text-[#c3c8d9] animate-spin" />
                      )}
                      <div>
                        <p className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          {log.syncType.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                        </p>
                        <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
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
              <div className="flex-1 flex items-center justify-center">
                <div className="flex flex-col items-center justify-center">
                  <div className="relative size-[64px] mb-4 flex items-center justify-center">
                    <div className="absolute bg-[rgba(47,140,255,0.2)] blur-xl filter left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full size-[64px]" />
                    <RefreshCw className="w-8 h-8 text-[#c3c8d9] relative z-10" />
                  </div>
                  <p className="text-[16px] leading-[24px] text-[#8a90a3] text-center" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    No sync history yet
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      
      {/* Bitrix24 Sync Confirmation Dialog */}
      <Dialog open={showBitrixSyncConfirm} onOpenChange={setShowBitrixSyncConfirm}>
        <DialogContent className="max-w-[520px] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden">
          <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[520px] min-h-[295px] rounded-[14px] overflow-hidden flex flex-col">
            {/* Background layers */}
            <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
            
            {/* Purple blur effect */}
            <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[488px] rounded-full w-[256px] h-[256px] top-[580px] pointer-events-none" />
            
            {/* Content */}
            <div className="relative w-full min-h-[295px] flex flex-col items-center pt-[20px] pb-[23px]">
              {/* Close Button */}
              <DialogClose className="absolute right-[20px] top-[20px] w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors z-10">
                <X className="w-6 h-6" />
              </DialogClose>
              
              {/* Sync Icon */}
              <div className="w-[60px] h-[60px] rounded-full bg-[rgba(178,76,255,0.16)] border border-[rgba(178,76,255,0.1)] flex items-center justify-center mb-[15px]">
                <RefreshCw className="w-7 h-7 text-[#b24cff]" />
              </div>
              
              {/* Title */}
              <h2 
                className="text-[24px] leading-[32px] text-[#f9faff] text-center mb-[8px] px-4"
                style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
              >
                Sync with Bitrix24
              </h2>
              
              {/* Description */}
              <p 
                className="w-[403px] text-[14px] leading-[20px] text-[#c3c8d9] text-center mb-[20px] px-4"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Are you sure you want to sync all employee data with Bitrix24 CRM? This will update employee records in your CRM system and may take a few moments to complete.
              </p>
              
              {/* Divider */}
              <div className="w-[460px] mb-[21px]">
                <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
              </div>
              
              {/* Action Buttons */}
              <div className="flex gap-[10px] items-center">
                <button
                  type="button"
                  onClick={() => setShowBitrixSyncConfirm(false)}
                  className="relative h-[46px] w-[163px] bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#f9faff] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  {/* Liquid-button border effect */}
                  <div 
                    className="absolute inset-0 rounded-[14px] z-0"
                    style={{
                      padding: '1px',
                      background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                      WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                      WebkitMaskComposite: 'xor',
                      mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                      maskComposite: 'exclude',
                      pointerEvents: 'none'
                    }}
                  />
                  <span className="relative z-10">Cancel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    syncMutation.mutate("employees");
                    setShowBitrixSyncConfirm(false);
                  }}
                  disabled={syncMutation.isPending}
                  className="relative h-[46px] w-[163px] bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#b24cff] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  {/* Liquid-button border effect */}
                  <div 
                    className="absolute inset-0 rounded-[14px] z-0"
                    style={{
                      padding: '1px',
                      background: 'linear-gradient(-45deg, rgba(178,76,255,0.4) 0%, rgba(178,76,255,0.15) 25%, rgba(178,76,255,0.05) 50%, rgba(178,76,255,0.15) 75%, rgba(178,76,255,0.4) 100%)',
                      WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                      WebkitMaskComposite: 'xor',
                      mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                      maskComposite: 'exclude',
                      pointerEvents: 'none'
                    }}
                  />
                  <span className="relative z-10">{syncMutation.isPending ? "Syncing..." : "Sync Now"}</span>
                </button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
