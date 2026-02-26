/**
 * Unit tests for the Attendance Absence Engine
 *
 * Tests the 24h absence evaluation logic in isolation using mocks.
 * No real database connections are needed.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Set dummy env var before any imports to prevent db.ts from throwing
process.env.MONGODB_URI = 'mongodb://localhost:27017/test-dummy';

// --------------------------------------------------------------------------
// Mocks — must be declared BEFORE the import of the module under test
// --------------------------------------------------------------------------

// Mock the db module to prevent actual MongoDB connection
vi.mock('../db', () => ({
  connectDB: vi.fn().mockResolvedValue(undefined),
  getDb: vi.fn(),
  default: {},
}));

// Mock AttendanceDayModel
const mockFindOne = vi.fn();
const mockLeanFindOne = vi.fn();
const mockSelectFindOne = vi.fn();
const mockSortFindOne = vi.fn();

vi.mock('../models/attendance-engine', () => ({
  AttendanceDayModel: {
    findOne: (...args: any[]) => {
      mockFindOne(...args);
      return {
        sort: (...sArgs: any[]) => {
          mockSortFindOne(...sArgs);
          return {
            select: (...selArgs: any[]) => {
              mockSelectFindOne(...selArgs);
              return {
                lean: () => mockLeanFindOne(),
              };
            },
          };
        },
        select: (...selArgs: any[]) => {
          mockSelectFindOne(...selArgs);
          return {
            lean: () => mockLeanFindOne(),
          };
        },
      };
    },
  },
}));

// Mock storage
const mockIsEmployeeOnLeave = vi.fn().mockResolvedValue(false);
const mockIsCompanyHoliday = vi.fn().mockResolvedValue(false);
const mockGetCompanySettings = vi.fn().mockResolvedValue({ timezone: 'Asia/Karachi' });
const mockGetEmployees = vi.fn().mockResolvedValue([]);
const mockGetEmployee = vi.fn().mockResolvedValue(null);
const mockGetShifts = vi.fn().mockResolvedValue([]);

vi.mock('../storage', () => ({
  storage: {
    isEmployeeOnLeave: (...args: any[]) => mockIsEmployeeOnLeave(...args),
    isCompanyHoliday: (...args: any[]) => mockIsCompanyHoliday(...args),
    getCompanySettings: (...args: any[]) => mockGetCompanySettings(...args),
    getEmployees: (...args: any[]) => mockGetEmployees(...args),
    getEmployee: (...args: any[]) => mockGetEmployee(...args),
    getShifts: (...args: any[]) => mockGetShifts(...args),
  },
  RawAttendanceLogModel: {},
}));

// Mock attendance-writer
const mockPersistComputedAttendance = vi.fn().mockResolvedValue(undefined);
vi.mock('../services/attendance-writer', () => ({
  persistComputedAttendance: (...args: any[]) => mockPersistComputedAttendance(...args),
}));

// Mock with-transaction — execute the callback immediately (no real session)
vi.mock('../lib/with-transaction', () => ({
  withTransaction: async (fn: Function) => fn(null),
}));

// Mock notification service
vi.mock('../services/notifications/notification.service', () => ({
  notificationService: {
    sendWhatsApp: vi.fn().mockResolvedValue(undefined),
  },
}));

// Mock WhatsApp formatter
vi.mock('../services/integrations/whatsapp.service', () => ({
  formatMissedPunchMessage: () => 'Test notification message',
}));

// --------------------------------------------------------------------------
// Import module under test AFTER mocks
// --------------------------------------------------------------------------
import {
  evaluateAbsence,
  is24hAbsentRuleEnabled,
  type AbsenceEvaluationResult,
} from '../services/attendance-absence-engine';

// --------------------------------------------------------------------------
// Helpers
// --------------------------------------------------------------------------

const COMPANY = 'test-company';
const EMPLOYEE = 42;
const TZ = 'Asia/Karachi'; // UTC+5

/** Create a Date for a given PKT time string, e.g. '2025-02-23 17:00' */
function pktDate(dateTimeStr: string): Date {
  // Parse as local time in PKT timezone (UTC+5)
  const [date, time] = dateTimeStr.split(' ');
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = (time || '00:00').split(':').map(Number);
  // Create UTC date by subtracting 5h offset
  return new Date(Date.UTC(y, m - 1, d, h - 5, min, 0, 0));
}

/**
 * Configure the mock chain for AttendanceDayModel.findOne.
 *
 * The engine does multiple findOne calls:
 *   1. Find last clock-out (with sort)
 *   2. Find existing record for absent date (without sort)
 *
 * We use the call count to distinguish them.
 */
function setupFindOneMocks(opts: {
  lastClockOut?: { clockOut: Date; workDate: Date } | null;
  existingRecord?: { status: string; source: string; isLocked: boolean; clockIn: Date | null } | null;
}) {
  let callCount = 0;
  mockLeanFindOne.mockImplementation(() => {
    callCount++;
    if (callCount === 1) {
      // First call: last clock-out query (with sort)
      return Promise.resolve(opts.lastClockOut ?? null);
    } else {
      // Second call: existing record for absent date
      return Promise.resolve(opts.existingRecord ?? null);
    }
  });
}

// --------------------------------------------------------------------------
// Tests
// --------------------------------------------------------------------------

describe('attendance-absence-engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Re-establish default return values after clearAllMocks
    mockIsEmployeeOnLeave.mockResolvedValue(false);
    mockIsCompanyHoliday.mockResolvedValue(false);
    mockGetCompanySettings.mockResolvedValue({ timezone: 'Asia/Karachi' });
    mockGetEmployees.mockResolvedValue([]);
    mockGetEmployee.mockResolvedValue(null);
    mockGetShifts.mockResolvedValue([]);
    mockPersistComputedAttendance.mockResolvedValue(undefined);
    // Reset env
    delete process.env.USE_24H_ABSENT_RULE;
  });

  afterEach(() => {
    delete process.env.USE_24H_ABSENT_RULE;
  });

  // ========================================================================
  // Feature flag
  // ========================================================================

  describe('is24hAbsentRuleEnabled', () => {
    it('returns false when env var is not set', () => {
      delete process.env.USE_24H_ABSENT_RULE;
      expect(is24hAbsentRuleEnabled()).toBe(false);
    });

    it('returns false when env var is "false"', () => {
      process.env.USE_24H_ABSENT_RULE = 'false';
      expect(is24hAbsentRuleEnabled()).toBe(false);
    });

    it('returns true when env var is "true"', () => {
      process.env.USE_24H_ABSENT_RULE = 'true';
      expect(is24hAbsentRuleEnabled()).toBe(true);
    });
  });

  // ========================================================================
  // evaluateAbsence
  // ========================================================================

  describe('evaluateAbsence', () => {
    // ------------------------------------------------------------------
    // 1. No clock-out history → SKIPPED_NO_HISTORY
    // ------------------------------------------------------------------
    it('skips when employee has no clock-out history', async () => {
      setupFindOneMocks({ lastClockOut: null });

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, new Date(), TZ, true);

      expect(result.action).toBe('SKIPPED_NO_HISTORY');
      expect(result.employeeId).toBe(EMPLOYEE);
    });

    // ------------------------------------------------------------------
    // 2. Less than 24h since last clock-out → SKIPPED_TOO_EARLY
    // ------------------------------------------------------------------
    it('skips when less than 24h since last clock-out', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-24 10:00'); // Only 17h later

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
      });

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('SKIPPED_TOO_EARLY');
      expect(result.reason).toContain('min since last clock-out');
    });

    // ------------------------------------------------------------------
    // 3. Normal absence — 24h passed, no blocking conditions → MARKED_ABSENT
    // ------------------------------------------------------------------
    it('marks absent when 24h has passed (dry run)', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00'); // ~41h later

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: null,
      });

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('MARKED_ABSENT');
      expect(result.absentDate).toBe('2025-02-24'); // Next day after clock-out
      expect(mockPersistComputedAttendance).not.toHaveBeenCalled(); // dry run
    });

    it('marks absent and persists when not dry run', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00'); // ~41h later

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: null,
      });

      // Mock employee for notification
      mockGetEmployee.mockResolvedValue({ id: EMPLOYEE, firstName: 'Test', lastName: 'User' });
      mockGetShifts.mockResolvedValue([]);

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, false);

      expect(result.action).toBe('MARKED_ABSENT');
      expect(mockPersistComputedAttendance).toHaveBeenCalledTimes(1);

      // Verify the persisted record has correct fields
      const persistedDoc = mockPersistComputedAttendance.mock.calls[0][0];
      expect(persistedDoc.status).toBe('absent');
      expect(persistedDoc.source).toBe('system');
      expect(persistedDoc.state).toBe('NONE');
      expect(persistedDoc.workMinutes).toBe(0);
      expect(persistedDoc.isLocked).toBe(false);
      expect(persistedDoc.companyId).toBe(COMPANY);
      expect(persistedDoc.employeeId).toBe(EMPLOYEE);
    });

    // ------------------------------------------------------------------
    // 4. Manual override immunity → SKIPPED_MANUAL
    // ------------------------------------------------------------------
    it('skips when a manual record exists for the absent date', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00');

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: { status: 'present', source: 'manual', isLocked: false, clockIn: null },
      });

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('SKIPPED_MANUAL');
      expect(result.reason).toContain('Manual/locked');
    });

    it('skips when a locked record exists for the absent date', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00');

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: { status: 'absent', source: 'system', isLocked: true, clockIn: null },
      });

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('SKIPPED_MANUAL');
    });

    // ------------------------------------------------------------------
    // 5. Paid leave protection → SKIPPED_LEAVE
    // ------------------------------------------------------------------
    it('skips when employee is on approved leave', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00');

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: null,
      });
      mockIsEmployeeOnLeave.mockResolvedValue(true);

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('SKIPPED_LEAVE');
    });

    // ------------------------------------------------------------------
    // 6. Holiday protection → SKIPPED_HOLIDAY
    // ------------------------------------------------------------------
    it('skips when the absent date is a company holiday', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00');

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: null,
      });
      mockIsCompanyHoliday.mockResolvedValue(true);

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('SKIPPED_HOLIDAY');
    });

    // ------------------------------------------------------------------
    // 7. Duplicate protection → SKIPPED_ALREADY_EXISTS
    // ------------------------------------------------------------------
    it('skips when an absent record already exists for the date', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00');

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: { status: 'absent', source: 'system', isLocked: false, clockIn: null },
      });

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('SKIPPED_ALREADY_EXISTS');
    });

    // ------------------------------------------------------------------
    // 8. Employee has clock-in on absent date → SKIPPED_HAS_CLOCKIN
    // ------------------------------------------------------------------
    it('skips when employee has a clock-in on the absent date', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00');

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: { status: 'present', source: 'biometric', isLocked: false, clockIn: new Date() },
      });

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('SKIPPED_HAS_CLOCKIN');
    });

    // ------------------------------------------------------------------
    // 9. Late punch (23h) → still too early
    // ------------------------------------------------------------------
    it('skips when only 23h have passed (boundary test)', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-24 16:00'); // Exactly 23h later

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
      });

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('SKIPPED_TOO_EARLY');
    });

    // ------------------------------------------------------------------
    // 10. Exactly 24h boundary → should mark absent
    // ------------------------------------------------------------------
    it('marks absent at exactly 24h boundary', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-24 17:01'); // Just over 24h

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: null,
      });

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('MARKED_ABSENT');
      expect(result.absentDate).toBe('2025-02-24');
    });

    // ------------------------------------------------------------------
    // 11. Timezone boundary — clock-out near midnight PKT
    // ------------------------------------------------------------------
    it('handles clock-out near midnight correctly in PKT timezone', async () => {
      // Employee clocks out at 23:50 PKT on Feb 23
      // In UTC this is 18:50 on Feb 23
      const clockOut = pktDate('2025-02-23 23:50');
      const now = pktDate('2025-02-25 12:00'); // Well past 24h

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: null,
      });

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('MARKED_ABSENT');
      // Clock-out day in PKT = Feb 23 → absent date = Feb 24
      expect(result.absentDate).toBe('2025-02-24');
    });

    // ------------------------------------------------------------------
    // 12. Duplicate key error (MongoDB 11000) → graceful handling
    // ------------------------------------------------------------------
    it('handles duplicate key error gracefully', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00');

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: null,
      });

      // Make persistComputedAttendance throw duplicate key error
      const dupError: any = new Error('E11000 duplicate key error');
      dupError.code = 11000;
      mockPersistComputedAttendance.mockRejectedValue(dupError);

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, false);

      expect(result.action).toBe('SKIPPED_ALREADY_EXISTS');
      expect(result.reason).toContain('Duplicate key');
    });

    // ------------------------------------------------------------------
    // 13. Dry run does not persist
    // ------------------------------------------------------------------
    it('does not call persistComputedAttendance in dry run mode', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00');

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: null,
      });

      await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(mockPersistComputedAttendance).not.toHaveBeenCalled();
    });

    // ------------------------------------------------------------------
    // 14. Check that leave check happens after manual check
    //     (manual override takes priority over everything)
    // ------------------------------------------------------------------
    it('manual override takes priority over leave', async () => {
      const clockOut = pktDate('2025-02-23 17:00');
      const now = pktDate('2025-02-25 10:00');

      setupFindOneMocks({
        lastClockOut: { clockOut, workDate: new Date('2025-02-23') },
        existingRecord: { status: 'present', source: 'manual', isLocked: false, clockIn: null },
      });
      // Even if employee is on leave, manual override should take priority
      mockIsEmployeeOnLeave.mockResolvedValue(true);

      const result = await evaluateAbsence(EMPLOYEE, COMPANY, now, TZ, true);

      expect(result.action).toBe('SKIPPED_MANUAL');
      // isEmployeeOnLeave should NOT have been called since we short-circuited
      expect(mockIsEmployeeOnLeave).not.toHaveBeenCalled();
    });
  });
});
