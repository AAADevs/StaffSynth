import React, { useEffect, useRef, useState, forwardRef } from 'react';
import { useNotifications, useMarkRead, useMarkAllRead, useClearNotifications, useClearAllNotifications } from '@/hooks/useNotifications';
import { formatDistanceToNowStrict, parseISO } from 'date-fns';

type Props = {
  open: boolean;
  onClose: () => void;
  position: { top: number; left: number };
};

export const NotificationsDropdown = forwardRef<HTMLDivElement, Props>(({ open, onClose, position }, forwardedRef) => {
  const { data } = useNotifications(1, 20);
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();
  const clearSelected = useClearNotifications(1, 20);
  const clearAll = useClearAllNotifications(1, 20);
  const ref = useRef<HTMLDivElement | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!open) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown') setFocusedIndex((i) => Math.min((data?.items?.length || 0) - 1, i + 1));
      if (e.key === 'ArrowUp') setFocusedIndex((i) => Math.max(0, i - 1));
      if (e.key === 'Enter' && focusedIndex >= 0) {
        const item = data?.items?.[focusedIndex];
        if (item && !item.readAt) handleClick(item);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, focusedIndex, data]);

  useEffect(() => {
    if (!open) {
      setSelectedIds(new Set());
    }
  }, [open]);

  const handleClick = (item: any) => {
    if (!item.readAt) {
      markRead.mutate([String(item.id ?? item._id)]);
    }
    // Optionally navigate to resource if meta contains url
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleClearSelected = () => {
    if (selectedIds.size === 0) return;
    clearSelected.mutate(Array.from(selectedIds), {
      onSuccess: () => setSelectedIds(new Set()),
    });
  };

  const handleClearAll = () => {
    if (!data?.items?.length) return;
    const confirmed = window.confirm("Clear all notifications? This cannot be undone.");
    if (!confirmed) return;
    clearAll.mutate(undefined, {
      onSuccess: () => setSelectedIds(new Set()),
    });
  };

  const unreadFirst = (items: any[] = []) => {
    return [...items].sort((a, b) => {
      const aUnread = !a.readAt ? 1 : 0;
      const bUnread = !b.readAt ? 1 : 0;
      if (aUnread !== bUnread) return bUnread - aUnread; // unread first
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  };

  return (
    <div
      ref={(node) => {
        ref.current = node;
        if (typeof forwardedRef === "function") {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      }}
      role="menu"
      aria-label="Notifications"
      className="w-[360px] bg-[#0b1020] text-[#e7ecf7] shadow-[0_12px_30px_rgba(0,0,0,0.45)] rounded-xl border border-[rgba(255,255,255,0.08)] z-[9999]"
      style={{ position: "fixed", top: position.top, left: position.left }}
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-[rgba(255,255,255,0.08)]">
        <strong className="text-[14px] tracking-wide">Notifications</strong>
        <div className="flex items-center gap-2">
          <button
            className="text-xs text-[#9aa3b2] hover:text-[#e7ecf7] transition-colors disabled:opacity-50"
            onClick={() => { markAllRead.mutate(); }}
            disabled={!data?.items?.length || markAllRead.isPending}
            aria-label="Mark all notifications as read"
          >
            {markAllRead.isPending ? "Marking..." : "Mark all as read"}
          </button>
          <button
            className="text-xs text-[#9aa3b2] hover:text-[#e7ecf7] transition-colors disabled:opacity-50"
            onClick={handleClearSelected}
            disabled={selectedIds.size === 0 || clearSelected.isPending}
            aria-label="Clear selected notifications"
          >
            {clearSelected.isPending ? "Clearing..." : "Clear selected"}
          </button>
          <button
            className="text-xs text-[#9aa3b2] hover:text-[#e7ecf7] transition-colors disabled:opacity-50"
            onClick={handleClearAll}
            disabled={!data?.items?.length || clearAll.isPending}
            aria-label="Clear all notifications"
          >
            {clearAll.isPending ? "Clearing..." : "Clear all"}
          </button>
        </div>
      </div>
      <div className="max-h-[420px] overflow-auto">
        {(!data?.items || data.items.length === 0) && (
          <div className="p-4 text-sm text-[#9aa3b2]">No notifications yet</div>
        )}
        {unreadFirst(data?.items).map((it: any, idx: number) => (
          <div
            key={String(it.id ?? it._id)}
            tabIndex={0}
            onClick={() => handleClick(it)}
            onFocus={() => setFocusedIndex(idx)}
            className={`px-4 py-3 cursor-pointer hover:bg-[rgba(255,255,255,0.04)] ${!it.readAt ? 'font-semibold' : 'font-normal'} flex gap-3 items-start`}
            aria-label={`Notification: ${it.title}`}
          >
            <div className="mt-0.5 flex items-center gap-2">
              <input
                type="checkbox"
                checked={selectedIds.has(String(it.id ?? it._id))}
                onChange={(e) => {
                  e.stopPropagation();
                  toggleSelected(String(it.id ?? it._id));
                }}
                onClick={(e) => e.stopPropagation()}
                className="h-3 w-3 rounded border border-[rgba(255,255,255,0.25)] bg-transparent accent-[#4f8bff]"
                aria-label={`Select notification ${it.title}`}
              />
            </div>
            <div className="w-2 mt-1">
              {!it.readAt && <div className="w-2 h-2 rounded-full bg-[#4f8bff] shadow-[0_0_8px_rgba(79,139,255,0.65)]" />}
            </div>
            <div className="flex-1">
              <div className="text-sm text-[#e7ecf7]">{it.title}</div>
              <div className="text-xs text-[#9aa3b2]">{it.message}</div>
            </div>
            <div className="text-xs text-[#7c8494] ml-2">{formatDistanceToNowStrict(parseISO(it.createdAt), { addSuffix: true })}</div>
          </div>
        ))}
      </div>
    </div>
  );
});

export default NotificationsDropdown;
