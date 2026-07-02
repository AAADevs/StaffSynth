import { useState } from "react";
import { Bell, CheckCheck, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { useClearAllNotifications, useClearNotifications, useMarkAllRead, useMarkRead, useNotifications } from "@/hooks/useNotifications";
import { EssPageShell, ESS_CARD_CLASS } from "@/components/ess/ess-page-shell";

export default function Notifications() {
  const { data, isLoading, error } = useNotifications(1, 100);
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();
  const clearSelected = useClearNotifications(1, 100);
  const clearAll = useClearAllNotifications(1, 100);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const items = data?.items ?? [];
  const unreadCount = items.filter((item: any) => !item.readAt).length;

  const toggleSelected = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <EssPageShell>
    <Card className={`w-full max-w-none rounded-[16px] ${ESS_CARD_CLASS}`}>
      <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="flex items-center gap-2 text-[#f9faff]">
          <Bell className="h-5 w-5 text-[#8fc4ff]" />
          Notifications
          {unreadCount > 0 && <Badge className="bg-[#2f8cff] text-white">{unreadCount} unread</Badge>}
        </CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" className="text-[#8fc4ff]" disabled={items.length === 0 || markAllRead.isPending} onClick={() => markAllRead.mutate()}>
            <CheckCheck className="mr-2 h-4 w-4" />
            Mark All Read
          </Button>
          <Button
            variant="ghost"
            className="text-[#ff6b9c]"
            disabled={selectedIds.size === 0 || clearSelected.isPending}
            onClick={() => clearSelected.mutate(Array.from(selectedIds), { onSuccess: () => setSelectedIds(new Set()) })}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Clear Selected
          </Button>
          <Button variant="ghost" className="text-[#ff6b9c]" disabled={items.length === 0 || clearAll.isPending} onClick={() => clearAll.mutate()}>
            Clear All
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="py-12 text-center text-[#c3c8d9]">Loading notifications...</p>
        ) : error ? (
          <p className="py-12 text-center text-[#ff6b9c]">Unable to load notifications.</p>
        ) : items.length === 0 ? (
          <p className="py-12 text-center text-[#c3c8d9]">No notifications yet.</p>
        ) : (
          <div className="space-y-3">
            {items.map((item: any) => {
              const id = String(item.id ?? item._id);
              return (
                <div key={id} className="flex gap-3 rounded-[14px] border border-[rgba(91,112,151,0.22)] bg-[rgba(38,52,83,0.22)] p-4">
                  <Checkbox checked={selectedIds.has(id)} onCheckedChange={() => toggleSelected(id)} className="mt-1" />
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => !item.readAt && markRead.mutate([id])}
                  >
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <h3 className={`font-medium ${item.readAt ? "text-[#c3c8d9]" : "text-[#f9faff]"}`}>{item.title}</h3>
                      {!item.readAt && <Badge className="bg-[rgba(47,140,255,0.18)] text-[#8fc4ff]">New</Badge>}
                    </div>
                    <p className="text-sm text-[#c3c8d9]">{item.message}</p>
                    <p className="mt-2 text-xs text-[#8a90a3]">{new Date(item.createdAt).toLocaleString()}</p>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
      </Card>
    </EssPageShell>
  );
}
