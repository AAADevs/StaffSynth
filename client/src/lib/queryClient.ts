import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { logger } from "./logger";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    // Try to parse as JSON first, fallback to text
    let errorMessage = res.statusText;
    try {
      const contentType = res.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        const errorData = await res.json();
        errorMessage = errorData.error || errorData.message || JSON.stringify(errorData);
      } else {
        const text = await res.text();
        // If it's HTML, extract just the error message
        if (text.includes("<!DOCTYPE") || text.includes("<html")) {
          const match = text.match(/<pre>(.*?)<\/pre>/i) || text.match(/Cannot (.*?)$/i);
          errorMessage = match ? match[1] : `${res.status} ${res.statusText}`;
        } else {
          errorMessage = text || res.statusText;
        }
      }
    } catch {
      // If parsing fails, use status text
      errorMessage = res.statusText;
    }
    throw new Error(`${res.status}: ${errorMessage}`);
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
