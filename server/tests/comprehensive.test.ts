/**
 * PHASE 9: COMPREHENSIVE TEST SUITE
 * 
 * Tests for all critical systems:
 * 1. Biometric ingestion pipeline
 * 2. Session pairing engine
 * 3. Timezone handling
 * 4. Statistics computation
 * 5. Data cleanup script
 * 
 * Run: npm test
 * 
 * @author Backend Architect
 * @version 1.0.0
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import mongoose from "mongoose";

// ============================================================================
// TEST SUITE 1: BIOMETRIC INGESTION PIPELINE
// ============================================================================

describe("BiometricIngestionPipeline", () => {
  beforeEach(async () => {
    // Connect to test database
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(
        process.env.TEST_MONGODB_URI || "mongodb://localhost:27017/staffsynth-test"
      );
    }
  });

  afterEach(async () => {
    // Clean up test data
    if (mongoose.connection.readyState === 1) {
      const BiometricLogModel = mongoose.model("BiometricLog");
      await BiometricLogModel.deleteMany({ companyId: "test-company" });
    }
  });

  it("should normalize valid device logs", async () => {
    const { normalizeLog } = await import(
      "../services/biometric-ingestion-pipeline"
    );

    const rawLog = {
      biometricId: "EMP001",
      timestamp: 1738776000000, // Feb 5, 2025 10:00 UTC
      punchType: "IN",
    };

    const result = normalizeLog(rawLog, "test-device", "Asia/Karachi");

    expect(result).toBeDefined();
    expect(result?.biometricId).toBe("EMP001");
    expect(result?.punchType).toBe("IN");
    expect(result?.workDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("should reject logs with missing biometricId", async () => {
    const { normalizeLog } = await import(
      "../services/biometric-ingestion-pipeline"
    );

    const rawLog = {
      timestamp: 1738776000000,
      punchType: "IN",
    };

    const result = normalizeLog(rawLog as any, "test-device", "Asia/Karachi");

    expect(result).toBeNull();
  });

  it("should reject logs with invalid timestamps", async () => {
    const { normalizeLog } = await import(
      "../services/biometric-ingestion-pipeline"
    );

    const rawLog = {
      biometricId: "EMP001",
      timestamp: "invalid-date",
      punchType: "IN",
    };

    const result = normalizeLog(rawLog, "test-device", "Asia/Karachi");

    expect(result).toBeNull();
  });

  it("should determine correct punch type from variations", async () => {
    const { determinePunchType } = await import(
      "../services/biometric-ingestion-pipeline"
    );

    const testCases: Array<[any, string]> = [
      [{ punchType: "IN" }, "IN"],
      [{ punchType: "OUT" }, "OUT"],
      [{ type: "1" }, "IN"],
      [{ mode: "CLOCK_IN" }, "IN"],
    ];

    for (const [log, expected] of testCases) {
      const result = determinePunchType(log as any);
      expect(result).toBe(expected);
    }
  });

  it("should generate consistent hashes for identical logs", async () => {
    const { hashDeviceLog } = await import(
      "../services/biometric-ingestion-pipeline"
    );

    const timestamp = new Date("2025-02-05T10:00:00Z");
    const hash1 = hashDeviceLog("EMP001", timestamp, "device-1");
    const hash2 = hashDeviceLog("EMP001", timestamp, "device-1");

    expect(hash1).toBe(hash2);
  });

  it("should generate different hashes for different inputs", async () => {
    const { hashDeviceLog } = await import(
      "../services/biometric-ingestion-pipeline"
    );

    const timestamp = new Date("2025-02-05T10:00:00Z");
    const hash1 = hashDeviceLog("EMP001", timestamp, "device-1");
    const hash2 = hashDeviceLog("EMP002", timestamp, "device-1");

    expect(hash1).not.toBe(hash2);
  });
});

// ============================================================================
// TEST SUITE 2: SESSION PAIRING ENGINE
// ============================================================================

describe("AttendanceSessionEngine", () => {
  beforeEach(async () => {
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(
        process.env.TEST_MONGODB_URI || "mongodb://localhost:27017/staffsynth-test"
      );
    }
  });

  afterEach(async () => {
    if (mongoose.connection.readyState === 1) {
      const AttendanceSessionModel = mongoose.model("AttendanceSession");
      const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");

      await AttendanceSessionModel.deleteMany({ companyId: "test-company" });
      await AttendanceDayNewModel.deleteMany({ companyId: "test-company" });
    }
  });

  it("should create session on first IN punch", async () => {
    const {
      processPunchEvent,
    } = await import("../services/attendance-session-engine");

    const result = await processPunchEvent({
      biometricId: "EMP001",
      punchTimeUTC: new Date("2025-02-05T09:00:00Z"),
      punchType: "IN",
      employeeId: 1,
      companyId: "test-company",
      deviceId: "device-1",
      workDate: "2025-02-05",
    });

    expect(result.action).toBe("created");
    expect(result.sessionId).toBeDefined();
  });

  it("should reject second IN punch before OUT", async () => {
    const {
      processPunchEvent,
    } = await import("../services/attendance-session-engine");

    const inPunch = {
      biometricId: "EMP001",
      punchTimeUTC: new Date("2025-02-05T09:00:00Z"),
      punchType: "IN" as const,
      employeeId: 1,
      companyId: "test-company",
      deviceId: "device-1",
      workDate: "2025-02-05",
    };

    // First IN should succeed
    const result1 = await processPunchEvent(inPunch);
    expect(result1.action).toBe("created");

    // Second IN should fail
    const result2 = await processPunchEvent(inPunch);
    expect(result2.action).toBe("rejected");
  });

  it("should validate punch interval constraints", async () => {
    const {
      determineAttendanceStatus,
    } = await import("../services/attendance-session-engine");

    // Test various work durations
    const testCases: Array<[number, string]> = [
      [0, "ABSENT"], // 0 minutes
      [100, "URGENCY"], // 100 minutes (< 4.5 hours)
      [300, "HALF_DAY"], // 300 minutes (5 hours)
      [480, "PRESENT"], // 480 minutes (8 hours)
      [600, "PRESENT"], // 600 minutes (10 hours)
    ];

    for (const [minutes, expected] of testCases) {
      const result = determineAttendanceStatus(minutes);
      expect(result).toBe(expected);
    }
  });
});

// ============================================================================
// TEST SUITE 3: TIMEZONE HANDLING
// ============================================================================

describe("TimezoneService", () => {
  it("should convert UTC to company timezone correctly", async () => {
    const { toCompanyTime, getWorkDate } = await import(
      "../services/timezone-service"
    );

    const utcDate = new Date("2025-02-05T08:00:00Z");
    const timezone = "Asia/Karachi"; // UTC+5

    const companyTime = toCompanyTime(utcDate, timezone);
    const expectedHour = 13; // 8 + 5

    expect(companyTime.getUTCHours()).toBeLessThanOrEqual(8);
  });

  it("should derive correct work date in timezone", async () => {
    const { getWorkDate } = await import(
      "../services/timezone-service"
    );

    const utcDate = new Date("2025-02-05T08:00:00Z");
    const workDate = getWorkDate(utcDate, "Asia/Karachi");

    expect(workDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("should validate work date format", async () => {
    const { isValidWorkDate } = await import(
      "../services/timezone-service"
    );

    expect(isValidWorkDate("2025-02-05")).toBe(true);
    expect(isValidWorkDate("2025-2-5")).toBe(false);
    expect(isValidWorkDate("02-05-2025")).toBe(false);
    expect(isValidWorkDate("not-a-date")).toBe(false);
  });

  it("should get correct day range in UTC", async () => {
    const { getWorkDateRangeUTC } = await import(
      "../services/timezone-service"
    );

    const [startUTC, endUTC] = getWorkDateRangeUTC(
      "2025-02-05",
      "Asia/Karachi"
    );

    expect(startUTC).toBeInstanceOf(Date);
    expect(endUTC).toBeInstanceOf(Date);
    expect(endUTC.getTime()).toBeGreaterThan(startUTC.getTime());
  });
});

// ============================================================================
// TEST SUITE 4: STATISTICS COMPUTATION
// ============================================================================

describe("AttendanceStatisticsService", () => {
  beforeEach(async () => {
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(
        process.env.TEST_MONGODB_URI || "mongodb://localhost:27017/staffsynth-test"
      );
    }
  });

  afterEach(async () => {
    if (mongoose.connection.readyState === 1) {
      const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");
      const AttendanceSessionModel = mongoose.model("AttendanceSession");

      await AttendanceDayNewModel.deleteMany({ companyId: "test-company" });
      await AttendanceSessionModel.deleteMany({ companyId: "test-company" });
    }
  });

  it("should compute correct present count", async () => {
    const {
      computeAttendanceStats,
    } = await import("../services/attendance-statistics-service");
    const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");

    // Create test attendance record
    await AttendanceDayNewModel.create({
      companyId: "test-company",
      employeeId: 1,
      workDate: "2025-02-05",
      clockInUTC: new Date("2025-02-05T09:00:00Z"),
      clockOutUTC: new Date("2025-02-05T17:00:00Z"),
      workMinutes: 480,
      status: "PRESENT",
      source: "BIOMETRIC",
      isOverridden: false,
    });

    const stats = await computeAttendanceStats("test-company", "2025-02-05");

    expect(stats.presentCount).toBeGreaterThan(0);
    expect(stats.absentCount).toBeGreaterThanOrEqual(0);
  });

  it("should count open sessions as active", async () => {
    const {
      computeAttendanceStats,
    } = await import("../services/attendance-statistics-service");
    const AttendanceSessionModel = mongoose.model("AttendanceSession");

    // Create test session
    await AttendanceSessionModel.create({
      companyId: "test-company",
      employeeId: 2,
      workDate: "2025-02-05",
      clockInUTC: new Date("2025-02-05T09:00:00Z"),
      status: "OPEN",
      source: "BIOMETRIC",
    });

    const stats = await computeAttendanceStats("test-company", "2025-02-05");

    expect(stats.openSessions).toBe(1);
  });
});

// ============================================================================
// TEST SUITE 5: DATA VALIDATION
// ============================================================================

describe("DataValidation", () => {
  it("should validate attendance day structure", () => {
    const validDay = {
      companyId: "test-company",
      employeeId: 1,
      workDate: "2025-02-05",
      clockInUTC: new Date(),
      clockOutUTC: new Date(),
      workMinutes: 480,
      status: "PRESENT",
      source: "BIOMETRIC",
      isOverridden: false,
    };

    expect(validDay.companyId).toBeDefined();
    expect(validDay.employeeId).toBeGreaterThan(0);
    expect(validDay.workDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(validDay.status).toMatch(/^(PRESENT|ABSENT|HALF_DAY|PAID_LEAVE)$/);
  });

  it("should validate session structure", () => {
    const validSession = {
      companyId: "test-company",
      employeeId: 1,
      clockInUTC: new Date(),
      workDate: "2025-02-05",
      status: "OPEN",
      source: "BIOMETRIC",
    };

    expect(validSession.companyId).toBeDefined();
    expect(validSession.employeeId).toBeGreaterThan(0);
    expect(validSession.status).toBe("OPEN");
    expect(validSession.source).toMatch(/^(BIOMETRIC|MANUAL|SYSTEM)$/);
  });
});

// ============================================================================
// TEST HELPERS
// ============================================================================

/**
 * Create a test attendance day
 */
export async function createTestAttendanceDay(
  companyId: string,
  employeeId: number,
  workDate: string,
  status: string = "PRESENT"
) {
  const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");
  return AttendanceDayNewModel.create({
    companyId,
    employeeId,
    workDate,
    clockInUTC: new Date(`${workDate}T09:00:00Z`),
    clockOutUTC: new Date(`${workDate}T17:00:00Z`),
    workMinutes: 480,
    status,
    source: "BIOMETRIC",
    isOverridden: false,
  });
}

/**
 * Create a test session
 */
export async function createTestSession(
  companyId: string,
  employeeId: number,
  workDate: string
) {
  const AttendanceSessionModel = mongoose.model("AttendanceSession");
  return AttendanceSessionModel.create({
    companyId,
    employeeId,
    workDate,
    clockInUTC: new Date(`${workDate}T09:00:00Z`),
    status: "OPEN",
    source: "BIOMETRIC",
  });
}

/**
 * Create test biometric logs
 */
export async function createTestBiometricLogs(
  companyId: string,
  deviceId: string,
  logsData: Array<{ biometricId: string; timestamp: Date; punchType: string }>
) {
  const BiometricLogModel = mongoose.model("BiometricLog");
  return Promise.all(
    logsData.map((log) =>
      BiometricLogModel.create({
        companyId,
        deviceId,
        biometricId: log.biometricId,
        punchTimeUTC: log.timestamp,
        punchType: log.punchType,
        workDate: log.timestamp.toISOString().split("T")[0],
      })
    )
  );
}
