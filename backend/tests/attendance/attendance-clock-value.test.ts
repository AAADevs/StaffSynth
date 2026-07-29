import { describe, it, expect } from "vitest";
import {
  isUtcIsoClockValue,
  normalizeNaiveCompanyLocal,
  toAttendanceApiClockValue,
  toAttendanceClockDisplay,
} from "../../src/attendance/attendance-clock-value";

const KARACHI = "Asia/Karachi";
const LONDON = "Europe/London";

describe("attendance clock value helpers", () => {
  it("detects UTC ISO values", () => {
    expect(isUtcIsoClockValue("2026-07-08T10:09:01.000Z")).toBe(true);
    expect(isUtcIsoClockValue("2026-07-08T10:09:01+05:00")).toBe(true);
    expect(isUtcIsoClockValue("2026-07-08 10:09:01")).toBe(false);
    expect(isUtcIsoClockValue("2026-07-08T10:09:01")).toBe(false);
  });

  it("normalizes naive space and T formats without timezone conversion", () => {
    expect(normalizeNaiveCompanyLocal("2026-07-08 10:09:01")).toBe(
      "2026-07-08 10:09:01",
    );
    expect(normalizeNaiveCompanyLocal("2026-07-08T10:09:01")).toBe(
      "2026-07-08 10:09:01",
    );
    expect(normalizeNaiveCompanyLocal("2026-07-08T10:09:01.000Z")).toBeNull();
  });

  it("displays naive wall-clock times unchanged regardless of company timezone", () => {
    expect(toAttendanceClockDisplay("2026-07-08 10:09:01", KARACHI)).toBe(
      "10:09",
    );
    expect(toAttendanceClockDisplay("2026-07-08T10:09:01", LONDON)).toBe(
      "10:09",
    );
  });

  it("converts true UTC instants into company timezone for display", () => {
    // 05:09 UTC = 10:09 in Karachi (UTC+5)
    expect(
      toAttendanceClockDisplay("2026-07-08T05:09:01.000Z", KARACHI),
    ).toBe("10:09");
  });

  it("returns naive API values for wall-clock storage", () => {
    expect(toAttendanceApiClockValue("2026-07-08T10:09:01", KARACHI)).toBe(
      "2026-07-08 10:09:01",
    );
    expect(toAttendanceApiClockValue("2026-07-08 10:09:01", KARACHI)).toBe(
      "2026-07-08 10:09:01",
    );
  });

  it("converts UTC API values into naive company-local strings", () => {
    expect(
      toAttendanceApiClockValue("2026-07-08T05:09:01.000Z", KARACHI),
    ).toBe("2026-07-08 10:09:01");
  });

  it("does not add timezone offset on top of mislabeled naive T values (production bug)", () => {
    // Device wall clock incorrectly persisted as "T" without zone — must stay 10:09.
    expect(toAttendanceClockDisplay("2026-07-08T10:09:01", KARACHI)).toBe(
      "10:09",
    );
    expect(toAttendanceClockDisplay("2026-07-08T10:09:01", LONDON)).toBe(
      "10:09",
    );
  });
});
