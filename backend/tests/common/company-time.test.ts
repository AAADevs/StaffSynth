import { describe, it, expect } from "vitest";
import {
  normalizeDeviceTimeInput,
  parseDeviceLocalTimeString,
  correctWallClockMisstoredUtcInstant,
  isLikelyWallClockStoredAsUtc,
} from "../../src/common/company-time";

const KARACHI = "Asia/Karachi";

describe("parseDeviceLocalTimeString", () => {
  it("parses naive space-separated wall clock in company timezone", () => {
    const parsed = parseDeviceLocalTimeString("2026-07-09 09:00:00", KARACHI);
    expect(parsed).not.toBeNull();
    expect(parsed!.toISOString()).toBe("2026-07-09T04:00:00.000Z");
  });

  it("parses naive T-separated wall clock without applying server timezone", () => {
    const parsed = parseDeviceLocalTimeString("2026-07-09T09:00:00", KARACHI);
    expect(parsed).not.toBeNull();
    expect(parsed!.toISOString()).toBe("2026-07-09T04:00:00.000Z");
  });

  it("parses slash-separated device format in company timezone", () => {
    const parsed = parseDeviceLocalTimeString("2026/07/09 09:00:00", KARACHI);
    expect(parsed).not.toBeNull();
    expect(parsed!.toISOString()).toBe("2026-07-09T04:00:00.000Z");
  });

  it("strips GMT suffix before parsing naive wall clock", () => {
    const parsed = parseDeviceLocalTimeString(
      "2026-07-09 09:00:00 GMT+0500",
      KARACHI,
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.toISOString()).toBe("2026-07-09T04:00:00.000Z");
  });

  it("accepts true UTC ISO instants as-is", () => {
    const parsed = parseDeviceLocalTimeString(
      "2026-07-09T04:00:00.000Z",
      KARACHI,
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.toISOString()).toBe("2026-07-09T04:00:00.000Z");
  });

  it("returns null for unparseable values instead of server-dependent Date()", () => {
    expect(parseDeviceLocalTimeString("not-a-date", KARACHI)).toBeNull();
  });

  it("parses unix epoch seconds as true UTC instants", () => {
    const parsed = parseDeviceLocalTimeString("1720000000", KARACHI);
    expect(parsed).not.toBeNull();
    expect(parsed!.getTime()).toBe(1720000000 * 1000);
  });
});

describe("wall-clock UTC repair helpers", () => {
  it("detects likely wall-clock-stored-as-UTC morning punches", () => {
    const buggy = new Date("2026-07-03T10:54:00.000Z");
    expect(isLikelyWallClockStoredAsUtc(buggy, KARACHI)).toBe(true);
  });

  it("does not flag correctly stored UTC instants for morning check-ins", () => {
    const correct = new Date("2026-07-03T05:54:00.000Z");
    expect(isLikelyWallClockStoredAsUtc(correct, KARACHI)).toBe(false);
  });

  it("corrects wall-clock digits misstored as UTC", () => {
    const buggy = new Date("2026-07-03T10:54:00.000Z");
    const fixed = correctWallClockMisstoredUtcInstant(buggy, KARACHI);
    expect(fixed.toISOString()).toBe("2026-07-03T05:54:00.000Z");
  });
});

describe("normalizeDeviceTimeInput", () => {
  it("removes GMT offset suffix", () => {
    expect(normalizeDeviceTimeInput("2026-07-09 09:00:00 GMT+0500")).toBe(
      "2026-07-09 09:00:00",
    );
  });
});
