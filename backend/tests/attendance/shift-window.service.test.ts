import { describe, it, expect } from "vitest";
import { fromZonedTime } from "date-fns-tz";
import { resolveLogicalWorkDateKey } from "../../src/attendance/shift-window.service";

const TZ = "Asia/Karachi";

describe("resolveLogicalWorkDateKey — night shifts", () => {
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
