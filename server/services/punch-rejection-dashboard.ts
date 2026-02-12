/**
 * Punch Rejection Dashboard Service
 * 
 * Provides APIs and alerts for monitoring rejected punches.
 * Tracks rejection rates and triggers alerts when thresholds are exceeded.
 * 
 * @module services/punch-rejection-dashboard
 */

import mongoose from 'mongoose';
import { subHours, format, subDays } from 'date-fns';
import { logger } from '../lib/logger';
import { attendanceWebSocketService } from './attendance-websocket';

// ============================================================================
// TYPES
// ============================================================================

interface RejectedPunch {
  id: string;
  deviceId: string;
  deviceUserId: string;
  punchTimeUTC: Date;
  receivedAt: Date;
  rejectedReason: string;
  employeeId?: number;
  employeeName?: string;
}

interface RejectionStats {
  totalPunches: number;
  rejectedCount: number;
  rejectionRate: number;
  byReason: Record<string, number>;
  recentRejections: RejectedPunch[];
}

interface AlertThresholds {
  rejectionRatePercent: number;  // Alert if > this percentage
  processorDownMinutes: number;  // Alert if no processing for this long
  syncDelayMinutes: number;      // Alert if sync delayed
}

const DEFAULT_THRESHOLDS: AlertThresholds = {
  rejectionRatePercent: 5,
  processorDownMinutes: 10,
  syncDelayMinutes: 10,
};

// ============================================================================
// REJECTION DASHBOARD
// ============================================================================

/**
 * Get rejected punches with details
 */
export async function getRejectedPunches(
  companyId: string,
  options: {
    hoursBack?: number;
    limit?: number;
    reason?: string;
  } = {}
): Promise<RejectedPunch[]> {
  const db = mongoose.connection.db;
  if (!db) return [];

  const { hoursBack = 24, limit = 100, reason } = options;
  const since = subHours(new Date(), hoursBack);

  const rawLogsCollection = db.collection('raw_attendance_logs');
  const employeeCollection = db.collection('employees');

  const query: Record<string, any> = {
    companyId,
    receivedAt: { $gte: since },
    isValid: false,
  };

  if (reason) {
    query.rejectedReason = reason;
  }

  const rejectedLogs = await rawLogsCollection
    .find(query)
    .sort({ receivedAt: -1 })
    .limit(limit)
    .toArray();

  // Enrich with employee names where available
  const employeeIds = rejectedLogs
    .filter((l) => l.employeeId)
    .map((l) => l.employeeId);

  const employees = employeeIds.length > 0
    ? await employeeCollection.find({ companyId, id: { $in: employeeIds } }).toArray()
    : [];

  const employeeMap = new Map(employees.map((e: any) => [
    e.id,
    `${e.firstName || ''} ${e.lastName || ''}`.trim() || `Employee ${e.id}`,
  ]));

  return rejectedLogs.map((log: any) => ({
    id: log._id.toString(),
    deviceId: log.deviceId,
    deviceUserId: log.deviceUserId,
    punchTimeUTC: log.punchTimeUTC,
    receivedAt: log.receivedAt,
    rejectedReason: log.rejectedReason || 'UNKNOWN',
    employeeId: log.employeeId,
    employeeName: log.employeeId ? employeeMap.get(log.employeeId) : undefined,
  }));
}

/**
 * Get rejection statistics
 */
export async function getRejectionStats(
  companyId: string,
  hoursBack: number = 24
): Promise<RejectionStats> {
  const db = mongoose.connection.db;
  if (!db) {
    return {
      totalPunches: 0,
      rejectedCount: 0,
      rejectionRate: 0,
      byReason: {},
      recentRejections: [],
    };
  }

  const since = subHours(new Date(), hoursBack);
  const rawLogsCollection = db.collection('raw_attendance_logs');

  // Get total punches in period
  const totalPunches = await rawLogsCollection.countDocuments({
    companyId,
    receivedAt: { $gte: since },
  });

  // Get rejected count
  const rejectedCount = await rawLogsCollection.countDocuments({
    companyId,
    receivedAt: { $gte: since },
    isValid: false,
  });

  // Get rejection reasons breakdown
  const reasonAggregation = await rawLogsCollection.aggregate([
    {
      $match: {
        companyId,
        receivedAt: { $gte: since },
        isValid: false,
      },
    },
    {
      $group: {
        _id: '$rejectedReason',
        count: { $sum: 1 },
      },
    },
  ]).toArray();

  const byReason: Record<string, number> = {};
  for (const r of reasonAggregation) {
    byReason[r._id || 'UNKNOWN'] = r.count;
  }

  // Get recent rejections
  const recentRejections = await getRejectedPunches(companyId, { hoursBack, limit: 20 });

  const rejectionRate = totalPunches > 0 ? (rejectedCount / totalPunches) * 100 : 0;

  return {
    totalPunches,
    rejectedCount,
    rejectionRate: Math.round(rejectionRate * 100) / 100,
    byReason,
    recentRejections,
  };
}

// ============================================================================
// ALERT SYSTEM
// ============================================================================

interface AlertState {
  lastAlertTime: Record<string, Date>;  // Per-company, per-type
  lastProcessingTime: Record<string, Date>;  // Per-company
  lastSyncTime: Record<string, Date>;  // Per-company
}

const alertState: AlertState = {
  lastAlertTime: {},
  lastProcessingTime: {},
  lastSyncTime: {},
};

// Minimum time between alerts (prevent spam)
const ALERT_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes

/**
 * Check rejection rate and trigger alerts if needed
 */
export async function checkAndTriggerAlerts(
  companyId: string,
  thresholds: Partial<AlertThresholds> = {}
): Promise<void> {
  const config = { ...DEFAULT_THRESHOLDS, ...thresholds };

  try {
    // Check rejection rate (last hour)
    const stats = await getRejectionStats(companyId, 1);
    
    if (stats.rejectionRate > config.rejectionRatePercent) {
      await triggerAlert(companyId, 'HIGH_REJECTION_RATE', {
        rejectionRate: stats.rejectionRate,
        threshold: config.rejectionRatePercent,
        rejectedCount: stats.rejectedCount,
        totalPunches: stats.totalPunches,
        topReason: Object.entries(stats.byReason)
          .sort(([, a], [, b]) => b - a)[0]?.[0] || 'UNKNOWN',
      });
    }

    // Check processor health
    const lastProcessing = alertState.lastProcessingTime[companyId];
    if (lastProcessing) {
      const minutesSinceProcessing = (Date.now() - lastProcessing.getTime()) / 60000;
      if (minutesSinceProcessing > config.processorDownMinutes) {
        await triggerAlert(companyId, 'PROCESSOR_DOWN', {
          minutesSinceProcessing: Math.round(minutesSinceProcessing),
          threshold: config.processorDownMinutes,
        });
      }
    }

    // Check sync health
    const lastSync = alertState.lastSyncTime[companyId];
    if (lastSync) {
      const minutesSinceSync = (Date.now() - lastSync.getTime()) / 60000;
      if (minutesSinceSync > config.syncDelayMinutes) {
        await triggerAlert(companyId, 'SYNC_DELAYED', {
          minutesSinceSync: Math.round(minutesSinceSync),
          threshold: config.syncDelayMinutes,
        });
      }
    }

  } catch (error: any) {
    logger.error(`[Alerts] Error checking alerts for ${companyId}:`, error);
  }
}

/**
 * Trigger an alert (send to WebSocket, log, etc.)
 */
async function triggerAlert(
  companyId: string,
  type: string,
  data: Record<string, any>
): Promise<void> {
  const alertKey = `${companyId}:${type}`;
  const now = new Date();
  
  // Check cooldown
  const lastAlert = alertState.lastAlertTime[alertKey];
  if (lastAlert && (now.getTime() - lastAlert.getTime()) < ALERT_COOLDOWN_MS) {
    return; // Skip - alert sent recently
  }

  // Update last alert time
  alertState.lastAlertTime[alertKey] = now;

  // Log the alert
  logger.warn(`[ALERT] ${type} for company ${companyId}:`, data);

  // Send via WebSocket to connected admins
  const severity = getSeverity(type);
  const message = formatAlertMessage(type, data);
  const wsAlertSeverity: 'info' | 'warning' | 'error' = 
    severity === 'CRITICAL' || severity === 'ERROR' ? 'error' : 
    severity === 'WARNING' ? 'warning' : 'info';
  attendanceWebSocketService.emitAlert(companyId, type, message, wsAlertSeverity);

  // Could also store alerts in database for history
  try {
    const db = mongoose.connection.db;
    if (db) {
      await db.collection('attendance_alerts').insertOne({
        companyId,
        type,
        data,
        severity: getSeverity(type),
        message: formatAlertMessage(type, data),
        createdAt: now,
        acknowledged: false,
      });
    }
  } catch (error: any) {
    logger.error('[Alerts] Failed to store alert:', error);
  }
}

function getSeverity(type: string): 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL' {
  switch (type) {
    case 'HIGH_REJECTION_RATE':
      return 'WARNING';
    case 'PROCESSOR_DOWN':
      return 'ERROR';
    case 'SYNC_DELAYED':
      return 'WARNING';
    default:
      return 'INFO';
  }
}

function formatAlertMessage(type: string, data: Record<string, any>): string {
  switch (type) {
    case 'HIGH_REJECTION_RATE':
      return `High rejection rate detected: ${data.rejectionRate}% (${data.rejectedCount}/${data.totalPunches} punches). Top reason: ${data.topReason}`;
    case 'PROCESSOR_DOWN':
      return `Punch processor may be down. No processing for ${data.minutesSinceProcessing} minutes.`;
    case 'SYNC_DELAYED':
      return `Device sync delayed. Last sync was ${data.minutesSinceSync} minutes ago.`;
    default:
      return `Alert: ${type}`;
  }
}

/**
 * Update tracking state (called from processing pipeline)
 */
export function recordProcessing(companyId: string): void {
  alertState.lastProcessingTime[companyId] = new Date();
}

export function recordSync(companyId: string): void {
  alertState.lastSyncTime[companyId] = new Date();
}

// ============================================================================
// PERIODIC ALERT CHECK
// ============================================================================

/**
 * Run alert checks for all companies
 */
export async function runAlertChecks(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) return;

  try {
    const companies = await db.collection('companies').find({ isActive: true }).toArray();
    
    for (const company of companies) {
      await checkAndTriggerAlerts(company._id.toString());
    }
  } catch (error: any) {
    logger.error('[Alerts] Error running alert checks:', error);
  }
}

// ============================================================================
// GET RECENT ALERTS
// ============================================================================

export async function getRecentAlerts(
  companyId: string,
  limit: number = 50
): Promise<any[]> {
  const db = mongoose.connection.db;
  if (!db) return [];

  const alerts = await db.collection('attendance_alerts')
    .find({ companyId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();

  return alerts;
}

export async function acknowledgeAlert(alertId: string): Promise<boolean> {
  const db = mongoose.connection.db;
  if (!db) return false;

  const result = await db.collection('attendance_alerts').updateOne(
    { _id: new mongoose.Types.ObjectId(alertId) },
    { $set: { acknowledged: true, acknowledgedAt: new Date() } }
  );

  return result.modifiedCount > 0;
}
