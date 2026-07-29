import { describe, it, expect } from "vitest";
import {
  computeBalanceEntitlement,
  computeCarryForwardAmount,
  computeMonthlyAccruedDays,
  getInitialBalanceForPolicy,
  resolveSyncedAllocation,
} from "../../modules/leave/leave-accrual.engine";

describe("computeMonthlyAccruedDays", () => {
  const policy = { accrualPerMonth: 1.25, maxDaysPerYear: 15 };

  it("accrues through the full year up to the annual cap", () => {
    const accrued = computeMonthlyAccruedDays(
      policy,
      { hireDate: new Date("2020-01-01"), inactiveAt: null },
      2026,
      new Date(2026, 11, 31, 23, 59, 59, 999),
    );

    expect(accrued).toBe(15);
  });

  it("pro-rates the hire month for a mid-year start", () => {
    const accrued = computeMonthlyAccruedDays(
      policy,
      { hireDate: new Date("2026-03-15"), inactiveAt: null },
      2026,
      new Date("2026-07-31T23:59:59.999Z"),
    );

    expect(accrued).toBeGreaterThan(4.5);
    expect(accrued).toBeLessThan(6.5);
  });

  it("caps annual accrual at maxDaysPerYear", () => {
    const accrued = computeMonthlyAccruedDays(
      { accrualPerMonth: 2, maxDaysPerYear: 10 },
      { hireDate: new Date("2020-01-01"), inactiveAt: null },
      2026,
      new Date("2026-12-31T23:59:59.999Z"),
    );

    expect(accrued).toBe(10);
  });

  it("returns zero when accrual rate is zero", () => {
    const accrued = computeMonthlyAccruedDays(
      { accrualPerMonth: 0, maxDaysPerYear: 12 },
      { hireDate: new Date("2020-01-01"), inactiveAt: null },
      2026,
      new Date("2026-12-31T23:59:59.999Z"),
    );

    expect(accrued).toBe(0);
  });
});

describe("computeCarryForwardAmount", () => {
  it("carries forward a percentage of unused balance", () => {
    expect(computeCarryForwardAmount(10, 50, 15)).toEqual({
      carriedOver: 5,
      forfeited: 5,
    });
  });

  it("caps carry-forward at maxDaysPerYear", () => {
    expect(computeCarryForwardAmount(20, 100, 12)).toEqual({
      carriedOver: 12,
      forfeited: 8,
    });
  });
});

describe("computeBalanceEntitlement", () => {
  it("returns front-loaded entitlement unchanged", () => {
    const result = computeBalanceEntitlement(
      {
        isAccrued: false,
        accrualPerMonth: 0,
        maxDaysPerYear: 12,
        carryForwardPercent: 0,
      },
      { hireDate: null, inactiveAt: null },
      2026,
      0,
      new Date("2026-06-30"),
    );

    expect(result.frontLoaded).toBe(12);
    expect(result.totalAccrued).toBe(0);
    expect(result.totalEntitlement).toBe(12);
  });

  it("returns accrued entitlement for accrual policies", () => {
    const result = computeBalanceEntitlement(
      {
        isAccrued: true,
        accrualPerMonth: 1,
        maxDaysPerYear: 12,
        carryForwardPercent: 0,
      },
      { hireDate: new Date("2020-01-01"), inactiveAt: null },
      2026,
      2,
      new Date("2026-06-30"),
    );

    expect(result.totalAccrued).toBe(6);
    expect(result.carriedOver).toBe(2);
    expect(result.totalEntitlement).toBe(8);
  });
});

describe("resolveSyncedAllocation", () => {
  it("preserves manual surplus above computed entitlement", () => {
    const computation = computeBalanceEntitlement(
      {
        isAccrued: true,
        accrualPerMonth: 1,
        maxDaysPerYear: 12,
        carryForwardPercent: 0,
      },
      { hireDate: new Date("2020-01-01"), inactiveAt: null },
      2026,
      0,
      new Date("2026-06-30"),
    );

    const synced = resolveSyncedAllocation({
      policy: {
        isAccrued: true,
        accrualPerMonth: 1,
        maxDaysPerYear: 12,
        carryForwardPercent: 0,
      },
      computation,
      currentAllocated: 8,
      used: 1,
    });

    expect(synced.totalAllocated).toBe(8);
    expect(synced.available).toBe(7);
    expect(synced.adjustment).toBe(2);
  });

  it("corrects mistaken front-load on accrued policies", () => {
    const computation = computeBalanceEntitlement(
      {
        isAccrued: true,
        accrualPerMonth: 1,
        maxDaysPerYear: 12,
        carryForwardPercent: 0,
      },
      { hireDate: new Date("2020-01-01"), inactiveAt: null },
      2026,
      0,
      new Date("2026-06-30"),
    );

    const synced = resolveSyncedAllocation({
      policy: {
        isAccrued: true,
        accrualPerMonth: 1,
        maxDaysPerYear: 12,
        carryForwardPercent: 0,
      },
      computation,
      currentAllocated: 12,
      used: 0,
    });

    expect(synced.totalAllocated).toBe(6);
    expect(synced.available).toBe(6);
  });
});

describe("getInitialBalanceForPolicy", () => {
  it("starts accrued policies at zero", () => {
    expect(
      getInitialBalanceForPolicy({
        isAccrued: true,
        accrualPerMonth: 1.25,
        maxDaysPerYear: 15,
        carryForwardPercent: 0,
      }),
    ).toEqual({ totalAllocated: 0, used: 0, available: 0 });
  });

  it("front-loads annual entitlement", () => {
    expect(
      getInitialBalanceForPolicy({
        isAccrued: false,
        accrualPerMonth: 0,
        maxDaysPerYear: 12,
        carryForwardPercent: 0,
      }),
    ).toEqual({ totalAllocated: 12, used: 0, available: 12 });
  });
});
