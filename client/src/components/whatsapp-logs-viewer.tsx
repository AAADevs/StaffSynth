import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, ChevronLeft, ChevronRight, Filter } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { apiRequest, queryClient } from "@/lib/queryClient";

type WhatsAppLog = {
  id: number;
  companyId: string;
  employeeId?: number | null;
  eventType: string;
  status: "success" | "failed" | "queued" | "skipped";
  error?: string | null;
  retries?: number;
  createdAt: string;
};

type LogsResponse = {
  logs: WhatsAppLog[];
  total: number;
  page: number;
  pages: number;
};

type StatsResponse = {
  sentThisMonth: number;
  failedThisMonth: number;
  queuedCount: number;
  lastWebhookEvent: string | null;
  lastMessageSentAt: string | null;
};

const statusColors: Record<string, string> = {
  success: "bg-green-500/20 text-green-400 border-green-500/30",
  failed: "bg-red-500/20 text-red-400 border-red-500/30",
  queued: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  skipped: "bg-gray-500/20 text-gray-400 border-gray-500/30",
};

const eventTypeLabels: Record<string, string> = {
  clock_in: "Clock In",
  clock_out: "Clock Out",
  missed: "Missed Punch",
  manual_edit: "Manual Edit",
};

export function WhatsAppLogsViewer() {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [eventTypeFilter, setEventTypeFilter] = useState<string>("all");
  const limit = 10;

  // Fetch logs
  const { data: logsData, isLoading: logsLoading, refetch } = useQuery<LogsResponse>({
    queryKey: ["/api/integrations/whatsapp/logs", page, statusFilter, eventTypeFilter],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (eventTypeFilter !== "all") params.set("eventType", eventTypeFilter);

      const res = await apiRequest("GET", `/api/integrations/whatsapp/logs?${params}`);
      if (!res.ok) {
        throw new Error("Failed to load logs");
      }
      return res.json();
    },
  });

  // Fetch stats
  const { data: stats } = useQuery<StatsResponse>({
    queryKey: ["/api/integrations/whatsapp/stats"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/integrations/whatsapp/stats");
      if (!res.ok) {
        throw new Error("Failed to load stats");
      }
      return res.json();
    },
  });

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/integrations/whatsapp/logs"] });
    queryClient.invalidateQueries({ queryKey: ["/api/integrations/whatsapp/stats"] });
    refetch();
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <Card className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-[#f9faff]">Message Logs</CardTitle>
            <CardDescription className="text-[#c3c8d9]">
              View WhatsApp notification history and delivery status.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            className="border-[rgba(38,52,83,0.5)] bg-transparent text-[#f9faff] hover:bg-[rgba(47,140,255,0.15)]"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
        </div>

        {/* Stats Summary */}
        {stats && (
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.6)] p-3">
              <p className="text-xs text-[#8a90a3]">Sent This Month</p>
              <p className="text-xl font-semibold text-green-400">{stats.sentThisMonth}</p>
            </div>
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.6)] p-3">
              <p className="text-xs text-[#8a90a3]">Failed This Month</p>
              <p className="text-xl font-semibold text-red-400">{stats.failedThisMonth}</p>
            </div>
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.6)] p-3">
              <p className="text-xs text-[#8a90a3]">Queued</p>
              <p className="text-xl font-semibold text-yellow-400">{stats.queuedCount}</p>
            </div>
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.6)] p-3">
              <p className="text-xs text-[#8a90a3]">Last Sent</p>
              <p className="text-sm font-medium text-[#f9faff]">
                {stats.lastMessageSentAt ? formatDate(stats.lastMessageSentAt) : "Never"}
              </p>
            </div>
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[#8a90a3]" />
            <span className="text-sm text-[#8a90a3]">Filter:</span>
          </div>
          <Select value={statusFilter} onValueChange={(val) => { setStatusFilter(val); setPage(1); }}>
            <SelectTrigger className="w-[130px] border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.7)] text-[#f9faff]">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="success">Success</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
              <SelectItem value="queued">Queued</SelectItem>
              <SelectItem value="skipped">Skipped</SelectItem>
            </SelectContent>
          </Select>
          <Select value={eventTypeFilter} onValueChange={(val) => { setEventTypeFilter(val); setPage(1); }}>
            <SelectTrigger className="w-[150px] border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.7)] text-[#f9faff]">
              <SelectValue placeholder="Event Type" />
            </SelectTrigger>
            <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
              <SelectItem value="all">All Events</SelectItem>
              <SelectItem value="clock_in">Clock In</SelectItem>
              <SelectItem value="clock_out">Clock Out</SelectItem>
              <SelectItem value="missed">Missed Punch</SelectItem>
              <SelectItem value="manual_edit">Manual Edit</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Logs Table */}
        <div className="rounded-[12px] border border-[rgba(38,52,83,0.5)] overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="border-[rgba(38,52,83,0.5)] hover:bg-transparent">
                <TableHead className="text-[#c3c8d9]">Date</TableHead>
                <TableHead className="text-[#c3c8d9]">Event</TableHead>
                <TableHead className="text-[#c3c8d9]">Status</TableHead>
                <TableHead className="text-[#c3c8d9]">Retries</TableHead>
                <TableHead className="text-[#c3c8d9]">Error</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logsLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-[#8a90a3] py-8">
                    Loading logs...
                  </TableCell>
                </TableRow>
              ) : logsData?.logs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-[#8a90a3] py-8">
                    No logs found
                  </TableCell>
                </TableRow>
              ) : (
                logsData?.logs.map((log) => (
                  <TableRow key={log.id} className="border-[rgba(38,52,83,0.5)] hover:bg-[rgba(47,140,255,0.05)]">
                    <TableCell className="text-[#f9faff] text-sm whitespace-nowrap">
                      {formatDate(log.createdAt)}
                    </TableCell>
                    <TableCell className="text-[#f9faff]">
                      <Badge variant="outline" className="border-[rgba(38,52,83,0.5)] text-[#c3c8d9]">
                        {eventTypeLabels[log.eventType] || log.eventType}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge className={`${statusColors[log.status]} border`}>
                        {log.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-[#c3c8d9]">
                      {log.retries || 0}
                    </TableCell>
                    <TableCell className="text-red-400 text-sm max-w-[200px] truncate">
                      {log.error || "-"}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        {logsData && logsData.pages > 1 && (
          <div className="flex items-center justify-between pt-2">
            <p className="text-sm text-[#8a90a3]">
              Page {logsData.page} of {logsData.pages} ({logsData.total} total)
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="border-[rgba(38,52,83,0.5)] bg-transparent text-[#f9faff] hover:bg-[rgba(47,140,255,0.15)] disabled:opacity-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(logsData.pages, p + 1))}
                disabled={page >= logsData.pages}
                className="border-[rgba(38,52,83,0.5)] bg-transparent text-[#f9faff] hover:bg-[rgba(47,140,255,0.15)] disabled:opacity-50"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
