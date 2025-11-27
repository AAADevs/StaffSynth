import { Request, Response } from "express";
import { subscriptionService } from "./service";
import { createSubscriptionSchema, updateSubscriptionSchema } from "./validations";

export class SubscriptionController {
  async create(req: Request, res: Response) {
    try {
      const data = createSubscriptionSchema.parse(req.body);
      const subscription = await subscriptionService.create(data);
      res.status(201).json(subscription);
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message || "Failed to create subscription" });
    }
  }

  async getByCompany(req: Request, res: Response) {
    try {
      const { companyId } = req.params;
      const subscription = await subscriptionService.findByCompanyId(companyId);
      if (!subscription) {
        return res.status(404).json({ error: "No active subscription found" });
      }
      res.json(subscription);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch subscription" });
    }
  }

  async getAllByCompany(req: Request, res: Response) {
    try {
      const { companyId } = req.params;
      const subscriptions = await subscriptionService.findAllByCompanyId(companyId);
      res.json(subscriptions);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch subscriptions" });
    }
  }

  async getStatus(req: Request, res: Response) {
    try {
      const { companyId } = req.params;
      const status = await subscriptionService.checkSubscriptionStatus(companyId);
      res.json(status);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to check subscription status" });
    }
  }

  async update(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const data = updateSubscriptionSchema.parse(req.body);
      const subscription = await subscriptionService.update(id, data);
      if (!subscription) {
        return res.status(404).json({ error: "Subscription not found" });
      }
      res.json(subscription);
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message || "Failed to update subscription" });
    }
  }

  async cancel(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const { reason } = req.body;
      const subscription = await subscriptionService.cancel(id, reason);
      if (!subscription) {
        return res.status(404).json({ error: "Subscription not found" });
      }
      res.json(subscription);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to cancel subscription" });
    }
  }
}

export const subscriptionController = new SubscriptionController();

