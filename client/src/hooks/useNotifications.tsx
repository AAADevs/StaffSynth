import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

export function useNotifications(page = 1, limit = 20) {
  return useQuery({
    queryKey: ["notifications", page, limit],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/notifications?limit=${limit}&page=${page}`);
      return await res.json();
    },
    placeholderData: keepPreviousData,
    staleTime: 1000 * 10,
    retry: false,
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      await apiRequest("POST", "/api/notifications/read", { ids });
    },
    onMutate: async (ids: string[]) => {
      await qc.cancelQueries({ queryKey: ["notifications"] });
      const previous = qc.getQueryData(["notifications"]);
      qc.setQueryData(["notifications"], (old: any) => {
        if (!old || !old.items) return old;
        return {
          ...old,
          items: old.items.map((it: any) =>
            ids.includes(String(it.id ?? it._id)) ? { ...it, readAt: new Date().toISOString() } : it
          ),
        };
      });
      qc.invalidateQueries({ queryKey: ["notifications", "unread-count"] });
      return { previous };
    },
    onError: (_err, _vars, context: any) => {
      if (context?.previous) qc.setQueryData(["notifications"], context.previous);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["notifications", "unread-count"] });
    },
  });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/notifications/read-all");
    },
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: ["notifications"] });
      const previous = qc.getQueryData(["notifications"]);
      qc.setQueryData(["notifications"], (old: any) => {
        if (!old || !old.items) return old;
        return { ...old, items: old.items.map((it: any) => ({ ...it, readAt: new Date().toISOString() })) };
      });
      qc.invalidateQueries({ queryKey: ["notifications", "unread-count"] });
      return { previous };
    },
    onError: (_err, _vars, context: any) => {
      if (context?.previous) qc.setQueryData(["notifications"], context.previous);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["notifications", "unread-count"] });
    },
  });
}

export function useClearNotifications(page = 1, limit = 20) {
  const qc = useQueryClient();
  const listKey = ["notifications", page, limit];
  const unreadKey = ["notifications", "unread-count"];
  return useMutation({
    mutationFn: async (ids: string[]) => {
      await apiRequest("DELETE", "/api/notifications", { ids });
    },
    onMutate: async (ids: string[]) => {
      await qc.cancelQueries({ queryKey: listKey });
      const previous = qc.getQueryData(listKey);
      const previousUnread = qc.getQueryData(unreadKey) as { count?: number } | undefined;
      let removedUnread = 0;
      qc.setQueryData(listKey, (old: any) => {
        if (!old || !Array.isArray(old.items)) return old;
        const removeSet = new Set(ids.map(String));
        const nextItems = old.items.filter((it: any) => {
          const shouldRemove = removeSet.has(String(it.id ?? it._id));
          if (shouldRemove && !it.readAt) removedUnread += 1;
          return !shouldRemove;
        });
        return {
          ...old,
          items: nextItems,
          total: typeof old.total === "number" ? Math.max(0, old.total - (old.items.length - nextItems.length)) : old.total,
        };
      });
      if (previousUnread && typeof previousUnread.count === "number") {
        qc.setQueryData(unreadKey, { count: Math.max(0, previousUnread.count - removedUnread) });
      }
      return { previous, previousUnread };
    },
    onError: (_err, _vars, context: any) => {
      if (context?.previous) qc.setQueryData(listKey, context.previous);
      if (context?.previousUnread) qc.setQueryData(unreadKey, context.previousUnread);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: unreadKey });
    },
  });
}

export function useClearAllNotifications(page = 1, limit = 20) {
  const qc = useQueryClient();
  const listKey = ["notifications", page, limit];
  const unreadKey = ["notifications", "unread-count"];
  return useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", "/api/notifications/all");
    },
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: listKey });
      const previous = qc.getQueryData(listKey);
      const previousUnread = qc.getQueryData(unreadKey) as { count?: number } | undefined;
      qc.setQueryData(listKey, (old: any) => {
        if (!old) return old;
        return { ...old, items: [], total: 0, totalPages: 0 };
      });
      if (previousUnread && typeof previousUnread.count === "number") {
        qc.setQueryData(unreadKey, { count: 0 });
      }
      return { previous, previousUnread };
    },
    onError: (_err, _vars, context: any) => {
      if (context?.previous) qc.setQueryData(listKey, context.previous);
      if (context?.previousUnread) qc.setQueryData(unreadKey, context.previousUnread);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: unreadKey });
    },
  });
}

export default useNotifications;
