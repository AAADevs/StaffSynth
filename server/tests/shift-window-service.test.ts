/**
 * Unit tests for overnight / night-shift work-date resolution.
 */

import { describe, it, expect } from 'vitest';
import { fromZonedTime } from 'date-fns-tz';
import {
  resolveLogicalWorkDateKey,
  buildShiftWindowBounds,
  isPunchWithinShiftWindow,
} from '../services/shift-window-service';

const TZ = 'Asia/Karachi';

const NIGHT_SHIFT = {
  startTime: '21:00',
  endTime: '05:00',
  crossesMidnight: true,
};

const DAY_SHIFT = {
  startTime: '09:00',
  endTime: '17:00',
  crossesMidnight: false,
};

describe('resolveLogicalWorkDateKey — night shifts', () => {
  it('maps evening clock-in to the shift start day', () => {
    const punch = fromZonedTime('2026-06-01T21:30:00', TZ);
    expect(resolveLogicalWorkDateKey(punch, TZ, NIGHT_SHIFT)).toBe('2026-06-01');
  });

  it('maps post-midnight clock-out to the shift start day (not next calendar day)', () => {
    const punch = fromZonedTime('2026-06-02T03:00:00', TZ);
    expect(resolveLogicalWorkDateKey(punch, TZ, NIGHT_SHIFT)).toBe('2026-06-01');
  });

  it('maps early-morning clock-out within shift end to the shift start day', () => {
    const punch = fromZonedTime('2026-06-02T04:45:00', TZ);
    expect(resolveLogicalWorkDateKey(punch, TZ, NIGHT_SHIFT)).toBe('2026-06-01');
  });

  it('maps the next evening clock-in to its own shift day', () => {
    const punch = fromZonedTime('2026-06-02T21:15:00', TZ);
    expect(resolveLogicalWorkDateKey(punch, TZ, NIGHT_SHIFT)).toBe('2026-06-02');
  });
});

describe('resolveLogicalWorkDateKey — day shifts', () => {
  it('uses punch calendar date for standard shifts', () => {
    const punch = fromZonedTime('2026-06-01T10:00:00', TZ);
    expect(resolveLogicalWorkDateKey(punch, TZ, DAY_SHIFT)).toBe('2026-06-01');
  });
});

describe('buildShiftWindowBounds — night shift window', () => {
  it('spans from shift start evening through next-morning end', () => {
    const { windowStart, windowEnd } = buildShiftWindowBounds(
      '2026-06-01',
      '21:00',
      '05:00',
      true,
      TZ,
    );

    const clockIn = fromZonedTime('2026-06-01T21:00:00', TZ);
    const clockOut = fromZonedTime('2026-06-02T05:00:00', TZ);

    expect(windowStart.getTime()).toBe(clockIn.getTime());
    expect(windowEnd.getTime()).toBe(clockOut.getTime());
  });

  it('keeps both punches of a night shift in the same window', () => {
    const { windowStart, windowEnd } = buildShiftWindowBounds(
      '2026-06-01',
      '21:00',
      '05:00',
      true,
      TZ,
    );

    const eveningIn = fromZonedTime('2026-06-01T21:05:00', TZ);
    const morningOut = fromZonedTime('2026-06-02T04:30:00', TZ);

    expect(isPunchWithinShiftWindow(eveningIn, windowStart, windowEnd, 30, 120)).toBe(true);
    expect(isPunchWithinShiftWindow(morningOut, windowStart, windowEnd, 30, 120)).toBe(true);
  });
});
