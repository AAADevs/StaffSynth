// Email service for sending invitations and notifications
import crypto from "crypto";
import nodemailer from "nodemailer";

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export class EmailService {
  private smtpHost: string;
  private smtpPort: number;
  private smtpUser: string;
  private smtpPassword: string;
  private smtpFrom: string;
  private baseUrl: string;
  private transporter: nodemailer.Transporter | null = null;

  constructor() {
    this.smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
    this.smtpPort = parseInt(process.env.SMTP_PORT || "587", 10);
    this.smtpUser = process.env.SMTP_USER || "";
    this.smtpPassword = process.env.SMTP_PASSWORD || "";
    this.smtpFrom = process.env.SMTP_FROM || process.env.SMTP_USER || "noreply@staffsynth.com";
    this.baseUrl = process.env.BASE_URL || process.env.APP_URL || "http://localhost:3000";

    // Initialize nodemailer transporter if SMTP credentials are provided
    if (this.smtpUser && this.smtpPassword) {
      this.transporter = nodemailer.createTransport({
        host: this.smtpHost,
        port: this.smtpPort,
        secure: this.smtpPort === 465, // true for 465, false for other ports
        auth: {
          user: this.smtpUser,
          pass: this.smtpPassword,
        },
      });
      console.log(`Email service initialized with SMTP: ${this.smtpHost}:${this.smtpPort}`);
    } else {
      console.log("Email service initialized in development mode (SMTP not configured - emails will be logged only)");
    }
  }

  /**
   * Send email using SMTP via nodemailer
   */
  async sendEmail(options: EmailOptions): Promise<void> {
    // Always log the email for debugging
    console.log("=".repeat(60));
    console.log("EMAIL");
    console.log("=".repeat(60));
    console.log(`To: ${options.to}`);
    console.log(`Subject: ${options.subject}`);
    console.log(`From: ${this.smtpFrom}`);
    console.log("-".repeat(60));

    // If SMTP is not configured, just log and return
    if (!this.transporter) {
      console.log("EMAIL (Development Mode - SMTP not configured - Not Actually Sent)");
      console.log("HTML Content:");
      console.log(options.html);
      if (options.text) {
        console.log("-".repeat(60));
        console.log("Text Content:");
        console.log(options.text);
      }
      console.log("=".repeat(60));
      console.log("To enable email sending, configure SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASSWORD in your .env file");
      return;
    }

    // Send email using nodemailer
    try {
      const mailOptions = {
        from: this.smtpFrom,
        to: options.to,
        subject: options.subject,
        html: options.html,
        text: options.text || options.html.replace(/<[^>]*>/g, ""), // Strip HTML tags for text version
      };

      const info = await this.transporter.sendMail(mailOptions);
      console.log(`✓ Email sent successfully to ${options.to}`);
      console.log(`  Message ID: ${info.messageId}`);
      console.log("=".repeat(60));
    } catch (error: any) {
      console.error("=".repeat(60));
      console.error("✗ Error sending email:", error.message);
      console.error("=".repeat(60));
      throw new Error(`Failed to send email: ${error.message}`);
    }
  }

  /**
   * Send invitation email to new user
   */
  async sendInvitationEmail(
    email: string,
    firstName: string,
    lastName: string,
    invitationToken: string,
    inviterName?: string
  ): Promise<void> {
    const invitationUrl = `${this.baseUrl}/?invite=${invitationToken}`;
    
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Invitation to Join StaffSynth</title>
        </head>
        <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: linear-gradient(135deg, #1e3a5f 0%, #3b82f6 100%); padding: 30px; text-align: center; border-radius: 8px 8px 0 0;">
            <h1 style="color: white; margin: 0;">StaffSynth</h1>
          </div>
          <div style="background: #ffffff; padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
            <h2 style="color: #1e3a5f; margin-top: 0;">You've been invited!</h2>
            <p>Hello ${firstName} ${lastName},</p>
            ${inviterName ? `<p><strong>${inviterName}</strong> has invited you to join their company on StaffSynth.</p>` : '<p>You have been invited to join our company on StaffSynth.</p>'}
            <p>StaffSynth is a comprehensive HR and attendance management system that will help you manage your work schedule, track attendance, and more.</p>
            <p><strong>Click the button below to create your account and join the team!</strong></p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${invitationUrl}" 
                 style="display: inline-block; background: #3b82f6; color: white; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 16px;">
                Create Account & Join
              </a>
            </div>
            <p style="font-size: 12px; color: #6b7280; margin-top: 30px;">
              Or copy and paste this link into your browser:<br>
              <a href="${invitationUrl}" style="color: #3b82f6; word-break: break-all;">${invitationUrl}</a>
            </p>
            <p style="font-size: 12px; color: #6b7280; margin-top: 20px;">
              This invitation link will expire in 7 days. Click the button above to create your account and set up your password. If you didn't expect this invitation, you can safely ignore this email.
            </p>
          </div>
          <div style="text-align: center; margin-top: 20px; color: #6b7280; font-size: 12px;">
            <p>© ${new Date().getFullYear()} StaffSynth. All rights reserved.</p>
          </div>
        </body>
      </html>
    `;

    const text = `
Hello ${firstName} ${lastName},

${inviterName ? `${inviterName} has invited you to join their company on StaffSynth.` : 'You have been invited to join our company on StaffSynth.'}

StaffSynth is a comprehensive HR and attendance management system.

Accept your invitation by clicking this link:
${invitationUrl}

This invitation link will expire in 7 days.

If you didn't expect this invitation, you can safely ignore this email.

© ${new Date().getFullYear()} StaffSynth. All rights reserved.
    `;

    await this.sendEmail({
      to: email,
      subject: "Invitation to Join StaffSynth",
      html,
      text,
    });
  }

  /**
   * Generate a secure invitation token
   */
  static generateInvitationToken(): string {
    return crypto.randomBytes(32).toString("hex");
  }
}

export const emailService = new EmailService();

