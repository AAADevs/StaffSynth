# MongoDB Change Streams - Implementation Examples

This document provides concrete code examples for implementing Change Streams in the codebase.

---

## Example 1: Change Stream Listener Service (Complete Implementation)

**File**: `server/services/change-stream-listener-service.ts`

```typescript
import mongoose from "mongoose";
import { EventEmitter } from "events";

interface ChangeStreamConfig {
  collection: string;
  pipeline?: any[];
  options?: {
    fullDocument?: "default" | "updateLookup" | "whenAvailable";
    resumeAfter?: any;
  };
}

interface ChangeEvent {
  type: string;
  operationType: string;
  documentKey: { _id: any };
  fullDocument?: any;
  updateDescription?: {
    updatedFields: any;
    removedFields: string[];
  };
  companyId?: string;
  collection: string;
}

class ChangeStreamListenerService extends EventEmitter {
  private streams: Map<string, any> = new Map();
  private resumeTokens: Map<string, any> = new Map();
  private isShuttingDown = false;

  async startListening(config: ChangeStreamConfig): Promise<void> {
    const { collection, pipeline = [], options = {} } = config;

    if (this.streams.has(collection)) {
      console.log(`[ChangeStream] Already listening to ${collection}`);
      return;
    }

    try {
      const db = mongoose.connection.db;
      if (!db) {
        throw new Error("Database not connected");
      }

      const resumeToken = this.resumeTokens.get(collection);
      if (resumeToken) {
        options.resumeAfter = resumeToken;
        console.log(`[ChangeStream] Resuming ${collection} from token`);
      }

      const changeStream = db.collection(collection).watch(pipeline, {
        fullDocument: "updateLookup",
        ...options,
      });

      changeStream.on("change", (change: any) => {
        this.handleChange(collection, change);
      });

      changeStream.on("error", (error: Error) => {
        console.error(`[ChangeStream] Error on ${collection}:`, error);
        this.emit("error", { collection, error });
        
        if (!this.isShuttingDown) {
          setTimeout(() => {
            this.restartStream(collection, config);
          }, 5000);
        }
      });

      changeStream.on("close", () => {
        console.log(`[ChangeStream] Stream closed for ${collection}`);
        this.streams.delete(collection);
        
        if (!this.isShuttingDown) {
          setTimeout(() => {
            this.restartStream(collection, config);
          }, 5000);
        }
      });

      this.streams.set(collection, changeStream);
      console.log(`[ChangeStream] Started listening to ${collection}`);
    } catch (error: any) {
      console.error(`[ChangeStream] Failed to start listening to ${collection}:`, error);
      throw error;
    }
  }

  private handleChange(collection: string, change: any): void {
    try {
      if (change._id) {
        this.resumeTokens.set(collection, change._id);
      }

      const companyId = this.extractCompanyId(change);

      const event: ChangeEvent = {
        type: change.operationType,
        operationType: change.operationType,
        documentKey: change.documentKey,
        fullDocument: change.fullDocument,
        updateDescription: change.updateDescription,
        companyId,
        collection,
      };

      this.emit(`${collection}.${change.operationType}`, event);
      this.emit("change", event);
    } catch (error: any) {
      console.error(`[ChangeStream] Error handling change for ${collection}:`, error);
    }
  }

  private extractCompanyId(change: any): string | undefined {
    if (change.fullDocument?.companyId) {
      return change.fullDocument.companyId;
    }
    if (change.updateDescription?.updatedFields?.companyId) {
      return change.updateDescription.updatedFields.companyId;
    }
    return undefined;
  }

  private async restartStream(collection: string, config: ChangeStreamConfig): Promise<void> {
    console.log(`[ChangeStream] Restarting stream for ${collection}`);
    this.streams.delete(collection);
    await this.startListening(config);
  }

  stopListening(collection: string): void {
    const stream = this.streams.get(collection);
    if (stream) {
      stream.close();
      this.streams.delete(collection);
      console.log(`[ChangeStream] Stopped listening to ${collection}`);
    }
  }

  shutdown(): void {
    console.log("[ChangeStream] Shutting down all streams...");
    this.isShuttingDown = true;
    
    for (const [collection, stream] of this.streams.entries()) {
      stream.close();
    }
    
    this.streams.clear();
    console.log("[ChangeStream] All streams stopped");
  }
}

export const changeStreamListenerService = new ChangeStreamListenerService();
```

---

## Example 2: Unified Events Service (Complete Implementation)

**File**: `server/services/unified-events-service.ts`

```typescript
import { EventEmitter } from "events";
import { changeStreamListenerService } from "./change-stream-listener-service";

class UnifiedEventsService extends EventEmitter {
  private isInitialized = false;

  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      // Forward all change events
      changeStreamListenerService.on("change", (event) => {
        this.emit("change", event);
      });

      // Map attendancerecords changes to domain events
      changeStreamListenerService.on("attendancerecords.insert", (event) => {
        this.emit("attendance.created", {
          type: "attendance.created",
          recordId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      changeStreamListenerService.on("attendancerecords.update", (event) => {
        this.emit("attendance.updated", {
          type: "attendance.updated",
          recordId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      changeStreamListenerService.on("attendancerecords.delete", (event) => {
        this.emit("attendance.deleted", {
          type: "attendance.deleted",
          recordId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      // Map biometricdevices changes to domain events
      changeStreamListenerService.on("biometricdevices.update", (event) => {
        const updatedFields = event.updateDescription?.updatedFields || {};
        if (updatedFields.isOnline !== undefined || 
            updatedFields.connectionStatus || 
            updatedFields.lastSeenAt) {
          this.emit("device.status.changed", {
            type: "device.status.changed",
            deviceId: event.documentKey._id,
            companyId: event.companyId,
            collection: event.collection,
            timestamp: new Date().toISOString(),
          });
        }
      });

      // Map devicesynclogs changes to domain events
      changeStreamListenerService.on("devicesynclogs.insert", (event) => {
        this.emit("device.sync.completed", {
          type: "device.sync.completed",
          syncLogId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      // Start listening to collections
      await changeStreamListenerService.startListening({
        collection: "attendancerecords",
        pipeline: [],
      });

      await changeStreamListenerService.startListening({
        collection: "biometricdevices",
        pipeline: [],
      });

      await changeStreamListenerService.startListening({
        collection: "devicesynclogs",
        pipeline: [],
      });

      this.isInitialized = true;
      console.log("[UnifiedEvents] Change streams initialized");
    } catch (error: any) {
      console.error("[UnifiedEvents] Failed to initialize change streams:", error);
      this.isInitialized = false;
    }
  }

  emitManual(eventType: string, data: any): void {
    this.emit(eventType, {
      ...data,
      source: "manual",
      timestamp: new Date().toISOString(),
    });
  }

  isChangeStreamsAvailable(): boolean {
    return this.isInitialized;
  }

  shutdown(): void {
    changeStreamListenerService.shutdown();
    this.removeAllListeners();
  }
}

export const unifiedEventsService = new UnifiedEventsService();
```

---

## Example 3: Frontend Event Source Client

**File**: `client/src/lib/change-streams-events.ts`

```typescript
import { QueryClient } from "@tanstack/react-query";
import { invalidateAttendanceQueries } from "./attendance-sync";

let eventSource: EventSource | null = null;
let reconnectTimeout: NodeJS.Timeout | null = null;
let isConnecting = false;
let reconnectAttempts = 0;

const RECONNECT_DELAY = 3000;
const MAX_RECONNECT_DELAY = 30000;
const MAX_RECONNECT_ATTEMPTS = 10;

export function startChangeStreamEventSource(queryClient: QueryClient): void {
  if (isConnecting || eventSource) {
    return;
  }

  isConnecting = true;
  reconnectAttempts = 0;

  const connect = () => {
    try {
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }

      eventSource = new EventSource("/api/attendance/events");

      eventSource.onopen = () => {
        console.log("[ChangeStreams] Connected to event stream");
        isConnecting = false;
        reconnectAttempts = 0;
      };

      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          
          if (data.type === "connected") {
            console.log(`[ChangeStreams] Connected (Change Streams: ${data.changeStreamsAvailable ? "enabled" : "disabled"})`);
            return;
          }

          console.log("[ChangeStreams] Received event:", data.type);

          // Handle attendance events
          if (data.type === "attendance.created" || 
              data.type === "attendance.updated" || 
              data.type === "attendance.deleted") {
            invalidateAttendanceQueries(queryClient, { refetch: true }).catch((error) => {
              console.error("[ChangeStreams] Error invalidating queries:", error);
            });
          }

          // Handle device status changes
          if (data.type === "device.status.changed") {
            queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
          }

          // Handle sync completion
          if (data.type === "device.sync.completed") {
            queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
            queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices", data.deviceId, "sync-logs"] });
          }
        } catch (error) {
          console.error("[ChangeStreams] Error parsing event data:", error);
        }
      };

      eventSource.onerror = (error) => {
        console.error("[ChangeStreams] EventSource error:", error);
        isConnecting = false;
        
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }

        if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          reconnectAttempts++;
          const delay = Math.min(
            RECONNECT_DELAY * Math.pow(2, reconnectAttempts - 1),
            MAX_RECONNECT_DELAY
          );
          
          console.log(`[ChangeStreams] Reconnecting in ${delay}ms (attempt ${reconnectAttempts})`);
          
          reconnectTimeout = setTimeout(() => {
            connect();
          }, delay);
        } else {
          console.error("[ChangeStreams] Max reconnect attempts reached, giving up");
        }
      };
    } catch (error) {
      console.error("[ChangeStreams] Error creating EventSource:", error);
      isConnecting = false;
    }
  };

  connect();
}

export function stopChangeStreamEventSource(): void {
  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout);
    reconnectTimeout = null;
  }

  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  isConnecting = false;
  reconnectAttempts = 0;
  console.log("[ChangeStreams] Event source stopped");
}
```

---

## Example 4: Updated SSE Endpoint

**File**: `server/routes.ts` (modify existing endpoint)

```typescript
// BEFORE (manual EventEmitter):
app.get("/api/attendance/events", isAuthenticated, async (req: any, res) => {
  const { attendanceEventsService } = await import("./services/attendance-events-service");
  // ... manual event handlers
});

// AFTER (Change Streams + Unified Events):
app.get("/api/attendance/events", isAuthenticated, async (req: any, res) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");

    const { unifiedEventsService } = await import("./services/unified-events-service");

    res.write(`data: ${JSON.stringify({ 
      type: "connected", 
      companyId,
      changeStreamsAvailable: unifiedEventsService.isChangeStreamsAvailable()
    })}\n\n`);

    const eventHandler = (eventData: any) => {
      if (eventData.companyId === companyId) {
        res.write(`data: ${JSON.stringify(eventData)}\n\n`);
      }
    };

    unifiedEventsService.on("attendance.created", eventHandler);
    unifiedEventsService.on("attendance.updated", eventHandler);
    unifiedEventsService.on("attendance.deleted", eventHandler);
    unifiedEventsService.on("device.status.changed", eventHandler);
    unifiedEventsService.on("device.sync.completed", eventHandler);

    req.on("close", () => {
      unifiedEventsService.off("attendance.created", eventHandler);
      unifiedEventsService.off("attendance.updated", eventHandler);
      unifiedEventsService.off("attendance.deleted", eventHandler);
      unifiedEventsService.off("device.status.changed", eventHandler);
      unifiedEventsService.off("device.sync.completed", eventHandler);
      res.end();
    });
  } catch (error: any) {
    console.error("Error in attendance events endpoint:", error);
    if (!res.headersSent) {
      res.status(500).json({ error: error.message });
    } else {
      res.end();
    }
  }
});
```

---

## Example 5: Updated Frontend Query (Remove Polling)

**File**: `client/src/pages/dashboard.tsx`

```typescript
// BEFORE (with polling):
const { data: devices = [] } = useQuery<BiometricDevice[]>({
  queryKey: ["/api/biometric-devices"],
  queryFn: async () => {
    const res = await apiRequest("GET", "/api/biometric-devices");
    if (!res.ok) {
      if (res.status === 403) return [];
      throw new Error("Failed to fetch devices");
    }
    return await res.json();
  },
  refetchInterval: 20000, // ❌ Remove this
});

// AFTER (real-time via Change Streams):
const { data: devices = [] } = useQuery<BiometricDevice[]>({
  queryKey: ["/api/biometric-devices"],
  queryFn: async () => {
    const res = await apiRequest("GET", "/api/biometric-devices");
    if (!res.ok) {
      if (res.status === 403) return [];
      throw new Error("Failed to fetch devices");
    }
    return await res.json();
  },
  // ✅ No refetchInterval - updates come via Change Streams SSE
  refetchOnWindowFocus: true, // Keep for safety
});
```

---

## Example 6: Initialize on App Startup

**File**: `client/src/App.tsx`

```typescript
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { startChangeStreamEventSource, stopChangeStreamEventSource } from "./lib/change-streams-events";

function App() {
  const queryClient = useQueryClient();

  useEffect(() => {
    // Start Change Stream event source
    startChangeStreamEventSource(queryClient);

    // Cleanup on unmount
    return () => {
      stopChangeStreamEventSource();
    };
  }, [queryClient]);

  // ... rest of App component
}
```

---

## Example 7: Server Startup Initialization

**File**: `server/index.ts` (add after MongoDB connection)

```typescript
import { unifiedEventsService } from "./services/unified-events-service";

(async () => {
  try {
    // Connect to MongoDB first
    log("Connecting to MongoDB...");
    await connectDB();
    log("MongoDB connected successfully");

    // Initialize change streams (after MongoDB connection)
    try {
      await unifiedEventsService.initialize();
      log("✓ Change streams initialized");
    } catch (error: any) {
      log(`Warning: Change streams not available: ${error.message}`, "warn");
      log("  Falling back to manual event emission");
    }

    // ... rest of startup code ...
  } catch (error) {
    // ...
  }
})();

// Graceful shutdown
process.on("SIGTERM", () => {
  unifiedEventsService.shutdown();
  // ... other shutdown code ...
});
```

---

## Summary

These examples provide a complete implementation path for replacing polling with MongoDB Change Streams. The key changes are:

1. **Backend**: Listen to MongoDB Change Streams and emit domain events
2. **SSE Endpoint**: Use unified events service instead of manual EventEmitter
3. **Frontend**: Remove `refetchInterval`, rely on SSE for real-time updates
4. **Initialization**: Start Change Stream listeners on server startup, connect EventSource on app mount

This architecture provides real-time updates with lower server load and better scalability.

