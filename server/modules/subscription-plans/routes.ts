import { Express } from "express";
import { subscriptionPlanController } from "./controller";
import { isAuthenticated } from "../../auth";

export function registerSubscriptionPlanRoutes(app: Express) {
  // Public routes (for pricing page)
  app.get("/api/subscription-plans", (req, res) => subscriptionPlanController.getAll(req, res));
  app.get("/api/subscription-plans/:id", (req, res) => subscriptionPlanController.getById(req, res));
  app.get("/api/subscription-plans/slug/:slug", (req, res) => subscriptionPlanController.getBySlug(req, res));
  app.get("/api/subscription-plans/default", (req, res) => subscriptionPlanController.getDefault(req, res));

  // Admin routes (require authentication)
  app.post("/api/subscription-plans", isAuthenticated, (req, res) => subscriptionPlanController.create(req, res));
  app.patch("/api/subscription-plans/:id", isAuthenticated, (req, res) => subscriptionPlanController.update(req, res));
  app.delete("/api/subscription-plans/:id", isAuthenticated, (req, res) => subscriptionPlanController.delete(req, res));
  app.post("/api/subscription-plans/initialize", isAuthenticated, (req, res) => subscriptionPlanController.initialize(req, res));
}

