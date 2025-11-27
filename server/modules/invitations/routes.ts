import { Express } from "express";
import { invitationController } from "./controller";
import { isAuthenticated } from "../../auth";

export function registerInvitationRoutes(app: Express) {
  // Public route for accepting invitations
  app.get("/api/invitations/:token", (req, res) => invitationController.getByToken(req, res));
  app.post("/api/invitations/:token/accept", (req, res) => invitationController.accept(req, res));

  // Authenticated routes
  app.post("/api/invitations", isAuthenticated, (req, res) => invitationController.create(req, res));
  app.get("/api/invitations/company/:companyId", isAuthenticated, (req, res) => invitationController.getByCompany(req, res));
  app.post("/api/invitations/:id/cancel", isAuthenticated, (req, res) => invitationController.cancel(req, res));
}

