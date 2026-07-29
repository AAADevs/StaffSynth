import nodemailer from "nodemailer";

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

type OtpEmailKind = "sign_in" | "sign_up" | "password_reset";

function createTransporter() {
  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD,
    },
  });
}

export async function sendOtpEmail(params: {
  to: string;
  firstName?: string | null;
  code: string;
  kind: OtpEmailKind;
}) {
  const { to, firstName, code, kind } = params;
  const safeName = escapeHtml(firstName || "there");
  const safeCode = escapeHtml(code);
  const currentYear = new Date().getFullYear();

  const isReset = kind === "password_reset";
  const isSignUp = kind === "sign_up";
  const subject = isReset
    ? "Your StaffSynth password reset code"
    : isSignUp
      ? "Verify your StaffSynth account"
      : "Your StaffSynth sign-in code";
  const title = isReset ? "Password reset" : isSignUp ? "Account verification" : "Sign-in verification";
  const intro = isReset
    ? "Use the code below to reset your StaffSynth password. All other sessions will be signed out after a successful reset."
    : isSignUp
      ? "Use the code below to verify your email and finish creating your StaffSynth account."
      : "Use the code below to finish signing in to your StaffSynth workspace.";

  const transporter = createTransporter();

  await transporter.sendMail({
    from: `"StaffSynth" <${process.env.EMAIL_USER}>`,
    to,
    subject,
    text: [
      `Hi ${firstName || "there"},`,
      "",
      intro,
      "",
      `Your verification code: ${code}`,
      "",
      "This code expires in 10 minutes.",
      "If you did not request this, you can ignore this email.",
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
                      <div style="font-size:13px; line-height:20px; color:#c3c8d9; margin-top:4px;">${escapeHtml(title)}</div>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:34px 32px 28px;">
                      <h1 style="margin:0 0 14px; color:#f9faff; font-size:26px; line-height:34px; font-weight:700;">Hi ${safeName},</h1>
                      <p style="margin:0 0 22px; color:#c3c8d9; font-size:15px; line-height:24px;">${escapeHtml(intro)}</p>
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px; background:#111c36; border:1px solid #263453; border-radius:12px;">
                        <tr>
                          <td align="center" style="padding:22px 18px;">
                            <div style="color:#8f98b3; font-size:12px; line-height:18px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:10px;">Verification code</div>
                            <div style="color:#f9faff; font-size:36px; line-height:42px; font-weight:700; letter-spacing:0.28em;">${safeCode}</div>
                          </td>
                        </tr>
                      </table>
                      <p style="margin:0; color:#c3c8d9; font-size:13px; line-height:20px;">
                        This code expires in <strong style="color:#f9faff;">10 minutes</strong>. If you did not request this, you can safely ignore this email.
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
