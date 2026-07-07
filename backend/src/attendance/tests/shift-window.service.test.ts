import { describe, it, expect } from "vitest";
import { fromZonedTime } from "date-fns-tz";
import {
  resolveLogicalWorkDateKey,
  buildShiftWindowBounds,
  isPunchWithinShiftWindow,
  isWorkDateAbsentEligible,
} from "../shift-window.service";

const TZ = "Asia/Karachi";

const NIGHT_SHIFT = {
  startTime: "21:00",
  endTime: "05:00",
  crossesMidnight: true,
};

const DAY_SHIFT = {
  startTime: "09:00",
  endTime: "17:00",
  crossesMidnight: false,
};

describe("resolveLogicalWorkDateKey — night shifts", () => {
  it("maps evening clock-in to the shift start day", () => {
    const punch = fromZonedTime("2026-06-01T21:30:00", TZ);
    expect(resolveLogicalWorkDateKey(punch, TZ, NIGHT_SHIFT)).toBe("2026-06-01");
  });

  it("maps post-midnight clock-out to the shift start day", () => {
    const punch = fromZonedTime("2026-06-02T03:00:00", TZ);
    expect(resolveLogicalWorkDateKey(punch, TZ, NIGHT_SHIFT)).toBe("2026-06-01");
  });

  it("keeps a late-morning checkout on the shift start day within max duration", () => {
    const punch = fromZonedTime("2026-06-23T05:13:34", TZ);

    expect(
      resolveLogicalWorkDateKey(punch, TZ, {
        startTime: "18:00",
        endTime: "03:00",
        crossesMidnight: true,
        lateClockOutBuffer: 30,
        maxShiftDurationHours: 16,
      }),
    ).toBe("2026-06-22");
  });
});

describe("resolveLogicalWorkDateKey — day shifts", () => {
  it("uses punch calendar date for standard shifts", () => {
    const punch = fromZonedTime("2026-06-01T10:00:00", TZ);
    expect(resolveLogicalWorkDateKey(punch, TZ, DAY_SHIFT)).toBe("2026-06-01");
  });
});

describe("isWorkDateAbsentEligible — day shifts", () => {
  const DAY_SHIFT_DB = {
    startTime: "10:00:00",
    endTime: "19:00:00",
    crossesMidnight: false,
    clockInLateMargin: 15,
  };

  it("marks absent after shift start + late margin on the same day", () => {
    const now = fromZonedTime("2026-07-07T16:42:00", TZ);
    expect(
      isWorkDateAbsentEligible("2026-07-07", now, DAY_SHIFT_DB, TZ),
    ).toBe(true);
  });

  it("does not mark absent before shift start + late margin", () => {
    const now = fromZonedTime("2026-07-07T09:30:00", TZ);
    expect(
      isWorkDateAbsentEligible("2026-07-07", now, DAY_SHIFT_DB, TZ),
    ).toBe(false);
  });

  it("marks past day-shift dates absent immediately", () => {
    const now = fromZonedTime("2026-07-07T16:42:00", TZ);
    expect(
      isWorkDateAbsentEligible("2026-07-06", now, DAY_SHIFT_DB, TZ),
    ).toBe(true);
  });
});

describe("isWorkDateAbsentEligible — cross-day shifts", () => {
  const NIGHT_SHIFT_DB = {
    startTime: "21:00:00",
    endTime: "05:00:00",
    crossesMidnight: true,
    clockOutEarlyMargin: 120,
  };

  it("does not mark absent before tonight's cross-day shift starts", () => {
    const now = fromZonedTime("2026-07-07T16:19:00", TZ);
    expect(
      isWorkDateAbsentEligible("2026-07-07", now, NIGHT_SHIFT_DB, TZ),
    ).toBe(false);
  });

  it("does not mark absent for tomorrow's work date while still today", () => {
    const now = fromZonedTime("2026-07-07T16:19:00", TZ);
    expect(
      isWorkDateAbsentEligible("2026-07-08", now, NIGHT_SHIFT_DB, TZ),
    ).toBe(false);
  });

  it("marks absent only after the cross-day shift window has ended", () => {
    const now = fromZonedTime("2026-07-07T07:30:00", TZ);
    expect(
      isWorkDateAbsentEligible("2026-07-06", now, NIGHT_SHIFT_DB, TZ),
    ).toBe(true);
  });

  it("does not mark absent while the cross-day shift is still running", () => {
    const now = fromZonedTime("2026-07-07T02:00:00", TZ);
    expect(
      isWorkDateAbsentEligible("2026-07-06", now, NIGHT_SHIFT_DB, TZ),
    ).toBe(false);
  });
});

describe("buildShiftWindowBounds — night shift window", () => {
  it("spans from shift start evening through next-morning end", () => {
    const { windowStart, windowEnd } = buildShiftWindowBounds(
      "2026-06-01",
      "21:00",
      "05:00",
      true,
      TZ,
    );

    const clockIn = fromZonedTime("2026-06-01T21:00:00", TZ);
    const clockOut = fromZonedTime("2026-06-02T05:00:00", TZ);

    expect(windowStart.getTime()).toBe(clockIn.getTime());
    expect(windowEnd.getTime()).toBe(clockOut.getTime());
  });

  it("keeps both punches of a night shift in the same window", () => {
    const { windowStart, windowEnd } = buildShiftWindowBounds(
      "2026-06-01",
      "21:00",
      "05:00",
      true,
      TZ,
    );

    const eveningIn = fromZonedTime("2026-06-01T21:05:00", TZ);
    const morningOut = fromZonedTime("2026-06-02T04:30:00", TZ);

    expect(
      isPunchWithinShiftWindow(eveningIn, windowStart, windowEnd, 30, 120),
    ).toBe(true);
    expect(
      isPunchWithinShiftWindow(morningOut, windowStart, windowEnd, 30, 120),
    ).toBe(true);
  });
});
