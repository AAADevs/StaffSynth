import { Request, Response } from "express";
import { subscriptionPlanService } from "./service";
import { createSubscriptionPlanSchema, updateSubscriptionPlanSchema } from "./validations";

export class SubscriptionPlanController {
  async create(req: Request, res: Response) {
    try {
      const data = createSubscriptionPlanSchema.parse(req.body);
      const plan = await subscriptionPlanService.create(data);
      res.status(201).json(plan);
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message || "Failed to create subscription plan" });
    }
  }

  async getAll(req: Request, res: Response) {
    try {
      const activeOnly = req.query.active === 'true';
      const plans = await subscriptionPlanService.findAll(activeOnly);
      res.json(plans);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch subscription plans" });
    }
  }

  async getById(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const plan = await subscriptionPlanService.findById(id);
      if (!plan) {
        return res.status(404).json({ error: "Subscription plan not found" });
      }
      res.json(plan);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch subscription plan" });
    }
  }

  async getBySlug(req: Request, res: Response) {
    try {
      const { slug } = req.params;
      const plan = await subscriptionPlanService.findBySlug(slug);
      if (!plan) {
        return res.status(404).json({ error: "Subscription plan not found" });
      }
      res.json(plan);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch subscription plan" });
    }
  }

  async getDefault(req: Request, res: Response) {
    try {
      const plan = await subscriptionPlanService.findDefault();
      if (!plan) {
        return res.status(404).json({ error: "No default subscription plan found" });
      }
      res.json(plan);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch default subscription plan" });
    }
  }

  async update(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const data = updateSubscriptionPlanSchema.parse(req.body);
      const plan = await subscriptionPlanService.update(id, data);
      if (!plan) {
        return res.status(404).json({ error: "Subscription plan not found" });
      }
      res.json(plan);
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message || "Failed to update subscription plan" });
    }
  }

  async delete(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const deleted = await subscriptionPlanService.delete(id);
      if (!deleted) {
        return res.status(404).json({ error: "Subscription plan not found" });
      }
      res.json({ message: "Subscription plan deleted successfully" });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to delete subscription plan" });
    }
  }

  async initialize(req: Request, res: Response) {
    try {
      await subscriptionPlanService.initializeDefaultPlans();
      res.json({ message: "Default subscription plans initialized successfully" });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to initialize subscription plans" });
    }
  }
}

export const subscriptionPlanController = new SubscriptionPlanController();

