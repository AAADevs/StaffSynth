import nodemailer from "nodemailer";
import logger from "../common/logger";

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function capitalizeName(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  return raw
    .split(/\s+/)
    .map((part) =>
      part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part,
    )
    .join(" ");
}

function createTransporter() {
  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD,
    },
  });
}

function assertEmailConfigured() {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
    throw new Error("Email is not configured (EMAIL_USER / EMAIL_PASSWORD).");
  }
}

function formatMoney(amount: number, currency: string): string {
  return `${currency} ${Number(amount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export type SalarySlipEmailParams = {
  to: string;
  firstName?: string | null;
  lastName?: string | null;
  employeeCode: string;
  periodLabel: string;
  netSalary: number;
  currency: string;
  pdfBuffer: Buffer;
  pdfFileName: string;
};

export async function sendSalarySlipEmail(params: SalarySlipEmailParams) {
  assertEmailConfigured();

  const firstName = capitalizeName(params.firstName) || "there";
  const fullName = [capitalizeName(params.firstName), capitalizeName(params.lastName)]
    .filter(Boolean)
    .join(" ");
  const netPayLabel = formatMoney(params.netSalary, params.currency);
  const subject = `Your salary slip for ${params.periodLabel}`;
  const currentYear = new Date().getFullYear();

  const transporter = createTransporter();

  await transporter.sendMail({
    from: `"StaffSynth" <${process.env.EMAIL_USER}>`,
    to: params.to,
    subject,
    text: [
      `Hi ${firstName},`,
      "",
      `Your payroll for ${params.periodLabel} has been finalized and locked.`,
      `Net salary: ${netPayLabel}`,
      "",
      "Your salary slip PDF is attached to this email.",
      "You can also download it anytime from My Payroll in StaffSynth.",
    ].join("\n"),
    html: `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>${escapeHtml(subject)}</title>
        </head>
        <body style="margin:0; padding:0; background:#080d1f; font-family:Arial, Helvetica, sans-serif; color:#f9faff;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#080d1f; margin:0; padding:32px 12px;">
            <tr>
              <td align="center">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px; background:#0e162a; border:1px solid #263453; border-radius:18px; overflow:hidden;">
                  <tr>
                    <td style="padding:28px 32px; background:linear-gradient(135deg,#111c36 0%,#1a1232 100%); border-bottom:1px solid #263453;">
                      <div style="font-size:22px; line-height:28px; font-weight:700; color:#ffffff;">StaffSynth</div>
                      <div style="font-size:13px; line-height:20px; color:#c3c8d9; margin-top:4px;">Salary slip</div>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:34px 32px 28px;">
                      <h1 style="margin:0 0 14px; color:#f9faff; font-size:26px; line-height:34px; font-weight:700;">Hi ${escapeHtml(firstName)},</h1>
                      <p style="margin:0 0 22px; color:#c3c8d9; font-size:15px; line-height:24px;">
                        Your payroll for <strong style="color:#f9faff;">${escapeHtml(params.periodLabel)}</strong> has been
                        <strong style="color:#34d399;">locked</strong>. Your salary slip is attached as a PDF.
                      </p>
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px; background:#111c36; border:1px solid #263453; border-radius:12px;">
                        <tr>
                          <td style="padding:16px 18px;">
                            <div style="color:#8f98b3; font-size:12px; line-height:18px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">Employee</div>
                            <div style="color:#f9faff; font-size:15px; line-height:22px; margin-bottom:14px;">${escapeHtml(fullName || firstName)} (${escapeHtml(params.employeeCode)})</div>
                            <div style="color:#8f98b3; font-size:12px; line-height:18px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">Period</div>
                            <div style="color:#f9faff; font-size:15px; line-height:22px; margin-bottom:14px;">${escapeHtml(params.periodLabel)}</div>
                            <div style="color:#8f98b3; font-size:12px; line-height:18px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">Net salary</div>
                            <div style="color:#34d399; font-size:18px; line-height:26px; font-weight:700;">${escapeHtml(netPayLabel)}</div>
                          </td>
                        </tr>
                      </table>
                      <p style="margin:0; color:#c3c8d9; font-size:13px; line-height:20px;">
                        You can also download this slip anytime from <strong style="color:#f9faff;">My Payroll</strong> in StaffSynth.
                      </p>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:20px 32px; background:#0a1022; border-top:1px solid #263453;">
                      <p style="margin:0; color:#8f98b3; font-size:12px; line-height:18px;">
                        &copy; ${currentYear} StaffSynth. This message contains confidential payroll information.
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `,
    attachments: [
      {
        filename: params.pdfFileName,
        content: params.pdfBuffer,
        contentType: "application/pdf",
      },
    ],
  });
}

export function buildSalarySlipFileName(params: {
  employeeCode: string;
  periodStart: Date | string;
}): string {
  const safeCode = String(params.employeeCode || "employee").replace(
    /[^a-zA-Z0-9_-]/g,
    "_",
  );
  const start = new Date(params.periodStart);
  const ym = Number.isNaN(start.getTime())
    ? "period"
    : `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, "0")}`;
  return `salary-slip-${safeCode}-${ym}.pdf`;
}

export function buildPayrollPeriodLabel(
  periodStart: Date | string,
  periodEnd: Date | string,
): string {
  const start = new Date(periodStart);
  const end = new Date(periodEnd);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return "this payroll period";
  }
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return `${fmt(start)} – ${fmt(end)}`;
}

/** Run async work with a simple concurrency limit. */
export async function mapWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  const limit = Math.max(1, concurrency);
  let index = 0;

  async function runNext(): Promise<void> {
    const current = index++;
    if (current >= items.length) return;
    try {
      await worker(items[current]);
    } catch (error) {
      logger.error("Payroll email worker failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    await runNext();
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => runNext()),
  );
}
