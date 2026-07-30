import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const sendMail = vi.fn().mockResolvedValue({ messageId: "test" });

vi.mock("nodemailer", () => ({
  default: {
    createTransport: () => ({ sendMail }),
  },
}));

describe("payroll salary slip email", () => {
  const originalUser = process.env.EMAIL_USER;
  const originalPass = process.env.EMAIL_PASSWORD;

  beforeEach(() => {
    sendMail.mockClear();
    process.env.EMAIL_USER = "noreply@staffsynth.test";
    process.env.EMAIL_PASSWORD = "secret";
  });

  afterEach(() => {
    process.env.EMAIL_USER = originalUser;
    process.env.EMAIL_PASSWORD = originalPass;
    vi.resetModules();
  });

  it("sends salary slip email with PDF attachment", async () => {
    const { sendSalarySlipEmail } = await import(
      "../../src/services/payroll-email.service"
    );

    const pdfBuffer = Buffer.from("%PDF-1.4 test");
    await sendSalarySlipEmail({
      to: "employee@example.com",
      firstName: "ghaniya",
      lastName: "khan",
      employeeCode: "EMP001",
      periodLabel: "Jul 1, 2026 – Jul 31, 2026",
      netSalary: 85000.5,
      currency: "PKR",
      pdfBuffer,
      pdfFileName: "salary-slip-EMP001-2026-07.pdf",
    });

    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe("employee@example.com");
    expect(mail.subject).toMatch(/salary slip/i);
    expect(mail.text).toContain("Ghaniya");
    expect(mail.html).toContain("Ghaniya");
    expect(mail.html).toContain("PKR");
    expect(mail.attachments).toHaveLength(1);
    expect(mail.attachments[0].filename).toBe("salary-slip-EMP001-2026-07.pdf");
    expect(mail.attachments[0].contentType).toBe("application/pdf");
    expect(Buffer.isBuffer(mail.attachments[0].content)).toBe(true);
  });

  it("builds safe PDF filenames and period labels", async () => {
    const { buildSalarySlipFileName, buildPayrollPeriodLabel } = await import(
      "../../src/services/payroll-email.service"
    );

    expect(
      buildSalarySlipFileName({
        employeeCode: "EMP/001",
        periodStart: "2026-07-01T00:00:00.000Z",
      }),
    ).toBe("salary-slip-EMP_001-2026-07.pdf");

    expect(
      buildPayrollPeriodLabel(
        "2026-07-01T00:00:00.000Z",
        "2026-07-31T00:00:00.000Z",
      ),
    ).toMatch(/Jul/);
  });
});
