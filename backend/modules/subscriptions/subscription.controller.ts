import { Response, NextFunction } from "express";
import { Role, SubscriptionStatus } from "@prisma/client";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { subscriptionService } from "./subscription.service";
import { subscriptionPlanService } from "../subscription-plans/subscription-plan.service";

export class SubscriptionController {
  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const subscription = await subscriptionService.create({
        ...req.body,
        tenantId: req.body.companyId || req.body.tenantId || req.tenantId,
      });
      res.status(201).json(subscription);
    } catch (error) {
      next(error);
    }
  }

  async getByCompany(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = String(req.params.companyId);
      const subscription = await subscriptionService.findByTenantId(tenantId);
      if (!subscription) {
        return res.status(404).json({ error: "No active subscription found" });
      }
      res.json(subscription);
    } catch (error) {
      next(error);
    }
  }

  async getAllByCompany(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(
        await subscriptionService.findAllByTenantId(String(req.params.companyId)),
      );
    } catch (error) {
      next(error);
    }
  }

  async getCompanyStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(
        await subscriptionService.checkSubscriptionStatus(
          String(req.params.companyId),
        ),
      );
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const subscription = await subscriptionService.update(
        String(req.params.id),
        req.body,
      );
      if (!subscription) {
        return res.status(404).json({ error: "Subscription not found" });
      }
      res.json(subscription);
    } catch (error) {
      next(error);
    }
  }

  async cancel(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const subscription = await subscriptionService.cancel(
        String(req.params.id),
        req.body?.reason,
      );
      if (!subscription) {
        return res.status(404).json({ error: "Subscription not found" });
      }
      res.json(subscription);
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/subscription/status */
  async getMyStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const subscriptionStatus =
        await subscriptionService.checkSubscriptionStatus(tenantId);

      if (!subscriptionStatus.subscription) {
        return res.status(404).json({ message: "No subscription found" });
      }

      const periodEnd = subscriptionStatus.subscription.currentPeriodEnd
        ? new Date(subscriptionStatus.subscription.currentPeriodEnd)
        : null;
      const daysRemaining = periodEnd
        ? Math.ceil(
            (periodEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
          )
        : 0;

      res.json({
        ...subscriptionStatus.subscription,
        expiryDate: periodEnd,
        isActive: subscriptionStatus.isActive,
        daysRemaining: daysRemaining > 0 ? daysRemaining : 0,
        plan: subscriptionStatus.plan,
        userLimit: subscriptionStatus.userLimit,
      });
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/subscription/change-plan */
  async changePlan(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (req.user?.role !== Role.SUPER_ADMIN) {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const { planSlug } = req.body;
      if (!planSlug) {
        return res.status(400).json({ error: "Plan slug is required" });
      }

      const tenantId = req.tenantId!;
      const plan = await subscriptionPlanService.findBySlug(planSlug);
      if (!plan) {
        return res.status(404).json({ error: "Subscription plan not found" });
      }

      const current = await subscriptionService.findByTenantId(tenantId);
      if (current) {
        const updated = await subscriptionService.update(current.id, {
          planId: plan.id,
        });
        return res.json({
          message: `Successfully changed plan to ${plan.name}`,
          subscription: updated,
          plan,
        });
      }

      const now = new Date();
      const currentPeriodEnd = new Date(now);
      const isPaid = Number(plan.monthlyPrice) > 0;
      currentPeriodEnd.setDate(
        currentPeriodEnd.getDate() + (isPaid ? 30 : 15),
      );

      const created = await subscriptionService.create({
        tenantId,
        planId: plan.id,
        status: isPaid ? SubscriptionStatus.ACTIVE : SubscriptionStatus.TRIALING,
        startDate: now,
        currentPeriodEnd,
      });

      res.json({
        message: `Successfully subscribed to ${plan.name}`,
        subscription: created,
        plan,
      });
    } catch (error) {
      next(error);
    }
  }
}
