/**
 * Attendance WebSocket Service
 * 
 * Provides real-time attendance updates to connected clients.
 * Events are emitted when punches are processed, attendance records updated, etc.
 * 
 * @module services/attendance-websocket
 */

import { Server as HTTPServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { logger } from '../lib/logger';
import passport from 'passport';
import { getSessionMiddleware } from '../auth';

// ============================================================================
// TYPES
// ============================================================================

export interface AttendanceEvent {
  type: 'PUNCH_PROCESSED' | 'ATTENDANCE_UPDATED' | 'SYNC_STATUS' | 'ALERT' | 'EMPLOYEE_SYNC_UPDATED';
  companyId: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

interface ClientConnection {
  ws: WebSocket;
  companyId: string;
  userId?: string;
  connectedAt: Date;
  lastPingAt: Date;
}

// ============================================================================
// WEBSOCKET SERVICE
// ============================================================================

class AttendanceWebSocketService {
  private wss: WebSocketServer | null = null;
  private clients: Map<string, ClientConnection> = new Map();
  private pingInterval: NodeJS.Timeout | null = null;
  
  // Sync status tracking per company
  private companySyncStatus: Map<string, {
    lastSyncAt: Date;
    pendingPunches: number;
    syncHealth: 'healthy' | 'delayed' | 'error';
    lastError?: string;
  }> = new Map();

  /**
   * Initialize WebSocket server on existing HTTP server
   */
  initialize(server: HTTPServer, path: string = '/ws/attendance'): void {
    if (this.wss) {
      console.warn('[WS] WebSocket server already initialized');
      return;
    }

    this.wss = new WebSocketServer({
      server,
      path,
      verifyClient: (info, callback) => {
        // Authenticate the WebSocket upgrade request using the same Passport session
        // as the Express HTTP routes. The session middleware parses the connect.sid
        // cookie and restores req.user. Only authenticated users with a companyId
        // are allowed; unauthenticated connections are rejected with 401.
        const req = info.req as any;
        const sessionMiddleware = getSessionMiddleware();

        sessionMiddleware(req, {} as any, () => {
          passport.initialize()(req, {} as any, () => {
            passport.session()(req, {} as any, () => {
              if (req.user?.companyId) {
                // Attach the verified user so handleConnection can read it
                req._wsUser = req.user;
                callback(true);
              } else {
                callback(false, 401, 'Unauthorized');
              }
            });
          });
        });
      },
    });

    this.wss.on('connection', (ws: WebSocket, request) => {
      this.handleConnection(ws, request);
    });

    // Start ping/pong heartbeat
    this.startHeartbeat();

    console.log(`[WS] Attendance WebSocket server initialized on path: ${path}`);
  }

  /**
   * Handle new WebSocket connection
   */
  private handleConnection(ws: WebSocket, request: any): void {
    const clientId = this.generateClientId();

    // Use the server-verified user attached by verifyClient, not client-provided params.
    // If the verified user is absent (should not happen after verifyClient), close the socket.
    const authenticatedUser = (request as any)._wsUser;
    if (!authenticatedUser?.companyId) {
      ws.close(1008, 'Unauthorized');
      return;
    }

    const companyId = authenticatedUser.companyId as string;
    const userId = authenticatedUser.id as string | undefined;

    const connection: ClientConnection = {
      ws,
      companyId,
      userId,
      connectedAt: new Date(),
      lastPingAt: new Date(),
    };

    this.clients.set(clientId, connection);

    console.log(`[WS] Client connected: ${clientId} (company: ${companyId})`);

    // Send initial sync status
    const syncStatus = this.companySyncStatus.get(companyId);
    if (syncStatus) {
      this.sendToClient(clientId, {
        type: 'SYNC_STATUS',
        companyId,
        timestamp: new Date().toISOString(),
        payload: syncStatus,
      });
    }

    ws.on('message', (data) => {
      this.handleMessage(clientId, data);
    });

    ws.on('close', () => {
      this.clients.delete(clientId);
      console.log(`[WS] Client disconnected: ${clientId}`);
    });

    ws.on('error', (error) => {
      console.error(`[WS] Client error: ${clientId}`, error);
      this.clients.delete(clientId);
    });

    ws.on('pong', () => {
      const client = this.clients.get(clientId);
      if (client) {
        client.lastPingAt = new Date();
      }
    });
  }

  /**
   * Handle incoming message from client
   */
  private handleMessage(clientId: string, data: any): void {
    try {
      const message = JSON.parse(data.toString());
      
      switch (message.type) {
        case 'PING':
          // Respond with pong
          this.sendToClient(clientId, {
            type: 'SYNC_STATUS',
            companyId: this.clients.get(clientId)?.companyId || 'unknown',
            timestamp: new Date().toISOString(),
            payload: { pong: true },
          });
          break;
          
        case 'GET_SYNC_STATUS':
          const companyId = message.companyId || this.clients.get(clientId)?.companyId;
          if (companyId) {
            const syncStatus = this.companySyncStatus.get(companyId) || {
              lastSyncAt: new Date(),
              pendingPunches: 0,
              syncHealth: 'healthy',
            };
            this.sendToClient(clientId, {
              type: 'SYNC_STATUS',
              companyId,
              timestamp: new Date().toISOString(),
              payload: syncStatus,
            });
          }
          break;
      }
    } catch (error) {
      console.error(`[WS] Error parsing message from ${clientId}:`, error);
    }
  }

  /**
   * Send event to a specific client
   */
  private sendToClient(clientId: string, event: AttendanceEvent): void {
    const client = this.clients.get(clientId);
    if (client && client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.send(JSON.stringify(event));
      } catch (error) {
        console.error(`[WS] Error sending to client ${clientId}:`, error);
      }
    }
  }

  /**
   * Broadcast event to all clients subscribed to a company
   */
  broadcastToCompany(companyId: string, event: Omit<AttendanceEvent, 'timestamp'>): void {
    const fullEvent: AttendanceEvent = {
      ...event,
      timestamp: new Date().toISOString(),
    };

    let sent = 0;
    this.clients.forEach((client, clientId) => {
      if (client.companyId === companyId && client.ws.readyState === WebSocket.OPEN) {
        try {
          client.ws.send(JSON.stringify(fullEvent));
          sent++;
        } catch (error) {
          console.error(`[WS] Error broadcasting to client ${clientId}:`, error);
        }
      }
    });

    if (sent > 0) {
      logger.attendance({
        stage: 'SYNC',
        action: 'WEBSOCKET_BROADCAST',
        success: true,
        companyId,
        data: { eventType: event.type, clientCount: sent },
      });
    }
  }

  /**
   * Emit punch processed event
   */
  emitPunchProcessed(
    companyId: string,
    employeeId: number,
    action: 'CLOCK_IN' | 'CLOCK_OUT' | 'IGNORED',
    data: Record<string, unknown>
  ): void {
    this.broadcastToCompany(companyId, {
      type: 'PUNCH_PROCESSED',
      companyId,
      payload: {
        employeeId,
        action,
        ...data,
      },
    });
  }

  /**
   * Emit attendance record updated event
   */
  emitAttendanceUpdated(
    companyId: string,
    employeeId: number,
    workDate: string,
    status: string,
    data?: Record<string, unknown>
  ): void {
    this.broadcastToCompany(companyId, {
      type: 'ATTENDANCE_UPDATED',
      companyId,
      payload: {
        employeeId,
        workDate,
        status,
        ...data,
      },
    });
  }

  /**
   * Update and broadcast sync status for a company
   */
  updateSyncStatus(
    companyId: string,
    status: {
      lastSyncAt?: Date;
      pendingPunches?: number;
      syncHealth?: 'healthy' | 'delayed' | 'error';
      lastError?: string;
    }
  ): void {
    const current = this.companySyncStatus.get(companyId) || {
      lastSyncAt: new Date(),
      pendingPunches: 0,
      syncHealth: 'healthy' as const,
    };

    const updated = {
      ...current,
      ...status,
    };

    this.companySyncStatus.set(companyId, updated);

    this.broadcastToCompany(companyId, {
      type: 'SYNC_STATUS',
      companyId,
      payload: updated,
    });
  }

  /**
   * Emit alert to company admins
   */
  emitAlert(
    companyId: string,
    alertType: string,
    message: string,
    severity: 'info' | 'warning' | 'error' = 'warning'
  ): void {
    this.broadcastToCompany(companyId, {
      type: 'ALERT',
      companyId,
      payload: {
        alertType,
        message,
        severity,
      },
    });
  }

  /**
   * Emit employee sync update event
   */
  emitEmployeeSyncUpdated(
    companyId: string,
    payload?: Record<string, unknown>
  ): void {
    this.broadcastToCompany(companyId, {
      type: 'EMPLOYEE_SYNC_UPDATED',
      companyId,
      payload: payload || {},
    });
  }

  /**
   * Get sync status for API response
   */
  getSyncStatus(companyId: string): {
    lastSyncAt: Date;
    pendingPunches: number;
    syncHealth: 'healthy' | 'delayed' | 'error';
    connectedClients: number;
  } {
    const status = this.companySyncStatus.get(companyId) || {
      lastSyncAt: new Date(),
      pendingPunches: 0,
      syncHealth: 'healthy' as const,
    };

    const connectedClients = Array.from(this.clients.values())
      .filter(c => c.companyId === companyId)
      .length;

    return {
      ...status,
      connectedClients,
    };
  }

  /**
   * Start heartbeat to detect dead connections
   */
  private startHeartbeat(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
    }

    this.pingInterval = setInterval(() => {
      const now = Date.now();
      const timeout = 60000; // 60 seconds

      this.clients.forEach((client, clientId) => {
        if (now - client.lastPingAt.getTime() > timeout) {
          // Client hasn't responded to ping
          console.log(`[WS] Terminating stale connection: ${clientId}`);
          client.ws.terminate();
          this.clients.delete(clientId);
        } else if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      });
    }, 30000); // Ping every 30 seconds
  }

  /**
   * Generate unique client ID
   */
  private generateClientId(): string {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Shutdown WebSocket server
   */
  shutdown(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
    }

    this.clients.forEach((client, clientId) => {
      client.ws.close(1001, 'Server shutting down');
      this.clients.delete(clientId);
    });

    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }

    console.log('[WS] Attendance WebSocket server shut down');
  }

  /**
   * Get connection stats
   */
  getStats(): {
    totalConnections: number;
    connectionsByCompany: Record<string, number>;
  } {
    const connectionsByCompany: Record<string, number> = {};
    
    this.clients.forEach((client) => {
      connectionsByCompany[client.companyId] = 
        (connectionsByCompany[client.companyId] || 0) + 1;
    });

    return {
      totalConnections: this.clients.size,
      connectionsByCompany,
    };
  }
}

// Singleton instance
export const attendanceWebSocketService = new AttendanceWebSocketService();
