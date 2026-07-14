import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { logger } from "./logger";
import { parseApiErrorResponse } from "./api-errors";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const errorMessage = await parseApiErrorResponse(res);
    throw new Error(errorMessage);
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  logger.log(`[apiRequest] ${method} ${url}`, data ? JSON.stringify(data, null, 2) : "no data");
  
  const res = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
    credentials: "include",
  });

  logger.log(`[apiRequest] Response status: ${res.status} ${res.statusText}`);
  
  // Log error response before throwing (only in development)
  if (!res.ok) {
    const errorText = await res.clone().text();
    logger.error(`[apiRequest] Error response body:`, errorText);
  }

  await throwIfResNotOk(res);
  return res;
}

export async function uploadPhotoFile(file: File): Promise<{ filePath: string; url: string }> {
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch("/api/photos/upload", {
    method: "POST",
    body: formData,
    credentials: "include",
  });

  if (!res.ok) {
    const errorMessage = await parseApiErrorResponse(res);
    throw new Error(errorMessage);
  }

  const result = await res.json();
  const filePath = result.filePath || result.url;
  if (!filePath || typeof filePath !== "string") {
    throw new Error("Upload succeeded but no file path was returned");
  }

  return { filePath, url: filePath };
}

export async function uploadDocumentFile(file: File): Promise<{ filePath: string; url: string }> {
  const formData = new FormData();
  formData.append("document", file);

  const res = await fetch("/api/documents/upload", {
    method: "POST",
    body: formData,
    credentials: "include",
  });

  if (!res.ok) {
    const errorMessage = await parseApiErrorResponse(res);
    throw new Error(errorMessage);
  }

  const result = await res.json();
  const filePath = result.filePath || result.url;
  if (!filePath || typeof filePath !== "string") {
    throw new Error("Upload succeeded but no file path was returned");
  }

  return { filePath, url: filePath };
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await fetch(queryKey.join("/") as string, {
      credentials: "include",
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
