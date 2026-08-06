import { Response, NextFunction, Request } from "express";
import { PaymentProvider, Role, SubscriptionStatus } from "@prisma/client";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { subscriptionService } from "./subscription.service";
import { subscriptionPlanService } from "../subscription-plans/subscription-plan.service";

/** Only Free Trial + Tier 1 (Starter) are sellable. */
const ALLOWED_PLAN_SLUGS = new Set(["free-trial", "tier-1"]);

function assertAllowedPlanSlug(planSlug: string): boolean {
  return ALLOWED_PLAN_SLUGS.has(planSlug);
}

export class SubscriptionController {
  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (req.user?.role !== Role.SUPER_ADMIN) {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      return res.status(400).json({
        error:
          "Direct subscription create is disabled. Free trial is created at signup; paid plans require Paddle checkout.",
      });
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
      if (req.user?.role !== Role.SUPER_ADMIN) {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const existing = await subscriptionService.findById(String(req.params.id));
      if (!existing || existing.tenantId !== req.tenantId) {
        return res.status(404).json({ error: "Subscription not found" });
      }

      // Block arbitrary plan / status spoofing via API body
      if (req.body?.planId || req.body?.status || req.body?.provider) {
        return res.status(400).json({
          error:
            "Plan and billing status cannot be changed via this endpoint. Use checkout or change-plan.",
        });
      }

      const subscription = await subscriptionService.update(
        String(req.params.id),
        {
          cancelledAt: req.body?.cancelledAt,
          cancelledReason: req.body?.cancelledReason,
          currentPeriodEnd: req.body?.currentPeriodEnd,
        },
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
      if (req.user?.role !== Role.SUPER_ADMIN) {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const existing = await subscriptionService.findById(String(req.params.id));
      if (!existing || existing.tenantId !== req.tenantId) {
        return res.status(404).json({ error: "Subscription not found" });
      }

      const subscription = await subscriptionService.cancel(
        String(req.params.id),
        req.body?.reason,
      );
      if (!subscription) {
        return res.status(404).json({ error: "Subscription not found" });
      }
      res.json({
        ...subscription,
        message: subscription.cancelledAt
          ? "Subscription cancellation scheduled. Access continues until the end of the billing period."
          : "Subscription canceled",
      });
    } catch (error: any) {
      if (error?.message) {
        return res.status(400).json({ error: error.message });
      }
      next(error);
    }
  }

  /** POST /api/subscription/cancel */
  async cancelMySubscription(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (req.user?.role !== Role.SUPER_ADMIN) {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const tenantId = req.tenantId!;
      const subscription = await subscriptionService.cancelForTenant(
        tenantId,
        req.body?.reason,
      );
      if (!subscription) {
        return res.status(404).json({ error: "No subscription found" });
      }

      const endsAt = subscription.currentPeriodEnd
        ? new Date(subscription.currentPeriodEnd)
        : null;
      const keepsAccess =
        subscription.status === SubscriptionStatus.ACTIVE ||
        subscription.status === SubscriptionStatus.TRIALING ||
        subscription.status === SubscriptionStatus.PAST_DUE;

      res.json({
        ...subscription,
        cancelAtPeriodEnd: Boolean(subscription.cancelledAt && keepsAccess),
        message:
          subscription.cancelledAt && keepsAccess && endsAt
            ? `Subscription will cancel on ${endsAt.toLocaleDateString()}. You keep access until then.`
            : "Subscription canceled",
      });
    } catch (error: any) {
      if (error?.message) {
        return res.status(400).json({ error: error.message });
      }
      next(error);
    }
  }

  /** GET /api/subscription/status */
  async getMyStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const subscriptionStatus =
        await subscriptionService.checkSubscriptionStatus(
          tenantId,
          req.user?.email,
        );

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

      const sub = subscriptionStatus.subscription;
      const cancelAtPeriodEnd = Boolean(
        sub.cancelledAt &&
          subscriptionStatus.isActive &&
          sub.status !== SubscriptionStatus.CANCELED &&
          sub.status !== SubscriptionStatus.EXPIRED,
      );

      const paymentMethod =
        await subscriptionService.getPaymentMethodForTenant(tenantId);

      const needsCardSetup = subscriptionService.needsCardSetup(sub);

      res.json({
        ...sub,
        expiryDate: periodEnd,
        isActive: subscriptionStatus.isActive,
        daysRemaining: daysRemaining > 0 ? daysRemaining : 0,
        plan: subscriptionStatus.plan,
        userLimit: subscriptionStatus.userLimit,
        extraUsers: subscriptionStatus.extraUsers,
        pendingExtraUsers: subscriptionStatus.pendingExtraUsers,
        cancelAtPeriodEnd,
        paymentMethod,
        needsCardSetup,
        hasBilledSubscription: subscriptionStatus.hasBilledSubscription,
        trialDays: 14,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/subscription/checkout
   */
  async createCheckout(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (req.user?.role !== Role.SUPER_ADMIN) {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const { planSlug, interval, extraUsers } = req.body ?? {};
      if (!planSlug || !assertAllowedPlanSlug(String(planSlug))) {
        return res.status(400).json({
          error: "Invalid plan. Only free-trial and tier-1 are available.",
        });
      }

      const checkout = await subscriptionService.createCheckout({
        tenantId: req.tenantId!,
        email: req.user.email,
        planSlug,
        interval: interval === "yearly" ? "yearly" : "monthly",
        extraUsers,
      });

      res.json(checkout);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Checkout failed";
      if (
        message.includes("No Paddle price configured") ||
        message.includes("Subscription plan not found") ||
        message.includes("support checkout") ||
        message.includes("Extra users require")
      ) {
        return res.status(400).json({ error: message });
      }
      next(error);
    }
  }

  /**
   * POST /api/subscription/confirm-checkout
   * Called after Paddle Overlay completes so entitlement updates without waiting for webhooks.
   */
  async confirmCheckout(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (req.user?.role !== Role.SUPER_ADMIN) {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const {
        planSlug,
        transactionId,
        providerSubscriptionId,
        startTrial,
        autoRenew,
        extraUsers,
      } = req.body ?? {};
      if (!planSlug || !assertAllowedPlanSlug(String(planSlug))) {
        return res.status(400).json({
          error: "Invalid plan. Only free-trial and tier-1 are available.",
        });
      }

      const isTrialCheckout = planSlug === "free-trial" || Boolean(startTrial);
      const subscription = await subscriptionService.confirmCheckout({
        tenantId: req.tenantId!,
        planSlug,
        transactionId,
        providerSubscriptionId,
        startTrial: isTrialCheckout,
        autoRenew: autoRenew !== false,
        extraUsers,
      });

      res.json({
        message: isTrialCheckout
          ? "Trial started. Your card is saved for renewal after the trial."
          : "Subscription activated",
        subscription,
      });
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/subscription/auto-renew */
  async setAutoRenew(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (req.user?.role !== Role.SUPER_ADMIN) {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const enabled = Boolean(req.body?.enabled);
      const subscription = await subscriptionService.setAutoRenew(
        req.tenantId!,
        enabled,
      );
      if (!subscription) {
        return res.status(404).json({ error: "No subscription found" });
      }

      res.json({
        ...subscription,
        message: enabled
          ? "Auto-renewal enabled. You will be charged when the trial or period ends."
          : "Auto-renewal disabled. Access continues until the current period ends.",
      });
    } catch (error: any) {
      if (error?.message) {
        return res.status(400).json({ error: error.message });
      }
      next(error);
    }
  }

  async paddleWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody ?? req.body;
      const result = await subscriptionService.syncFromWebhook(
        PaymentProvider.PADDLE,
        rawBody,
        req.headers as Record<string, string | string[] | undefined>,
      );
      res.status(200).json({ ok: true, ...result });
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

      const { planSlug, interval, extraUsers } = req.body;
      if (!planSlug || !assertAllowedPlanSlug(String(planSlug))) {
        return res.status(400).json({
          error: "Invalid plan. Only free-trial and tier-1 (Starter) are available.",
        });
      }

      // Free trial is signup-only — never allow switch/downgrade back to trial
      if (planSlug === "free-trial") {
        return res.status(400).json({
          error:
            "Free trial can only be used once at signup. Downgrade to trial is not allowed.",
        });
      }

      const result = await subscriptionService.changePlan({
        tenantId: req.tenantId!,
        email: req.user.email,
        planSlug,
        interval: interval === "yearly" ? "yearly" : "monthly",
        extraUsers,
      });

      return res.json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to change plan";
      if (
        message.includes("No Paddle price configured") ||
        message.includes("Subscription plan not found") ||
        message.includes("No subscription found") ||
        message.includes("Only tier-1") ||
        message.includes("Extra users require")
      ) {
        return res.status(400).json({ error: message });
      }
      next(error);
    }
  }

  /** POST /api/subscription/update-seats */
  async updateSeats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (req.user?.role !== Role.SUPER_ADMIN) {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }
      if (!req.user.email) {
        return res.status(400).json({ error: "User email is required for checkout" });
      }

      const { extraUsers, interval } = req.body ?? {};
      if (extraUsers === undefined || extraUsers === null) {
        return res.status(400).json({ error: "extraUsers is required" });
      }

      const result = await subscriptionService.updateSeats({
        tenantId: req.tenantId!,
        email: req.user.email,
        extraUsers,
        interval: interval === "yearly" ? "yearly" : undefined,
      });

      return res.json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to update seats";
      if (
        message.includes("No subscription found") ||
        message.includes("Extra seats") ||
        message.includes("No active billed") ||
        message.includes("Cannot reduce seats") ||
        message.includes("Extra users require") ||
        message.includes("No Paddle price") ||
        message.includes("does not support") ||
        message.includes("Complete checkout")
      ) {
        return res.status(400).json({ error: message });
      }
      next(error);
    }
  }
}
