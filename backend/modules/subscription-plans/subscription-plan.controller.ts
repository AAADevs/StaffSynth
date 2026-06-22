import { Request, Response, NextFunction } from "express";
import { subscriptionPlanService } from "./subscription-plan.service";

export class SubscriptionPlanController {
  async getAll(req: Request, res: Response, next: NextFunction) {
    try {
      const activeOnly = req.query.active === "true";
      res.json(await subscriptionPlanService.findAll(activeOnly));
    } catch (error) {
      next(error);
    }
  }

  async getDefault(req: Request, res: Response, next: NextFunction) {
    try {
      const plan = await subscriptionPlanService.findDefault();
      if (!plan) return res.status(404).json({ error: "No default plan found" });
      res.json(plan);
    } catch (error) {
      next(error);
    }
  }

  async getBySlug(req: Request, res: Response, next: NextFunction) {
    try {
      const plan = await subscriptionPlanService.findBySlug(
        String(req.params.slug),
      );
      if (!plan) return res.status(404).json({ error: "Plan not found" });
      res.json(plan);
    } catch (error) {
      next(error);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const plan = await subscriptionPlanService.findById(String(req.params.id));
      if (!plan) return res.status(404).json({ error: "Plan not found" });
      res.json(plan);
    } catch (error) {
      next(error);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const plan = await subscriptionPlanService.create(req.body);
      res.status(201).json(plan);
    } catch (error) {
      next(error);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const plan = await subscriptionPlanService.update(
        String(req.params.id),
        req.body,
      );
      if (!plan) return res.status(404).json({ error: "Plan not found" });
      res.json(plan);
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const deleted = await subscriptionPlanService.delete(String(req.params.id));
      if (!deleted) return res.status(404).json({ error: "Plan not found" });
      res.json({ message: "Subscription plan deleted successfully" });
    } catch (error) {
      next(error);
    }
  }

  async initialize(_req: Request, res: Response, next: NextFunction) {
    try {
      await subscriptionPlanService.initializeDefaultPlans();
      res.json({ message: "Default subscription plans initialized successfully" });
    } catch (error) {
      next(error);
    }
  }
}
