import { Request, Response } from "express";
import { invitationService } from "./service";
import { createInvitationSchema, acceptInvitationSchema } from "./validations";
import { EmailService } from "../../services/email-service";

const emailService = new EmailService();

export class InvitationController {
  async create(req: any, res: Response) {
    try {
      const data = createInvitationSchema.parse(req.body);
      const invitedBy = req.user?.id || req.body.invitedBy;
      
      if (!invitedBy) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const invitation = await invitationService.create(data, invitedBy);

      // Send invitation email
      let emailSent = false;
      let emailError: string | undefined;
      
      try {
        const inviterName = req.user
          ? `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim()
          : undefined;
        const emailResult = await emailService.sendInvitationEmail(
          invitation.email,
          "there",
          "",
          invitation.token,
          inviterName && inviterName.length > 0 ? inviterName : undefined
        );
        emailSent = emailResult.success;
        if (!emailResult.success) {
          emailError = emailResult.error;
        }
      } catch (err: any) {
        console.error("[InvitationController] Failed to send invitation email:", err.message);
        emailError = err.message;
      }

      // Return invitation with email status
      res.status(201).json({
        ...invitation,
        emailSent,
        emailError,
      });
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message || "Failed to create invitation" });
    }
  }

  async getByToken(req: Request, res: Response) {
    try {
      const { token } = req.params;
      const invitation = await invitationService.findByToken(token);
      if (!invitation) {
        return res.status(404).json({ error: "Invalid or expired invitation" });
      }
      res.json(invitation);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch invitation" });
    }
  }

  async getByCompany(req: Request, res: Response) {
    try {
      const { companyId } = req.params;
      const status = req.query.status as string | undefined;
      const invitations = await invitationService.findByCompanyId(companyId, status);
      res.json(invitations);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch invitations" });
    }
  }

  async accept(req: Request, res: Response) {
    try {
      const { token } = req.params;
      const data = acceptInvitationSchema.parse(req.body);
      const result = await invitationService.accept(token, data);
      res.json(result);
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message || "Failed to accept invitation" });
    }
  }

  async cancel(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const cancelled = await invitationService.cancel(id);
      if (!cancelled) {
        return res.status(404).json({ error: "Invitation not found or cannot be cancelled" });
      }
      res.json({ message: "Invitation cancelled successfully" });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to cancel invitation" });
    }
  }
}

export const invitationController = new InvitationController();

