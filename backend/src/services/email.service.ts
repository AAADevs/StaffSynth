// src/services/email.service.ts
import nodemailer from 'nodemailer';

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatRoleName(value: unknown) {
  return String(value ?? "User")
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export const sendInviteEmail = async (newUser:any, invite:any) => {
  const transporter = nodemailer.createTransport({
    service: 'gmail', // or use host/port for SMTP
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD }
  });

  const firstName = escapeHtml(newUser.firstName || "there");
  const setupUrl = String(invite.setupUrl || "");
  const escapedSetupUrl = escapeHtml(setupUrl);
  const roleNameText = String(invite.roleName || newUser.customRole?.name || formatRoleName(newUser.role));
  const roleDescriptionText = invite.roleDescription ? String(invite.roleDescription) : "";
  const roleName = escapeHtml(roleNameText);
  const roleDescription = escapeHtml(roleDescriptionText);
  const currentYear = new Date().getFullYear();

   const mailOptions = {
    from: `"StaffSynth" <${process.env.EMAIL_USER}>`,
    to: newUser.email,
    subject: "Your StaffSynth workspace invitation",
    text: [
      `Welcome, ${newUser.firstName || "there"}!`,
      "",
      "You have been added to your company workspace, or your workspace access has been updated.",
      `Your StaffSynth role: ${roleNameText}`,
      ...(roleDescriptionText ? [`Role details: ${roleDescriptionText}`] : []),
      "Use the link below to open StaffSynth and set up your password:",
      setupUrl,
      "",
      "This link expires in 48 hours.",
      "If you were not expecting this email, you can ignore it.",
    ].join("\n"),
    html: `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>StaffSynth Invitation</title>
        </head>
        <body style="margin:0; padding:0; background:#080d1f; font-family:Arial, Helvetica, sans-serif; color:#f9faff;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#080d1f; margin:0; padding:32px 12px;">
            <tr>
              <td align="center">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px; background:#0e162a; border:1px solid #263453; border-radius:18px; overflow:hidden;">
                  <tr>
                    <td style="padding:28px 32px; background:linear-gradient(135deg,#111c36 0%,#1a1232 100%); border-bottom:1px solid #263453;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td>
                            <div style="font-size:22px; line-height:28px; font-weight:700; color:#ffffff;">StaffSynth</div>
                            <div style="font-size:13px; line-height:20px; color:#c3c8d9; margin-top:4px;">Workspace access notification</div>
                          </td>
                          <td align="right" style="font-size:12px; color:#b24cff; font-weight:700; text-transform:uppercase; letter-spacing:0.08em;">
                            Invitation
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding:34px 32px 28px;">
                      <h1 style="margin:0 0 14px; color:#f9faff; font-size:30px; line-height:38px; font-weight:700;">Welcome, ${firstName}!</h1>
                      <p style="margin:0 0 18px; color:#c3c8d9; font-size:15px; line-height:24px;">
                        You have been added to your company workspace, or your StaffSynth access has been updated.
                      </p>
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px; background:#111c36; border:1px solid #263453; border-radius:12px;">
                        <tr>
                          <td style="padding:16px 18px;">
                            <div style="color:#8f98b3; font-size:12px; line-height:18px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">Assigned Role</div>
                            <div style="color:#f9faff; font-size:18px; line-height:26px; font-weight:700;">${roleName}</div>
                            ${
                              roleDescription
                                ? `<div style="color:#c3c8d9; font-size:13px; line-height:20px; margin-top:6px;">${roleDescription}</div>`
                                : ""
                            }
                          </td>
                        </tr>
                      </table>
                      <p style="margin:0 0 28px; color:#c3c8d9; font-size:15px; line-height:24px;">
                        Click the button below to open StaffSynth, review your access, and set up your password if needed.
                      </p>

                      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 28px;">
                        <tr>
                          <td bgcolor="#7c3aed" style="border-radius:10px;">
                            <a href="${escapedSetupUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block; padding:14px 24px; color:#ffffff; background:#7c3aed; border-radius:10px; font-size:15px; line-height:20px; font-weight:700; text-decoration:none;">
                              Open StaffSynth
                            </a>
                          </td>
                        </tr>
                      </table>

                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#080d1f; border:1px solid #263453; border-radius:12px;">
                        <tr>
                          <td style="padding:16px 18px;">
                            <div style="color:#f9faff; font-size:14px; line-height:20px; font-weight:700; margin-bottom:6px;">Button not working?</div>
                            <div style="color:#c3c8d9; font-size:13px; line-height:20px;">
                              Copy and paste this secure link into your browser:
                              <br />
                              <a href="${escapedSetupUrl}" target="_blank" rel="noopener noreferrer" style="color:#b24cff; word-break:break-all; text-decoration:underline;">${escapedSetupUrl}</a>
                            </div>
                          </td>
                        </tr>
                      </table>

                      <p style="margin:22px 0 0; color:#c3c8d9; font-size:13px; line-height:20px;">
                        This link expires in <strong style="color:#f9faff;">48 hours</strong>. If you were not expecting this email, you can safely ignore it.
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
  };

 await transporter.sendMail(mailOptions);
};
