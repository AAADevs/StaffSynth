/**
 * PHASE 4: ATTENDANCE SESSION ENGINE - Fixed & Robust
 * 
 * Purpose: Fix session pairing, prevent multi-open sessions, handle night shifts
 * 
 * Rules:
 * 1. First punch = IN (creates session)
 * 2. Second punch = OUT (closes session, creates attendance_days)
 * 3. Pair sequential punches correctly
 * 4. Auto-close open sessions at 23:59 UTC
 * 5. Prevent multi-open sessions per employee
 * 6. Support night shifts (punch across midnight)
 * 7. Update existing open sessions safely
 * 
 * Session Lifecycle:
 * - NEW: Biometric IN punch → create session (status=OPEN)
 * - ACTIVE: Session exists with clockInUTC, no clockOutUTC
 * - CLOSING: OUT punch received → set clockOutUTC, move to attendance_days
 * - CLOSED: Session processed and moved to attendance_days
 * 
 * @author Backend Architect
 * @version 1.0.0
 */

import mongoose from "mongoose";
import { fromZonedTime, toZonedTime } from "date-fns-tz";

// ============================================================================
// TYPES
// ============================================================================

export interface SessionPunchEvent {
  biometricId: string;
  punchTimeUTC: Date;
  punchType: "IN" | "OUT";
  employeeId: number;
  companyId: string;
  deviceId: string;
  workDate: string; // YYYY-MM-DD in company timezone
}

export interface SessionState {
  employeeId: number;
  companyId: string;
  hasOpenSession: boolean;
  openSessionId?: string;
  clockInUTC?: Date;
  clockInWorkDate?: string;
}

export interface SessionProcessResult {
  action: "created" | "closed" | "updated" | "rejected";
  sessionId?: string;
  reason?: string;
  clockInUTC?: Date;
  clockOutUTC?: Date;
  workMinutes?: number;
  status?: string;
}

// ============================================================================
// MODELS & CONFIG
// ============================================================================

const AttendanceSessionModel = mongoose.model("AttendanceSession");
const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");

const CONFIG = {
  MAX_PUNCH_INTERVAL_MINUTES: 23 * 60 + 59, // Realistic max shift duration
  MIN_PUNCH_INTERVAL_MINUTES: 1, // At least 1 minute between IN and OUT
  DAY_END_HOUR: 23, // Sessions open after 23:00 get auto-closed
  COMPANY_TIMEZONE: "Asia/Karachi",
  FULL_SHIFT_MINUTES: 8 * 60, // 480 minutes = 8 hours
  HALF_SHIFT_MINUTES: 4.5 * 60, // 270 minutes = 4.5 hours
};

// ============================================================================
// SESSION STATE INSPECTION
// ============================================================================

/**
 * Get current session state for an employee on a specific work date
 */
async function getSessionState(
  employeeId: number,
  companyId: string,
  workDate: string
): Promise<SessionState> {
  const openSession = await AttendanceSessionModel.findOne({
    employeeId,
    companyId,
    status: "OPEN",
    workDate,
  }).lean() as any;

  return {
    employeeId,
    companyId,
    hasOpenSession: !!openSession,
    openSessionId: openSession?._id?.toString(),
    clockInUTC: openSession?.clockInUTC,
    clockInWorkDate: openSession?.workDate,
  };
}

/**
 * Get the most recent session (even from previous days) for punch validation
 */
async function getMostRecentSession(
  employeeId: number,
  companyId: string
): Promise<any> {
  return AttendanceSessionModel.findOne(
    {
      employeeId,
      companyId,
      status: "OPEN",
    },
    {},
    { sort: { clockInUTC: -1 } }
  ).lean() as any;
}

// ============================================================================
// SESSION OPERATIONS
// ============================================================================

/**
 * Create a new IN session
 * Fails if a session already exists (enforces singleton)
 */
async function createInSession(
  punch: SessionPunchEvent
): Promise<SessionProcessResult> {
  try {
    // Check for existing open session (same workDate)
    const existingSession = await getSessionState(
      punch.employeeId,
      punch.companyId,
      punch.workDate
    );

    if (existingSession.hasOpenSession) {
      return {
        action: "rejected",
        reason: `Employee already has open session on ${punch.workDate}`,
      };
    }

    // Create new session
    const session = await AttendanceSessionModel.create({
      companyId: punch.companyId,
      employeeId: punch.employeeId,
      biometricId: punch.biometricId,
      clockInUTC: punch.punchTimeUTC,
      deviceId: punch.deviceId,
      workDate: punch.workDate,
      status: "OPEN",
      source: "BIOMETRIC",
      createdAt: new Date(),
    });

    return {
      action: "created",
      sessionId: session._id.toString(),
      clockInUTC: punch.punchTimeUTC,
      reason: `Session created for workDate=${punch.workDate}`,
    };
  } catch (error: any) {
    // Handle unique constraint violation (race condition)
    if (error.code === 11000) {
      return {
        action: "rejected",
        reason: `Duplicate session creation attempt (race condition)`,
      };
    }

    throw error;
  }
}

/**
 * Close an existing session with OUT punch
 * Creates attendance_days record upon successful close
 */
async function closeOutSession(
  punch: SessionPunchEvent
): Promise<SessionProcessResult> {
  // Get current session on this workDate
  let session = await getSessionState(
    punch.employeeId,
    punch.companyId,
    punch.workDate
  );

  // If no session on current workDate, check previous workDate
  // (handles night shift scenario)
  if (!session.hasOpenSession) {
    const previousSession = await getMostRecentSession(
      punch.employeeId,
      punch.companyId
    );

    if (!previousSession) {
      return {
        action: "rejected",
        reason: `No open session found for OUT punch (orphan OUT)`,
      };
    }

    // Validate OUT is not before IN
    if (punch.punchTimeUTC <= previousSession.clockInUTC) {
      return {
        action: "rejected",
        reason: `OUT punch before IN punch`,
      };
    }

    // Use the previous session
    session = {
      employeeId: punch.employeeId,
      companyId: punch.companyId,
      hasOpenSession: true,
      openSessionId: previousSession._id?.toString(),
      clockInUTC: previousSession.clockInUTC,
      clockInWorkDate: previousSession.workDate,
    };
  }

  if (!session.hasOpenSession || !session.openSessionId) {
    return {
      action: "rejected",
      reason: `No open session to close`,
    };
  }

  try {
    // Validate punch interval
    const clockInUTC = session.clockInUTC!;
    const workMinutes = Math.floor(
      (punch.punchTimeUTC.getTime() - clockInUTC.getTime()) / (1000 * 60)
    );

    if (workMinutes < CONFIG.MIN_PUNCH_INTERVAL_MINUTES) {
      return {
        action: "rejected",
        reason: `Punch too close to IN (${workMinutes} min, min ${CONFIG.MIN_PUNCH_INTERVAL_MINUTES} min)`,
      };
    }

    if (workMinutes > CONFIG.MAX_PUNCH_INTERVAL_MINUTES) {
      return {
        action: "rejected",
        reason: `Punch too far from IN (${workMinutes} min, max ${CONFIG.MAX_PUNCH_INTERVAL_MINUTES} min)`,
      };
    }

    // Determine attendance status from work minutes
    const status = determineAttendanceStatus(workMinutes);

    // Check for manual override (don't overwrite)
    const existingDay = await AttendanceDayNewModel.findOne({
      companyId: punch.companyId,
      employeeId: punch.employeeId,
      workDate: session.clockInWorkDate,
    }).lean() as any;

    if (existingDay?.isOverridden) {
      // Delete orphan session, keep manual override
      await AttendanceSessionModel.deleteOne({
        _id: mongoose.Types.ObjectId.createFromHexString(session.openSessionId),
      });

      return {
        action: "rejected",
        reason: `Manual override exists, session discarded`,
      };
    }

    // Create or update attendance_days record
    const dayDoc = await AttendanceDayNewModel.findOneAndUpdate(
      {
        companyId: punch.companyId,
        employeeId: punch.employeeId,
        workDate: session.clockInWorkDate,
      },
      {
        $set: {
          clockInUTC,
          clockOutUTC: punch.punchTimeUTC,
          workMinutes,
          source: "BIOMETRIC",
          deviceId: punch.deviceId,
          status,
          isOverridden: false,
        },
      },
      {
        new: true,
        upsert: true,
        strict: true,
      }
    );

    // Delete session
    await AttendanceSessionModel.deleteOne({
      _id: mongoose.Types.ObjectId.createFromHexString(session.openSessionId),
    });

    return {
      action: "closed",
      sessionId: session.openSessionId,
      clockInUTC,
      clockOutUTC: punch.punchTimeUTC,
      workMinutes,
      status,
      reason: `Session closed, attendance_days record created`,
    };
  } catch (error: any) {
    return {
      action: "rejected",
      reason: `Error closing session: ${error.message}`,
    };
  }
}

/**
 * Process a punch event (IN or OUT)
 * Routes to appropriate handler
 */
export async function processPunchEvent(
  punch: SessionPunchEvent
): Promise<SessionProcessResult> {
  if (punch.punchType === "IN") {
    return createInSession(punch);
  } else if (punch.punchType === "OUT") {
    return closeOutSession(punch);
  } else {
    return {
      action: "rejected",
      reason: `Invalid punch type: ${punch.punchType}`,
    };
  }
}

// ============================================================================
// NIGHT SHIFT SUPPORT
// ============================================================================

/**
 * Convert UTC time to work date in company timezone
 */
function deriveWorkDate(
  punchTimeUTC: Date,
  timezone: string = CONFIG.COMPANY_TIMEZONE
): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });

    const parts = formatter.formatToParts(punchTimeUTC);
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;

    return `${year}-${month}-${day}`;
  } catch {
    return punchTimeUTC.toISOString().split("T")[0];
  }
}

/**
 * Check if a punch is in the "next day" window (night shift)
 * Night shift: punch at 00:00-04:00 is considered previous day if session started yesterday
 */
function isNightShiftContinuation(
  clockInWorkDate: string,
  outWorkDate: string
): boolean {
  const inDate = new Date(clockInWorkDate);
  const outDate = new Date(outWorkDate);

  // OUT is on next calendar day
  if (outDate.getTime() > inDate.getTime()) {
    // Check if OUT is in early morning hours (0-6 AM)
    const outHour = outDate.getHours();
    return outHour >= 0 && outHour <= 6;
  }

  return false;
}

// ============================================================================
// AUTO-CLOSE STALE SESSIONS
// ============================================================================

/**
 * Auto-close sessions that have been open for more than 24 hours
 * Or sessions from previous days (stale)
 */
export async function autoCloseOldSessions(
  companyId: string,
  timezone: string = CONFIG.COMPANY_TIMEZONE
): Promise<number> {
  const now = new Date();
  const todayWorkDate = deriveWorkDate(now, timezone);

  // Find sessions from previous days
  const staleSessions = await AttendanceSessionModel.find({
    companyId,
    status: "OPEN",
    workDate: { $lt: todayWorkDate },
  }).lean();

  let closedCount = 0;

  for (const session of staleSessions) {
    try {
      // Use 23:59:59 of the session's work date as fallback close time
      const dayEndTime = new Date(`${session.workDate}T23:59:59.999Z`);
      const clockInUTC = session.clockInUTC;
      const clockOutUTC = dayEndTime;

      if (clockOutUTC <= clockInUTC) {
        // Invalid session, just delete
        await AttendanceSessionModel.deleteOne({ _id: session._id });
        closedCount++;
        continue;
      }

      const workMinutes = Math.floor(
        (clockOutUTC.getTime() - clockInUTC.getTime()) / (1000 * 60)
      );
      const status = determineAttendanceStatus(workMinutes);

      // Check for manual override
      const existingDay = await AttendanceDayNewModel.findOne({
        companyId,
        employeeId: session.employeeId,
        workDate: session.workDate,
      }).lean() as any;

      if (existingDay?.isOverridden) {
        // Keep manual override, delete orphan session
        await AttendanceSessionModel.deleteOne({ _id: session._id });
        closedCount++;
        continue;
      }

      // Create/update attendance day
      await AttendanceDayNewModel.findOneAndUpdate(
        {
          companyId,
          employeeId: session.employeeId,
          workDate: session.workDate,
        },
        {
          $set: {
            clockInUTC,
            clockOutUTC,
            workMinutes,
            source: "BIOMETRIC",
            status,
            isOverridden: false,
          },
        },
        { upsert: true }
      );

      // Delete session
      await AttendanceSessionModel.deleteOne({ _id: session._id });
      closedCount++;
    } catch (error) {
      console.warn(
        `[SESSION] Auto-close failed for session ${session._id}:`,
        error
      );
    }
  }

  return closedCount;
}

// ============================================================================
// ATTENDANCE STATUS DETERMINATION
// ============================================================================

/**
 * Determine attendance status from work minutes
 */
export function determineAttendanceStatus(workMinutes: number): string {
  if (workMinutes >= CONFIG.FULL_SHIFT_MINUTES) {
    return "PRESENT";
  }

  if (workMinutes >= CONFIG.HALF_SHIFT_MINUTES) {
    return "HALF_DAY";
  }

  if (workMinutes > 0) {
    return "URGENCY"; // Less than half day but some work done
  }

  return "ABSENT";
}

// ============================================================================
// SESSION UTILITIES
// ============================================================================

/**
 * Get all open sessions for a company (for monitoring/debugging)
 */
export async function getOpenSessions(companyId: string) {
  return AttendanceSessionModel.find({
    companyId,
    status: "OPEN",
  })
    .sort({ clockInUTC: -1 })
    .lean();
}

/**
 * Get session statistics for a company
 */
export async function getSessionStats(companyId: string) {
  const sessions = await AttendanceSessionModel.aggregate([
    { $match: { companyId, status: "OPEN" } },
    {
      $group: {
        _id: null,
        totalOpen: { $sum: 1 },
        avgDurationMinutes: {
          $avg: {
            $subtract: [new Date(), "$clockInUTC"],
          },
        },
      },
    },
  ]);

  return sessions[0] || { totalOpen: 0 };
}
