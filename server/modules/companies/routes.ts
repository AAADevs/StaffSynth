import { Express } from "express";
import { companyController } from "./controller";
import { isAuthenticated } from "../../auth";

export function registerCompanyRoutes(app: Express) {
  // All routes require authentication
  app.post("/api/companies", isAuthenticated, (req, res) => companyController.create(req, res));
  app.get("/api/companies/:id", isAuthenticated, (req, res) => companyController.getById(req, res));
  app.get("/api/companies/slug/:slug", isAuthenticated, (req, res) => companyController.getBySlug(req, res));
  app.get("/api/companies/owner/:ownerId", isAuthenticated, (req, res) => companyController.getByOwner(req, res));
  app.patch("/api/companies/:id", isAuthenticated, (req, res) => companyController.update(req, res));
  app.delete("/api/companies/:id", isAuthenticated, (req, res) => companyController.delete(req, res));
}

