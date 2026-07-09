import { describe, it, expect } from "vitest";
import {
  normalizeDeviceTimeInput,
  parseDeviceLocalTimeString,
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
});

describe("normalizeDeviceTimeInput", () => {
  it("removes GMT offset suffix", () => {
    expect(normalizeDeviceTimeInput("2026-07-09 09:00:00 GMT+0500")).toBe(
      "2026-07-09 09:00:00",
    );
  });
});
