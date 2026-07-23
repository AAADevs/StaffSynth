import { describe, it, expect } from "vitest";
import { AttendanceStatus } from "@prisma/client";
import {
  accumulateAttendanceHours,
  classifyPayrollWorkDay,
  isDateOnApprovedLeave,
  isDateOnUnpaidLeave,
} from "../../src/payroll/payroll-snapshot.util";
import { payrollRuleEngine } from "../../src/payroll/payroll-rule-engine";

describe("classifyPayrollWorkDay", () => {
  const holidays = [{ startDate: new Date("2026-06-03T00:00:00.000Z"), endDate: null }];
  const leaves = [
    { startDate: new Date("2026-06-10T00:00:00.000Z"), endDate: new Date("2026-06-12T00:00:00.000Z") },
  ];

  it("skips days before hire date", () => {
    expect(
      classifyPayrollWorkDay({
        dateKey: "2026-06-01",
        hireDateKey: "2026-06-05",
        holidays: [],
        leaveRanges: [],
      }),
    ).toBe("before_hire");
  });

  it("marks missing working day as absent", () => {
    expect(
      classifyPayrollWorkDay({
        dateKey: "2026-06-02",
        holidays: [],
        leaveRanges: [],
      }),
    ).toBe("absent");
  });

  it("marks approved leave range as leave without attendance row", () => {
    expect(
      classifyPayrollWorkDay({
        dateKey: "2026-06-11",
        holidays: [],
        leaveRanges: leaves,
      }),
    ).toBe("leave");
  });

  it("marks unpaid leave as unpaid_leave", () => {
    expect(
      classifyPayrollWorkDay({
        dateKey: "2026-06-11",
        holidays: [],
        leaveRanges: [{ ...leaves[0], isPaid: false }],
      }),
    ).toBe("unpaid_leave");
  });

  it("marks company holiday", () => {
    expect(
      classifyPayrollWorkDay({
        dateKey: "2026-06-03",
        holidays,
        leaveRanges: [],
      }),
    ).toBe("holiday");
  });

  it("prefers present attendance over inferred absent", () => {
    expect(
      classifyPayrollWorkDay({
        dateKey: "2026-06-04",
        holidays: [],
        leaveRanges: [],
        attendance: {
          workDate: "2026-06-04",
          status: AttendanceStatus.PRESENT,
          totalHours: 8,
        },
      }),
    ).toBe("present");
  });
});

describe("accumulateAttendanceHours", () => {
  it("uses approved overtime only when OT approval is required", () => {
    const result = accumulateAttendanceHours({
      row: {
        workDate: "2026-06-04",
        status: AttendanceStatus.PRESENT,
        totalHours: 10,
        approvedOvertimeMinutes: 120,
        overtimeMinutes: 0,
      },
      requireOtApproval: true,
      canEarnOvertime: true,
      isExempt: false,
    });

    expect(result.workHours).toBe(8);
    expect(result.overtimeHours).toBe(2);
  });
});

describe("payrollRuleEngine monthly proration", () => {
  it("prorates salary for partial-period employees", () => {
    const result = payrollRuleEngine.calculate({
      snapshot: {
        employeeId: "emp-1",
        periodStart: new Date("2026-06-01"),
        periodEnd: new Date("2026-06-30"),
        workHours: 80,
        absentDays: 0,
        overtimeHours: 0,
        totalDays: 10,
        fullPeriodWorkingDays: 20,
        presentDays: 10,
        leaveDays: 0,
        unpaidLeaveDays: 0,
        holidayDays: 0,
        snapshotDate: new Date(),
      },
      employee: {
        id: "emp-1",
        salaryType: "MONTHLY",
        basicSalary: 20000,
        medicalAllowance: 2000,
        transportationAllowance: 1000,
        currency: "PKR",
      },
    });

    expect(result.baseSalary).toBe(10000);
    expect(result.appliedRules).toContain("PRORATED_PARTIAL_PERIOD");
  });

  it("deducts absent days using eligible working-day denominator", () => {
    const result = payrollRuleEngine.calculate({
      snapshot: {
        employeeId: "emp-1",
        periodStart: new Date("2026-06-01"),
        periodEnd: new Date("2026-06-30"),
        workHours: 144,
        absentDays: 2,
        overtimeHours: 0,
        totalDays: 20,
        fullPeriodWorkingDays: 20,
        presentDays: 18,
        leaveDays: 0,
        unpaidLeaveDays: 0,
        holidayDays: 0,
        snapshotDate: new Date(),
      },
      employee: {
        id: "emp-1",
        salaryType: "MONTHLY",
        basicSalary: 20000,
        medicalAllowance: 0,
        transportationAllowance: 0,
        currency: "PKR",
      },
    });

    expect(result.absentDeduction).toBe(2000);
    expect(result.grossPay).toBe(18000);
  });

  it("includes house and other allowances in monthly gross", () => {
    const result = payrollRuleEngine.calculate({
      snapshot: {
        employeeId: "emp-1",
        periodStart: new Date("2026-06-01"),
        periodEnd: new Date("2026-06-30"),
        workHours: 160,
        absentDays: 0,
        overtimeHours: 0,
        totalDays: 20,
        fullPeriodWorkingDays: 20,
        presentDays: 20,
        leaveDays: 0,
        unpaidLeaveDays: 0,
        holidayDays: 0,
        snapshotDate: new Date(),
      },
      employee: {
        id: "emp-1",
        salaryType: "MONTHLY",
        basicSalary: 20000,
        medicalAllowance: 1000,
        transportationAllowance: 1000,
        houseAllowance: 3000,
        otherAllowances: 500,
        currency: "PKR",
      },
    });

    expect(result.houseAllowance).toBe(3000);
    expect(result.otherAllowances).toBe(500);
    expect(result.grossPay).toBe(25500);
  });
});

describe("isDateOnApprovedLeave", () => {
  it("matches inclusive leave ranges", () => {
    expect(
      isDateOnApprovedLeave("2026-06-11", [
        {
          startDate: new Date("2026-06-10T00:00:00.000Z"),
          endDate: new Date("2026-06-12T00:00:00.000Z"),
        },
      ]),
    ).toBe(true);
  });
});

describe("isDateOnUnpaidLeave", () => {
  it("matches unpaid leave ranges only", () => {
    expect(
      isDateOnUnpaidLeave("2026-06-11", [
        {
          startDate: new Date("2026-06-10T00:00:00.000Z"),
          endDate: new Date("2026-06-12T00:00:00.000Z"),
          isPaid: false,
        },
      ]),
    ).toBe(true);
    expect(
      isDateOnUnpaidLeave("2026-06-11", [
        {
          startDate: new Date("2026-06-10T00:00:00.000Z"),
          endDate: new Date("2026-06-12T00:00:00.000Z"),
          isPaid: true,
        },
      ]),
    ).toBe(false);
  });
});
