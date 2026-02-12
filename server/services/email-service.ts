// Email service for sending invitations and notifications
import crypto from "crypto";
import nodemailer from "nodemailer";

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface EmailSendResult {
  success: boolean;
  messageId?: string;
  error?: string;
  mode: "smtp" | "development";
}

export class EmailService {
  private smtpHost: string;
  private smtpPort: number;
  private smtpUser: string;
  private smtpPassword: string;
  private smtpFrom: string;
  private baseUrl: string;
  private transporter: nodemailer.Transporter | null = null;
  private isConfigured: boolean = false;

  constructor() {
    this.smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
    this.smtpPort = parseInt(process.env.SMTP_PORT || "587", 10);
    this.smtpUser = process.env.SMTP_USER || "";
    this.smtpPassword = process.env.SMTP_PASSWORD || "";
    this.smtpFrom = process.env.SMTP_FROM || process.env.SMTP_USER || "noreply@staffsynth.com";
    this.baseUrl = process.env.BASE_URL || process.env.APP_URL || process.env.FRONTEND_URL || "http://localhost:3000";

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
        // Connection pool for better performance
        pool: true,
        maxConnections: 5,
        maxMessages: 100,
        // Timeout settings
        connectionTimeout: 10000, // 10 seconds
        greetingTimeout: 10000,
        socketTimeout: 30000, // 30 seconds for actual sending
      });
      this.isConfigured = true;
      console.log(`[EmailService] Initialized with SMTP: ${this.smtpHost}:${this.smtpPort} (from: ${this.smtpFrom})`);
      
      // Verify SMTP connection on startup
      this.verifyConnection().catch(err => {
        console.warn(`[EmailService] SMTP verification warning: ${err.message}`);
      });
    } else {
      console.log("[EmailService] Running in development mode (SMTP not configured - emails will be logged only)");
      console.log("[EmailService] To enable email sending, set SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASSWORD");
    }
  }

  /**
   * Check if SMTP is properly configured
   */
  isSmtpConfigured(): boolean {
    return this.isConfigured;
  }

  /**
   * Get SMTP configuration status (safe for API)
   */
  getConfigStatus(): { configured: boolean; host: string; port: number; from: string } {
    return {
      configured: this.isConfigured,
      host: this.smtpHost,
      port: this.smtpPort,
      from: this.smtpFrom,
    };
  }

  /**
   * Verify SMTP connection
   */
  async verifyConnection(): Promise<{ success: boolean; error?: string }> {
    if (!this.transporter) {
      return { success: false, error: "SMTP not configured" };
    }
    
    try {
      await this.transporter.verify();
      console.log("[EmailService] SMTP connection verified successfully");
      return { success: true };
    } catch (error: any) {
      console.error("[EmailService] SMTP verification failed:", error.message);
      return { success: false, error: error.message };
    }
  }

  /**
   * Send email using SMTP via nodemailer with retry capability
   */
  async sendEmail(options: EmailOptions, retries: number = 2): Promise<EmailSendResult> {
    const timestamp = new Date().toISOString();
    
    // Log email attempt
    console.log(`[EmailService] [${timestamp}] Sending email to: ${options.to}, subject: "${options.subject}"`);

    // If SMTP is not configured, log and return success (development mode)
    if (!this.transporter) {
      console.log("[EmailService] Development mode - email logged but not sent:");
      console.log(`  To: ${options.to}`);
      console.log(`  Subject: ${options.subject}`);
      console.log(`  From: ${this.smtpFrom}`);
      if (process.env.NODE_ENV === "development") {
        console.log(`  HTML Preview: ${options.html.substring(0, 200)}...`);
      }
      console.log("[EmailService] To enable actual email sending, configure SMTP environment variables");
      return { success: true, mode: "development" };
    }

    // Send email using nodemailer with retry logic
    let lastError: Error | null = null;
    
    for (let attempt = 1; attempt <= retries + 1; attempt++) {
      try {
        const mailOptions = {
          from: this.smtpFrom,
          to: options.to,
          subject: options.subject,
          html: options.html,
          text: options.text || options.html.replace(/<[^>]*>/g, ""), // Strip HTML tags for text version
        };

        const info = await this.transporter.sendMail(mailOptions);
        
        console.log(`[EmailService] ✓ Email sent successfully to ${options.to} (attempt ${attempt})`);
        console.log(`[EmailService]   Message ID: ${info.messageId}`);
        
        return { 
          success: true, 
          messageId: info.messageId,
          mode: "smtp" 
        };
      } catch (error: any) {
        lastError = error;
        console.error(`[EmailService] ✗ Email send failed (attempt ${attempt}/${retries + 1}):`, error.message);
        
        // Don't retry for certain errors
        if (error.code === 'EAUTH' || error.code === 'EINVAL') {
          console.error("[EmailService] Non-retryable error - check SMTP credentials");
          break;
        }
        
        // Wait before retry (exponential backoff)
        if (attempt <= retries) {
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000);
          console.log(`[EmailService] Retrying in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    // All retries exhausted
    const errorMessage = lastError?.message || "Unknown email error";
    console.error(`[EmailService] ✗ All email attempts failed for ${options.to}: ${errorMessage}`);
    
    return { 
      success: false, 
      error: errorMessage,
      mode: "smtp" 
    };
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
  ): Promise<EmailSendResult> {
    // Ensure base URL is properly set for production
    const baseUrl = this.baseUrl.replace(/\/$/, '');
    const invitationUrl = `${baseUrl}/accept-invitation?token=${invitationToken}`;
    
    console.log(`[EmailService] Preparing invitation email for ${email}`);
    console.log(`[EmailService] Invitation URL: ${invitationUrl}`);
    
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

    const result = await this.sendEmail({
      to: email,
      subject: "Invitation to Join StaffSynth",
      html,
      text,
    });
    
    if (result.success) {
      console.log(`[EmailService] Invitation email sent successfully to ${email}`);
    } else {
      console.error(`[EmailService] Failed to send invitation email to ${email}: ${result.error}`);
    }
    
    return result;
  }

  /**
   * Generate a secure invitation token
   */
  static generateInvitationToken(): string {
    return crypto.randomBytes(32).toString("hex");
  }
}

export const emailService = new EmailService();

