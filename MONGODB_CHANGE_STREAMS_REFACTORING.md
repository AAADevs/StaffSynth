# MongoDB Change Streams Refactoring Plan
## Replace Polling with Real-time Change Streams

---

## Executive Summary

This document outlines the refactoring plan to replace all polling mechanisms with MongoDB Change Streams for real-time event-driven architecture. Change Streams provide native MongoDB support for reactive data changes, eliminating the need for manual polling and reducing server load.

### Current Polling Mechanisms Identified

**Frontend Polling (TanStack Query `refetchInterval`):**
- Dashboard stats: 30 seconds
- Dashboard attendance: 10 seconds
- Dashboard devices: 20 seconds
- Attendance page: 15 seconds
- Reports: 30 seconds
- Unified Biometric Manager: 20 seconds

**Backend Polling (`setInterval`):**
- Device sync scheduler: 30 seconds (realtime), 60 seconds (scheduled)
- Background jobs: 1 hour (inactivity), 6 hours (auto-close)
- Device status checks: On-demand (background promises)

**Current Real-time Solution:**
- Server-Sent Events (SSE) for attendance
- Manual EventEmitter (`attendanceEventsService`)
- Requires explicit `emitCreated/emitUpdated/emitDeleted` calls

---

## Collections to Monitor with Change Streams

### Priority 1: Critical Real-time Updates

1. **`attendancerecords`** (or `attendance_sessions` after refactor)
   - **Why**: Core data that UI polls every 10-15 seconds
   - **Change Types**: `insert`, `update`, `delete`, `replace`
   - **Events**: `attendance.created`, `attendance.updated`, `attendance.deleted`

2. **`biometricdevices`**
   - **Why**: Device status changes (online/offline, connection status)
   - **Change Types**: `update` (isOnline, connectionStatus, lastSeenAt)
   - **Events**: `device.status.changed`, `device.sync.completed`

3. **`devicesynclogs`**
   - **Why**: Track sync state for UI diagnostics
   - **Change Types**: `insert`, `update` (status changes)
   - **Events**: `device.sync.started`, `device.sync.completed`, `device.sync.failed`

### Priority 2: Optional but Beneficial

4. **`employees`** (Optional)
   - **Why**: Employee status changes, new employees
   - **Change Types**: `insert`, `update` (status changes)
   - **Events**: `employee.created`, `employee.status.changed`

5. **`leaves`** (Optional)
   - **Why**: Leave approvals affect attendance display
   - **Change Types**: `insert`, `update` (status: pending → approved)
   - **Events**: `leave.created`, `leave.approved`

---

## Architecture Overview

### Backend: Change Stream Listener Service

```
┌─────────────────────────────────────────────────────────────┐
│           MongoDB Change Streams                            │
│  (attendancerecords, biometricdevices, devicesynclogs)      │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       │ Change Events
                       ▼
┌─────────────────────────────────────────────────────────────┐
│     change-stream-listener-service.ts                       │
│                                                              │
│  - Watches all collections                                  │
│  - Filters by companyId (multi-tenancy)                     │
│  - Transforms change events                                 │
│  - Emits to EventEmitter                                    │
│  - Handles resume tokens (fault tolerance)                  │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       │ EventEmitter
                       ▼
┌─────────────────────────────────────────────────────────────┐
│        unified-events-service.ts                            │
│                                                              │
│  - Single source of truth for all events                    │
│  - Combines Change Streams + manual events                  │
│  - Company-scoped event distribution                        │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       │ SSE/WebSocket
                       ▼
┌─────────────────────────────────────────────────────────────┐
│              Frontend (TanStack Query)                      │
│                                                              │
│  - Receives events via SSE                                  │
│  - Invalidates queries on change                            │
│  - Optimistic updates where possible                        │
└─────────────────────────────────────────────────────────────┘
```

---

## Backend Implementation

### 1. Change Stream Listener Service

**File**: `server/services/change-stream-listener-service.ts`

```typescript
import mongoose from "mongoose";
import { EventEmitter } from "events";
import { storage } from "../storage";

interface ChangeStreamConfig {
  collection: string;
  pipeline?: any[];
  options?: {
    fullDocument?: "default" | "updateLookup" | "whenAvailable";
    resumeAfter?: any; // Resume token
  };
}

interface ChangeEvent {
  type: string; // "insert", "update", "delete", "replace"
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

  /**
   * Start listening to a collection's change stream
   */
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

      // Load resume token if available (fault tolerance)
      const resumeToken = this.resumeTokens.get(collection);
      if (resumeToken) {
        options.resumeAfter = resumeToken;
        console.log(`[ChangeStream] Resuming ${collection} from token`);
      }

      // Create change stream with pipeline
      const changeStream = db.collection(collection).watch(pipeline, {
        fullDocument: "updateLookup", // Get full document on updates
        ...options,
      });

      changeStream.on("change", (change: any) => {
        this.handleChange(collection, change);
      });

      changeStream.on("error", (error: Error) => {
        console.error(`[ChangeStream] Error on ${collection}:`, error);
        this.emit("error", { collection, error });
        
        // Attempt to restart stream after delay
        if (!this.isShuttingDown) {
          setTimeout(() => {
            this.restartStream(collection, config);
          }, 5000);
        }
      });

      changeStream.on("close", () => {
        console.log(`[ChangeStream] Stream closed for ${collection}`);
        this.streams.delete(collection);
        
        // Restart if not shutting down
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

  /**
   * Handle change event from MongoDB
   */
  private handleChange(collection: string, change: any): void {
    try {
      // Save resume token for fault tolerance
      if (change._id) {
        this.resumeTokens.set(collection, change._id);
      }

      // Extract companyId from document (for multi-tenancy filtering)
      const companyId = this.extractCompanyId(change);

      // Transform change event
      const event: ChangeEvent = {
        type: change.operationType, // "insert", "update", "delete", "replace"
        operationType: change.operationType,
        documentKey: change.documentKey,
        fullDocument: change.fullDocument,
        updateDescription: change.updateDescription,
        companyId,
        collection,
      };

      // Emit collection-specific event
      this.emit(`${collection}.${change.operationType}`, event);

      // Emit generic change event
      this.emit("change", event);
    } catch (error: any) {
      console.error(`[ChangeStream] Error handling change for ${collection}:`, error);
    }
  }

  /**
   * Extract companyId from change document
   */
  private extractCompanyId(change: any): string | undefined {
    // Try fullDocument first (insert/replace)
    if (change.fullDocument?.companyId) {
      return change.fullDocument.companyId;
    }

    // Try updateDescription for updates
    if (change.updateDescription?.updatedFields?.companyId) {
      return change.updateDescription.updatedFields.companyId;
    }

    // For deletes, we need to fetch the document (optional, expensive)
    // For now, return undefined - SSE endpoint will filter by companyId in-memory
    return undefined;
  }

  /**
   * Restart a closed stream
   */
  private async restartStream(collection: string, config: ChangeStreamConfig): Promise<void> {
    console.log(`[ChangeStream] Restarting stream for ${collection}`);
    this.streams.delete(collection);
    await this.startListening(config);
  }

  /**
   * Stop listening to a collection
   */
  stopListening(collection: string): void {
    const stream = this.streams.get(collection);
    if (stream) {
      stream.close();
      this.streams.delete(collection);
      console.log(`[ChangeStream] Stopped listening to ${collection}`);
    }
  }

  /**
   * Graceful shutdown - stop all streams
   */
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

### 2. Unified Events Service

**File**: `server/services/unified-events-service.ts`

```typescript
import { EventEmitter } from "events";
import { changeStreamListenerService } from "./change-stream-listener-service";

/**
 * Unified event service that combines:
 * - MongoDB Change Streams (automatic)
 * - Manual events (explicit emits)
 * 
 * Provides a single interface for all real-time events
 */
class UnifiedEventsService extends EventEmitter {
  private isInitialized = false;

  /**
   * Initialize change stream listeners
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      // Forward change stream events to this emitter
      changeStreamListenerService.on("change", (event) => {
        this.emit("change", event);
      });

      // Map collection-specific events to domain events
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

      changeStreamListenerService.on("biometricdevices.update", (event) => {
        // Check if status-related fields changed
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
        pipeline: [], // Can add filters here if needed
      });

      await changeStreamListenerService.startListening({
        collection: "biometricdevices",
        pipeline: [], // Can filter by isActive: true if needed
      });

      await changeStreamListenerService.startListening({
        collection: "devicesynclogs",
        pipeline: [], // Can filter by recent syncs if needed
      });

      this.isInitialized = true;
      console.log("[UnifiedEvents] Change streams initialized");
    } catch (error: any) {
      console.error("[UnifiedEvents] Failed to initialize change streams:", error);
      // Fall back to manual events only
      this.isInitialized = false;
    }
  }

  /**
   * Manual event emission (backward compatibility)
   * Use when Change Streams can't capture the event (e.g., computed fields)
   */
  emitManual(eventType: string, data: any): void {
    this.emit(eventType, {
      ...data,
      source: "manual",
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Check if change streams are available
   */
  isChangeStreamsAvailable(): boolean {
    return this.isInitialized;
  }

  /**
   * Graceful shutdown
   */
  shutdown(): void {
    changeStreamListenerService.shutdown();
    this.removeAllListeners();
  }
}

export const unifiedEventsService = new UnifiedEventsService();
```

### 3. Initialize Change Streams on Server Startup

**File**: `server/index.ts` (modify)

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

### 4. Update SSE Endpoint to Use Unified Events

**File**: `server/routes.ts` (modify `/api/attendance/events`)

```typescript
// Attendance events endpoint (Server-Sent Events for real-time updates)
app.get("/api/attendance/events", isAuthenticated, async (req: any, res) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    // Set headers for SSE
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");

    // Send initial connection message
    res.write(`data: ${JSON.stringify({ 
      type: "connected", 
      companyId,
      changeStreamsAvailable: unifiedEventsService.isChangeStreamsAvailable()
    })}\n\n`);

    // Event handler that filters by companyId
    const eventHandler = (eventData: any) => {
      // Only send events for the user's company
      if (eventData.companyId === companyId) {
        res.write(`data: ${JSON.stringify(eventData)}\n\n`);
      }
    };

    // Listen to all relevant events
    unifiedEventsService.on("attendance.created", eventHandler);
    unifiedEventsService.on("attendance.updated", eventHandler);
    unifiedEventsService.on("attendance.deleted", eventHandler);
    unifiedEventsService.on("device.status.changed", eventHandler);
    unifiedEventsService.on("device.sync.completed", eventHandler);

    // Clean up on client disconnect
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

### 5. Remove Manual Event Emissions (Optional)

**File**: `server/services/biometric-device-service.ts`, `server/routes.ts`, etc.

Since Change Streams will automatically emit events, we can remove manual `attendanceEventsService.emit*` calls. However, **keep them for backward compatibility** during transition:

```typescript
// Option 1: Keep manual emissions (backward compatible)
const { attendanceEventsService } = await import('./attendance-events-service');
attendanceEventsService.emitUpdated(recordId, companyId); // Still works

// Option 2: Remove after verifying Change Streams work
// (Change Streams will automatically emit the event)
```

---

## Frontend Implementation

### 1. Enhanced Event Source Service

**File**: `client/src/lib/change-streams-events.ts` (new)

```typescript
import { QueryClient } from "@tanstack/react-query";
import { invalidateAttendanceQueries } from "./attendance-sync";

let eventSource: EventSource | null = null;
let reconnectTimeout: NodeJS.Timeout | null = null;
let isConnecting = false;
let reconnectAttempts = 0;

const RECONNECT_DELAY = 3000; // 3 seconds
const MAX_RECONNECT_DELAY = 30000; // 30 seconds
const MAX_RECONNECT_ATTEMPTS = 10;

/**
 * Start listening for real-time updates via Server-Sent Events
 * Supports both Change Streams (automatic) and manual events
 */
export function startChangeStreamEventSource(queryClient: QueryClient): void {
  // Don't start if already connecting or connected
  if (isConnecting || eventSource) {
    return;
  }

  isConnecting = true;
  reconnectAttempts = 0;

  const connect = () => {
    try {
      // Close existing connection if any
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }

      // Create EventSource connection
      eventSource = new EventSource("/api/attendance/events");

      eventSource.onopen = () => {
        console.log("[ChangeStreams] Connected to event stream");
        isConnecting = false;
        reconnectAttempts = 0;
      };

      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          
          // Handle connection confirmation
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
        
        // Close and schedule reconnect
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }

        // Exponential backoff for reconnection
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

/**
 * Stop listening to events
 */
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

### 2. Remove `refetchInterval` from TanStack Query

**File**: `client/src/pages/dashboard.tsx` (modify)

```typescript
// BEFORE (polling):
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
  // ✅ Still refetch on window focus for safety
  refetchOnWindowFocus: true,
});
```

**File**: `client/src/pages/attendance.tsx` (modify)

```typescript
// BEFORE:
refetchInterval: 15000, // ❌ Remove

// AFTER:
// ✅ No refetchInterval - updates come via Change Streams SSE
refetchOnWindowFocus: true, // Keep for safety
```

**File**: `client/src/App.tsx` (modify initialization)

```typescript
import { startChangeStreamEventSource } from "./lib/change-streams-events";

// Initialize event source on app mount
useEffect(() => {
  startChangeStreamEventSource(queryClient);
  
  // Cleanup on unmount
  return () => {
    stopChangeStreamEventSource();
  };
}, [queryClient]);
```

---

## Fallback Behavior

### When Change Streams Are Unavailable

MongoDB Change Streams require:
- MongoDB 3.6+ (or MongoDB Atlas)
- Replica set or sharded cluster (not standalone)
- Proper read concern settings

**Fallback Strategy:**

1. **Detect Availability at Startup**
   ```typescript
   async function checkChangeStreamsAvailable(): Promise<boolean> {
     try {
       const db = mongoose.connection.db;
       if (!db) return false;
       
       // Attempt to create a test change stream
       const testStream = db.collection("attendancerecords").watch([], {
         maxAwaitTimeMS: 1000,
       });
       
       await new Promise((resolve, reject) => {
         const timeout = setTimeout(() => {
           testStream.close();
           resolve(false);
         }, 2000);
         
         testStream.once("error", () => {
           clearTimeout(timeout);
           testStream.close();
           reject(false);
         });
         
         testStream.once("close", () => {
           clearTimeout(timeout);
           resolve(true);
         });
       });
       
       return true;
     } catch (error) {
       console.warn("[ChangeStreams] Not available:", error);
       return false;
     }
   }
   ```

2. **Fallback to Polling**
   ```typescript
   // In unified-events-service.ts
   if (!changeStreamsAvailable) {
     console.log("[UnifiedEvents] Change Streams not available, using polling fallback");
     // Start polling intervals (keep existing setInterval logic)
     startPollingFallback();
   }
   ```

3. **Frontend Detection**
   ```typescript
   // In SSE connection confirmation
   if (!data.changeStreamsAvailable) {
     console.warn("[ChangeStreams] Server using polling fallback");
     // Re-enable refetchInterval for critical queries
     queryClient.setQueryData(["config", "polling"], true);
   }
   ```

---

## Memory Leak Prevention

### 1. Cleanup Listeners

**Backend:**
```typescript
// In SSE endpoint cleanup
req.on("close", () => {
  unifiedEventsService.off("attendance.created", eventHandler);
  unifiedEventsService.off("attendance.updated", eventHandler);
  unifiedEventsService.off("attendance.deleted", eventHandler);
  unifiedEventsService.off("device.status.changed", eventHandler);
  unifiedEventsService.off("device.sync.completed", eventHandler);
  res.end();
});
```

**Frontend:**
```typescript
// In component unmount
useEffect(() => {
  return () => {
    stopChangeStreamEventSource();
  };
}, []);
```

### 2. Limit Event Handlers

```typescript
// Track active SSE connections
const activeConnections = new Set<string>();

// In SSE endpoint
const connectionId = `${req.user.id}-${Date.now()}`;
activeConnections.add(connectionId);

req.on("close", () => {
  activeConnections.delete(connectionId);
  // Clean up handlers
});
```

### 3. Resume Token Management

```typescript
// Persist resume tokens to disk (optional, for crash recovery)
// Store in Redis or file system
const RESUME_TOKEN_PATH = "./.change-stream-resume-tokens.json";

async function saveResumeTokens(): Promise<void> {
  const tokens = Object.fromEntries(changeStreamListenerService.resumeTokens);
  await fs.writeFile(RESUME_TOKEN_PATH, JSON.stringify(tokens, null, 2));
}

async function loadResumeTokens(): Promise<void> {
  try {
    const data = await fs.readFile(RESUME_TOKEN_PATH, "utf-8");
    const tokens = JSON.parse(data);
    // Restore tokens
  } catch (error) {
    // File doesn't exist, start fresh
  }
}
```

---

## Files to Modify

### Backend Files

1. **`server/services/change-stream-listener-service.ts`** (NEW)
   - Core Change Stream listener
   - Handles resume tokens
   - Error recovery

2. **`server/services/unified-events-service.ts`** (NEW)
   - Combines Change Streams + manual events
   - Domain event mapping

3. **`server/index.ts`** (MODIFY)
   - Initialize change streams on startup
   - Graceful shutdown

4. **`server/routes.ts`** (MODIFY)
   - Update `/api/attendance/events` endpoint
   - Use `unifiedEventsService` instead of `attendanceEventsService`

5. **`server/services/attendance-events-service.ts`** (DEPRECATE or REMOVE)
   - Replace with `unifiedEventsService`
   - Keep for backward compatibility during transition

### Frontend Files

1. **`client/src/lib/change-streams-events.ts`** (NEW)
   - Enhanced EventSource client
   - Handles all event types
   - Reconnection logic

2. **`client/src/App.tsx`** (MODIFY)
   - Initialize `startChangeStreamEventSource`
   - Cleanup on unmount

3. **`client/src/pages/dashboard.tsx`** (MODIFY)
   - Remove `refetchInterval` from queries
   - Keep `refetchOnWindowFocus: true`

4. **`client/src/pages/attendance.tsx`** (MODIFY)
   - Remove `refetchInterval: 15000`
   - Keep `refetchOnWindowFocus: true`

5. **`client/src/pages/reports.tsx`** (MODIFY)
   - Remove `refetchInterval: 30000`
   - Keep `refetchOnWindowFocus: true`

6. **`client/src/components/unified-biometric-manager.tsx`** (MODIFY)
   - Remove `refetchInterval: 20000`
   - Keep `refetchOnWindowFocus: true`

7. **`client/src/lib/attendance-events.ts`** (DEPRECATE)
   - Replace with `change-streams-events.ts`
   - Keep for backward compatibility

---

## Implementation Steps

### Phase 1: Backend Change Stream Infrastructure (Week 1)

1. ✅ Create `change-stream-listener-service.ts`
2. ✅ Create `unified-events-service.ts`
3. ✅ Initialize on server startup
4. ✅ Test with MongoDB Atlas (replica set)

### Phase 2: Update SSE Endpoint (Week 1)

5. ✅ Update `/api/attendance/events` to use `unifiedEventsService`
6. ✅ Test SSE connection
7. ✅ Verify events are emitted correctly

### Phase 3: Frontend Integration (Week 2)

8. ✅ Create `change-streams-events.ts`
9. ✅ Update `App.tsx` to initialize event source
10. ✅ Remove `refetchInterval` from critical queries
11. ✅ Test real-time updates

### Phase 4: Remove Polling (Week 2)

12. ✅ Remove all `refetchInterval` from frontend
13. ✅ Remove backend `setInterval` for device status checks (optional)
14. ✅ Keep background jobs (inactivity, auto-close) - these are scheduled tasks, not polling

### Phase 5: Testing & Validation (Week 3)

15. ✅ Test with multiple clients
16. ✅ Test reconnection logic
17. ✅ Test memory leaks (long-running connections)
18. ✅ Test fallback behavior (standalone MongoDB)

### Phase 6: Cleanup (Week 3)

19. ✅ Remove deprecated `attendance-events-service.ts` (if not needed)
20. ✅ Remove deprecated `attendance-events.ts` (frontend)
21. ✅ Update documentation

---

## Testing Checklist

### Backend Tests

- [ ] Change Stream connects successfully
- [ ] Events are emitted on insert/update/delete
- [ ] Resume tokens are saved and restored
- [ ] Error recovery works (stream closes and reopens)
- [ ] Multi-tenancy filtering works (companyId)
- [ ] SSE endpoint filters events by companyId
- [ ] Memory doesn't leak (long-running connections)

### Frontend Tests

- [ ] EventSource connects successfully
- [ ] Events invalidate correct queries
- [ ] Reconnection works (server restart)
- [ ] No memory leaks (component unmount)
- [ ] Fallback to polling if Change Streams unavailable
- [ ] UI updates in real-time (no page refresh)

### Integration Tests

- [ ] Create attendance record → UI updates immediately
- [ ] Update attendance record → UI updates immediately
- [ ] Delete attendance record → UI updates immediately
- [ ] Device status changes → UI updates immediately
- [ ] Multiple clients see same events
- [ ] Server restart → clients reconnect automatically

---

## Performance Impact

### Expected Improvements

- **Reduced Server Load**: No polling = fewer database queries
- **Lower Latency**: Real-time updates (milliseconds vs seconds)
- **Better Scalability**: Change Streams scale with MongoDB
- **Reduced Network Traffic**: Only changes are sent (not full refetches)

### Monitoring Metrics

- Number of active Change Stream listeners
- Event emission rate
- SSE connection count
- Reconnection frequency
- Memory usage (event handlers)

---

## Security Considerations

### 1. Multi-tenancy Filtering

Change Streams can watch entire collections. Filter by `companyId` in the SSE endpoint:

```typescript
const eventHandler = (eventData: any) => {
  if (eventData.companyId === companyId) {
    res.write(`data: ${JSON.stringify(eventData)}\n\n`);
  }
};
```

### 2. Resume Token Security

Resume tokens are MongoDB-internal. Store them securely (encrypted if persisted).

### 3. Connection Limits

Limit concurrent SSE connections per user:

```typescript
const userConnections = new Map<string, number>();
const MAX_CONNECTIONS_PER_USER = 3;

if ((userConnections.get(userId) || 0) >= MAX_CONNECTIONS_PER_USER) {
  return res.status(429).json({ error: "Too many connections" });
}
```

---

## Conclusion

MongoDB Change Streams provide a robust, scalable solution for real-time updates, eliminating the need for polling and reducing server load. The implementation maintains backward compatibility and includes fallback mechanisms for environments where Change Streams are unavailable.

**Key Benefits:**
- ✅ Real-time updates (milliseconds)
- ✅ Reduced server load (no polling)
- ✅ Scalable (MongoDB handles scaling)
- ✅ Fault tolerant (resume tokens)
- ✅ Backward compatible (fallback to polling)

**Next Steps:**
1. Implement Phase 1 (Backend infrastructure)
2. Test with MongoDB Atlas
3. Gradually migrate frontend queries
4. Monitor performance and adjust

