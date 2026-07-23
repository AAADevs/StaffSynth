import { describe, it, expect } from "vitest";
import {
  buildBankPaymentCsv,
  hasBankPaymentDetails,
} from "../../src/payroll/bank-payment-export.util";

describe("bank payment export", () => {
  it("detects missing bank details", () => {
    expect(hasBankPaymentDetails({ iban: "PK00", accountNumber: null })).toBe(true);
    expect(hasBankPaymentDetails({ iban: "  ", accountNumber: null })).toBe(false);
    expect(hasBankPaymentDetails({ iban: null, accountNumber: "123" })).toBe(true);
  });

  it("builds csv with escaped values", () => {
    const csv = buildBankPaymentCsv([
      {
        employeeCode: "E1",
        employeeName: 'Ali, "Khan"',
        accountTitle: "Ali Khan",
        bankName: "HBL",
        accountNumber: "123",
        iban: "PK00HBL",
        bankBranchName: "Main",
        amount: 1500.5,
        currency: "PKR",
        periodStart: "2026-06-01",
        periodEnd: "2026-06-30",
        missingBankDetails: false,
      },
    ]);

    expect(csv).toContain("Employee ID");
    expect(csv).toContain('"Ali, ""Khan"""');
    expect(csv).toContain("1500.50");
    expect(csv).toContain("NO");
  });
});
