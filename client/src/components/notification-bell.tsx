import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Bell } from 'lucide-react';
import NotificationsDropdown from './notifications-dropdown';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { useQuery } from '@tanstack/react-query';
import { createPortal } from 'react-dom';

type NotificationBellProps = {
  mountTarget?: HTMLElement | null;
  fallbackClassName?: string;
};

export default function NotificationBell({ mountTarget, fallbackClassName }: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const unread = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: async () => {
      try {
        const res = await apiRequest("GET", "/api/notifications/unread-count");
        return await res.json();
      } catch {
        return { count: 0 };
      }
    },
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });
  const wrapperRef = React.useRef<HTMLDivElement | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement | null>(null);
  const dropdownRef = React.useRef<HTMLDivElement | null>(null);
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number } | null>(null);
  const [autoAnchor, setAutoAnchor] = useState<HTMLElement | null>(null);

  // SSE connection for notifications
  useEffect(() => {
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/notifications/stream', { withCredentials: true } as any);
      es.addEventListener('message', (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data?.type === 'notification.created') {
            queryClient.invalidateQueries({ queryKey: ['/api/notifications/unread-count'] });
            queryClient.invalidateQueries({ queryKey: ['/api/notifications'] });
          }
        } catch (e) {}
      });
      es.addEventListener('error', () => {
        queryClient.invalidateQueries({ queryKey: ['/api/notifications/unread-count'] });
      });
    } catch (e) {
      // ignore
    }
    return () => { if (es) es.close(); };
  }, []);

  const updateDropdownPosition = () => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const dropdownWidth = 360;
    const offset = 8;
    let left = rect.right - dropdownWidth;
    if (left < 8) left = 8;
    const top = rect.bottom + offset;
    setDropdownPos({ top, left });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updateDropdownPosition();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handle = () => updateDropdownPosition();
    window.addEventListener('resize', handle);
    window.addEventListener('scroll', handle, true);
    return () => {
      window.removeEventListener('resize', handle);
      window.removeEventListener('scroll', handle, true);
    };
  }, [open]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (!open) return;
      const target = e.target as Node;
      if (buttonRef.current && buttonRef.current.contains(target)) return;
      if (dropdownRef.current && dropdownRef.current.contains(target)) return;
      if (wrapperRef.current && !wrapperRef.current.contains(target)) {
        setOpen(false);
      } else if (!wrapperRef.current) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [open]);

  const wrapperClassName = useMemo(() => {
    if (mountTarget) return "relative";
    return fallbackClassName ?? "relative";
  }, [fallbackClassName, mountTarget]);

  useEffect(() => {
    if (mountTarget) return;
    const anchor = document.getElementById("notification-bell-anchor");
    setAutoAnchor(anchor);
  }, [mountTarget]);

  const count = (unread?.data && typeof unread.data.count === 'number') ? unread.data.count : 0;

  const bellContent = (
    <div ref={wrapperRef} className={wrapperClassName}>
      <button
        ref={buttonRef}
        aria-label="Notifications"
        onClick={() => setOpen(s => !s)}
        className="w-9 h-9 rounded-[10px] bg-transparent flex items-center justify-center hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] relative"
      >
        <div 
          className="absolute inset-0 rounded-[10px]"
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
        <Bell className="w-4 h-4 text-[#c3c8d9] relative z-10" />
      </button>
      {/* badge */}
      {count > 0 && (
        <div className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] leading-4 w-5 h-5 rounded-full flex items-center justify-center">{count > 9 ? '9+' : count}</div>
      )}
      {open && dropdownPos && createPortal(
        <NotificationsDropdown
          ref={dropdownRef}
          open={open}
          onClose={() => setOpen(false)}
          position={dropdownPos}
        />,
        document.body
      )}
    </div>
  );

  const resolvedTarget = mountTarget ?? autoAnchor;
  return resolvedTarget ? createPortal(bellContent, resolvedTarget) : bellContent;
}
