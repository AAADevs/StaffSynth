import { Express } from "express";
import { subscriptionController } from "./controller";
import { isAuthenticated } from "../../auth";

export function registerSubscriptionRoutes(app: Express) {
  // All routes require authentication
  app.post("/api/subscriptions", isAuthenticated, (req, res) => subscriptionController.create(req, res));
  app.get("/api/subscriptions/company/:companyId", isAuthenticated, (req, res) => subscriptionController.getByCompany(req, res));
  app.get("/api/subscriptions/company/:companyId/all", isAuthenticated, (req, res) => subscriptionController.getAllByCompany(req, res));
  app.get("/api/subscriptions/company/:companyId/status", isAuthenticated, (req, res) => subscriptionController.getStatus(req, res));
  app.patch("/api/subscriptions/:id", isAuthenticated, (req, res) => subscriptionController.update(req, res));
  app.post("/api/subscriptions/:id/cancel", isAuthenticated, (req, res) => subscriptionController.cancel(req, res));
}

