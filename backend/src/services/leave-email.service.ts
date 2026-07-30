import nodemailer from "nodemailer";

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

export type LeaveApprovedEmailParams = {
  to: string;
  firstName?: string | null;
  leaveTypeName: string;
  startDateLabel: string;
  endDateLabel: string;
  totalDays: number | string;
  approvalComment?: string | null;
};

export async function sendLeaveApprovedEmail(params: LeaveApprovedEmailParams) {
  const {
    to,
    firstName,
    leaveTypeName,
    startDateLabel,
    endDateLabel,
    totalDays,
    approvalComment,
  } = params;

  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
    throw new Error("Email is not configured (EMAIL_USER / EMAIL_PASSWORD).");
  }

  const safeName = escapeHtml(firstName || "there");
  const safeLeaveType = escapeHtml(leaveTypeName);
  const safeStart = escapeHtml(startDateLabel);
  const safeEnd = escapeHtml(endDateLabel);
  const safeDays = escapeHtml(totalDays);
  const safeComment = approvalComment?.trim()
    ? escapeHtml(approvalComment.trim())
    : "";
  const currentYear = new Date().getFullYear();
  const subject = "Your leave request has been approved";

  const transporter = createTransporter();

  await transporter.sendMail({
    from: `"StaffSynth" <${process.env.EMAIL_USER}>`,
    to,
    subject,
    text: [
      `Hi ${firstName || "there"},`,
      "",
      "Your leave request has been approved.",
      "",
      `Leave type: ${leaveTypeName}`,
      `Dates: ${startDateLabel} to ${endDateLabel}`,
      `Total days: ${totalDays}`,
      ...(approvalComment?.trim()
        ? ["", `Comment: ${approvalComment.trim()}`]
        : []),
      "",
      "You can review this request in StaffSynth under My Leaves.",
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
                      <div style="font-size:13px; line-height:20px; color:#c3c8d9; margin-top:4px;">Leave approval</div>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:34px 32px 28px;">
                      <h1 style="margin:0 0 14px; color:#f9faff; font-size:26px; line-height:34px; font-weight:700;">Hi ${safeName},</h1>
                      <p style="margin:0 0 22px; color:#c3c8d9; font-size:15px; line-height:24px;">
                        Your leave request has been <strong style="color:#34d399;">approved</strong>.
                      </p>
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px; background:#111c36; border:1px solid #263453; border-radius:12px;">
                        <tr>
                          <td style="padding:16px 18px;">
                            <div style="color:#8f98b3; font-size:12px; line-height:18px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">Leave type</div>
                            <div style="color:#f9faff; font-size:18px; line-height:26px; font-weight:700; margin-bottom:14px;">${safeLeaveType}</div>
                            <div style="color:#8f98b3; font-size:12px; line-height:18px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">Dates</div>
                            <div style="color:#f9faff; font-size:15px; line-height:22px; margin-bottom:14px;">${safeStart} &ndash; ${safeEnd}</div>
                            <div style="color:#8f98b3; font-size:12px; line-height:18px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">Total days</div>
                            <div style="color:#f9faff; font-size:15px; line-height:22px;">${safeDays}</div>
                          </td>
                        </tr>
                      </table>
                      ${
                        safeComment
                          ? `<p style="margin:0 0 18px; color:#c3c8d9; font-size:14px; line-height:22px;"><strong style="color:#f9faff;">Comment:</strong> ${safeComment}</p>`
                          : ""
                      }
                      <p style="margin:0; color:#c3c8d9; font-size:13px; line-height:20px;">
                        You can review this request in StaffSynth under <strong style="color:#f9faff;">My Leaves</strong>.
                      </p>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:20px 32px; background:#0a1022; border-top:1px solid #263453;">
                      <p style="margin:0; color:#8f98b3; font-size:12px; line-height:18px;">
                        &copy; ${currentYear} StaffSynth. This is an automated message from your workspace.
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
  });
}
