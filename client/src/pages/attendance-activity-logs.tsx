import { useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import {
  ScrollText,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
  Activity,
  Fingerprint,
} from "lucide-react";
import { format } from "date-fns";

type ActivityLog = {
  id: number;
  employeeId: number;
  employeeName: string | null;
  action: "CLOCK_IN" | "CLOCK_OUT";
  punchTime: string;
  source: string;
  deviceId: string | null;
  deviceName: string | null;
  createdAt: string;
  message: string;
};

type ActivityLogsResponse = {
  logs: ActivityLog[];
  nextCursor: number | null;
  hasMore: boolean;
};

function sourceLabel(source: string) {
  switch (source) {
    case "csv_upload":
      return "CSV Import";
    case "manual":
      return "Manual Entry";
    case "push":
      return "Device Push";
    default:
      return "Device Sync";
  }
}

function getInitials(name: string | null) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

function ActionBadge({ action }: { action: string }) {
  const isIn = action === "CLOCK_IN";
  return (
    <Badge
      className={
        isIn
          ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/15"
          : "bg-amber-500/15 text-amber-400 border-amber-500/30 hover:bg-amber-500/15"
      }
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      {isIn ? (
        <span className="inline-flex items-center gap-1.5">
          <LogIn className="h-3 w-3" />
          Clock In
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5">
          <LogOut className="h-3 w-3" />
          Clock Out
        </span>
      )}
    </Badge>
  );
}

export default function AttendanceActivityLogs() {
  const [search, setSearch] = useState("");

  const {
    data,
    isLoading,
    isFetching,
    fetchNextPage,
    hasNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: ["/api/attendance/activity-logs"],
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "50" });
      if (pageParam != null) params.set("cursor", String(pageParam));
      const res = await apiRequest(
        "GET",
        `/api/attendance/activity-logs?${params.toString()}`,
      );
      if (!res.ok) throw new Error("Failed to load activity logs");
      return (await res.json()) as ActivityLogsResponse;
    },
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.nextCursor ?? undefined : undefined,
    refetchInterval: 30_000,
  });

  const logs = useMemo(() => {
    const flat = data?.pages.flatMap((page) => page.logs) ?? [];
    const seen = new Set<number>();
    return flat.filter((log) => {
      if (seen.has(log.id)) return false;
      seen.add(log.id);
      return true;
    });
  }, [data]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (log) =>
        log.employeeName?.toLowerCase().includes(q) ||
        log.message.toLowerCase().includes(q) ||
        sourceLabel(log.source).toLowerCase().includes(q),
    );
  }, [logs, search]);

  const stats = useMemo(() => {
    const clockIns = logs.filter((l) => l.action === "CLOCK_IN").length;
    const clockOuts = logs.filter((l) => l.action === "CLOCK_OUT").length;
    return { total: logs.length, clockIns, clockOuts };
  }, [logs]);

  return (
    <div
      className="relative w-full min-w-0 flex-1 flex flex-col min-h-0"
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      <div className="relative w-full flex-1 flex flex-col min-h-0 bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden">
        <div className="absolute bg-[rgba(47,140,255,0.08)] blur-[120px] rounded-full w-[420px] h-[420px] -left-32 top-0 pointer-events-none" />
        <div className="absolute bg-[rgba(178,76,255,0.06)] blur-[100px] rounded-full w-[360px] h-[360px] right-0 bottom-0 pointer-events-none" />

        <div className="relative px-6 pt-6 pb-4 shrink-0">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 border border-primary/25">
                  <ScrollText className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <h1 className="text-xl font-semibold text-[#f9faff] leading-tight">
                    Attendance Activity Logs
                  </h1>
                  <p className="text-sm text-[#8a90a3] mt-0.5">
                    A live audit trail of processed clock-ins and clock-outs
                  </p>
                </div>
              </div>
            </div>

            <PurpleLiquidButton
              onClick={() => refetch()}
              disabled={isFetching}
              icon={RefreshCw}
              iconSize={16}
              className={isFetching ? "[&_svg]:animate-spin" : ""}
            >
              {isFetching ? "Refreshing..." : "Refresh"}
            </PurpleLiquidButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6">
            {[
              {
                label: "Total Events",
                value: stats.total,
                icon: Activity,
                accent: "text-primary",
              },
              {
                label: "Clock Ins",
                value: stats.clockIns,
                icon: LogIn,
                accent: "text-emerald-400",
              },
              {
                label: "Clock Outs",
                value: stats.clockOuts,
                icon: LogOut,
                accent: "text-amber-400",
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.5)] px-4 py-3 flex items-center gap-3"
              >
                <div className="h-9 w-9 rounded-lg bg-white/5 flex items-center justify-center">
                  <stat.icon className={`h-4 w-4 ${stat.accent}`} />
                </div>
                <div>
                  <p className="text-xs text-[#8a90a3] uppercase tracking-wide">
                    {stat.label}
                  </p>
                  <p className="text-lg font-semibold text-[#f9faff]">
                    {isLoading ? "—" : stat.value}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="relative mt-5 bg-[rgba(14,22,42,0.6)] h-[40px] rounded-[10px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8a90a3]" />
            <Input
              placeholder="Search by employee or source..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-full bg-transparent border-0 pl-10 text-sm text-[#f9faff] placeholder:text-[#8a90a3] focus-visible:ring-0"
            />
          </div>
        </div>

        <div className="relative px-6 pb-6 flex-1 flex flex-col min-h-0">
          <div className="rounded-xl border border-[rgba(38,52,83,0.5)] flex-1 flex flex-col min-h-0 overflow-hidden bg-[rgba(14,22,42,0.35)]">
            <div className="hidden md:grid grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1fr)] gap-4 px-5 py-3 border-b border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.4)]">
              {["Employee", "Action", "Punch Time", "Source", "Recorded"].map(
                (col) => (
                  <span
                    key={col}
                    className="text-xs font-medium uppercase tracking-wider text-[#8a90a3]"
                  >
                    {col}
                  </span>
                ),
              )}
            </div>

            {isLoading ? (
              <div className="p-5 space-y-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton
                    key={i}
                    className="h-14 w-full bg-[rgba(38,52,83,0.4)] rounded-lg"
                  />
                ))}
              </div>
            ) : filteredLogs.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center px-6 text-center min-h-0">
                <div className="h-14 w-14 rounded-2xl bg-white/5 border border-[rgba(38,52,83,0.5)] flex items-center justify-center mb-4">
                  <Fingerprint className="h-7 w-7 text-[#8a90a3]" />
                </div>
                <h3 className="text-base font-medium text-[#f9faff] mb-1">
                  {search ? "No matching events" : "No activity yet"}
                </h3>
                <p className="text-sm text-[#8a90a3] max-w-sm">
                  {search
                    ? "Try a different search term or clear the filter."
                    : "New punches from device sync or imports will appear here automatically. Each event is logged once."}
                </p>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto min-h-0 divide-y divide-[rgba(38,52,83,0.4)]">
                {filteredLogs.map((log) => (
                  <div
                    key={log.id}
                    className="px-5 py-4 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1fr)] gap-3 md:gap-4 md:items-center">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-9 w-9 shrink-0 rounded-full bg-gradient-to-br from-primary/30 to-purple-500/20 border border-white/10 flex items-center justify-center text-xs font-semibold text-[#f9faff]">
                          {getInitials(log.employeeName)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#f9faff] truncate">
                            {log.employeeName ?? "Unknown Employee"}
                          </p>
                          {log.deviceName && (
                            <p className="text-xs text-[#8a90a3] truncate">
                              {log.deviceName}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="md:block">
                        <span className="md:hidden text-xs text-[#8a90a3] mr-2">
                          Action
                        </span>
                        <ActionBadge action={log.action} />
                      </div>

                      <div>
                        <span className="md:hidden text-xs text-[#8a90a3] block mb-0.5">
                          Punch Time
                        </span>
                        <p className="text-sm text-[#f9faff]">
                          {format(new Date(log.punchTime), "MMM d, yyyy")}
                        </p>
                        <p className="text-xs text-[#8a90a3]">
                          {format(new Date(log.punchTime), "h:mm:ss a")}
                        </p>
                      </div>

                      <div>
                        <span className="md:hidden text-xs text-[#8a90a3] block mb-0.5">
                          Source
                        </span>
                        <Badge
                          variant="outline"
                          className="border-[rgba(38,52,83,0.6)] text-[#c3c8d9] bg-transparent"
                        >
                          {sourceLabel(log.source)}
                        </Badge>
                      </div>

                      <div>
                        <span className="md:hidden text-xs text-[#8a90a3] block mb-0.5">
                          Recorded
                        </span>
                        <p className="text-sm text-[#c3c8d9]">
                          {format(new Date(log.createdAt), "MMM d, h:mm a")}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {hasNextPage && !search && (
            <div className="flex justify-center mt-4 shrink-0">
              <PurpleLiquidButton
                onClick={() => fetchNextPage()}
                disabled={isFetching}
              >
                Load more events
              </PurpleLiquidButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
