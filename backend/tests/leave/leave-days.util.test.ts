import { describe, it, expect } from "vitest";
import { fromZonedTime } from "date-fns-tz";
import {
  computeCountableLeaveDays,
  isDateKeyOnHoliday,
} from "../../modules/leave/leave-days.util";

const TZ = "Asia/Karachi";

describe("isDateKeyOnHoliday", () => {
  it("returns true when date falls inside holiday range", () => {
    expect(
      isDateKeyOnHoliday("2026-12-25", [
        {
          startDate: new Date("2026-12-25T00:00:00.000Z"),
          endDate: null,
        },
      ]),
    ).toBe(true);
  });

  it("returns false outside holiday range", () => {
    expect(
      isDateKeyOnHoliday("2026-12-24", [
        {
          startDate: new Date("2026-12-25T00:00:00.000Z"),
          endDate: null,
        },
      ]),
    ).toBe(false);
  });
});

describe("computeCountableLeaveDays", () => {
  it("counts only Mon–Fri working days in range", () => {
    const startDate = fromZonedTime("2026-06-01T00:00:00", TZ);
    const endDate = fromZonedTime("2026-06-07T23:59:59", TZ);

    const result = computeCountableLeaveDays({
      startDate,
      endDate,
      timezone: TZ,
      workingDays: {
        monday: true,
        tuesday: true,
        wednesday: true,
        thursday: true,
        friday: true,
        saturday: false,
        sunday: false,
      },
      holidays: [],
    });

    expect(result.totalDays).toBe(5);
    expect(result.workDateKeys).toHaveLength(5);
  });

  it("excludes holidays from countable days", () => {
    const startDate = fromZonedTime("2026-06-01T00:00:00", TZ);
    const endDate = fromZonedTime("2026-06-05T23:59:59", TZ);

    const result = computeCountableLeaveDays({
      startDate,
      endDate,
      timezone: TZ,
      workingDays: {
        monday: true,
        tuesday: true,
        wednesday: true,
        thursday: true,
        friday: true,
        saturday: false,
        sunday: false,
      },
      holidays: [
        {
          startDate: new Date("2026-06-03T00:00:00.000Z"),
          endDate: null,
        },
      ],
    });

    expect(result.totalDays).toBe(4);
    expect(result.workDateKeys).not.toContain("2026-06-03");
  });

  it("rejects end date before start date", () => {
    expect(() =>
      computeCountableLeaveDays({
        startDate: new Date("2026-06-10"),
        endDate: new Date("2026-06-01"),
        timezone: TZ,
      }),
    ).toThrow(/on or after start date/);
  });
});
