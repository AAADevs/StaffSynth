import { SubscriptionModel, Subscription, InsertSubscription } from "./models";
import { CreateSubscriptionInput, UpdateSubscriptionInput } from "./validations";
import * as crypto from "crypto";
import { subscriptionPlanService } from "../subscription-plans/service";

function toPlainObject<T>(doc: any): T {
  if (!doc) return doc;
  const obj = doc.toObject ? doc.toObject() : doc;
  if (obj._id) {
    obj.id = obj._id.toString();
    delete obj._id;
  }
  return obj as T;
}

export class SubscriptionService {
  async create(data: CreateSubscriptionInput): Promise<Subscription> {
    const subscription: InsertSubscription = {
      ...data,
      status: data.status || 'active',
    };

    const newSubscription = new SubscriptionModel({ ...subscription, id: crypto.randomUUID() });
    const saved = await newSubscription.save();
    return toPlainObject<Subscription>(saved);
  }

  async findById(id: string): Promise<Subscription | null> {
    const subscription = await SubscriptionModel.findOne({ id });
    return subscription ? toPlainObject<Subscription>(subscription) : null;
  }

  async findByCompanyId(companyId: string): Promise<Subscription | null> {
    const subscription = await SubscriptionModel.findOne({ companyId, status: 'active' })
      .sort({ createdAt: -1 });
    return subscription ? toPlainObject<Subscription>(subscription) : null;
  }

  async findAllByCompanyId(companyId: string): Promise<Subscription[]> {
    const subscriptions = await SubscriptionModel.find({ companyId })
      .sort({ createdAt: -1 });
    return subscriptions.map(toPlainObject<Subscription>);
  }

  async update(id: string, data: UpdateSubscriptionInput): Promise<Subscription | null> {
    const subscription = await SubscriptionModel.findOne({ id });
    if (!subscription) return null;

    // If planId is being updated, calculate new expiry date (30 days from now for paid plans)
    if (data.planId && data.planId !== subscription.planId) {
      const plan = await subscriptionPlanService.findById(data.planId);
      if (plan && plan.monthlyPrice > 0) {
        const now = new Date();
        const newExpiryDate = new Date(now);
        newExpiryDate.setDate(newExpiryDate.getDate() + 30);
        data.expiryDate = newExpiryDate;
        data.status = 'active';
      }
    }

    Object.assign(subscription, { ...data, updatedAt: new Date() });
    const updated = await subscription.save();
    return toPlainObject<Subscription>(updated);
  }

  async cancel(id: string, reason?: string): Promise<Subscription | null> {
    return this.update(id, {
      status: 'cancelled',
      cancelledAt: new Date(),
      cancelledReason: reason,
    });
  }

  async checkSubscriptionStatus(companyId: string): Promise<{
    isActive: boolean;
    subscription: Subscription | null;
    plan: any | null;
    userLimit: number;
  }> {
    const subscription = await this.findByCompanyId(companyId);
    
    if (!subscription) {
      return {
        isActive: false,
        subscription: null,
        plan: null,
        userLimit: 0,
      };
    }

    const plan = await subscriptionPlanService.findById(subscription.planId);
    const isActive = subscription.status === 'active' && 
                     subscription.expiryDate > new Date();

    return {
      isActive,
      subscription,
      plan,
      userLimit: plan?.userLimit || 0,
    };
  }

  // Check if company can add more users
  async canAddUser(companyId: string, currentUserCount: number): Promise<boolean> {
    const status = await this.checkSubscriptionStatus(companyId);
    if (!status.isActive) return false;
    if (status.userLimit === -1) return true; // Unlimited
    return currentUserCount < status.userLimit;
  }
}

export const subscriptionService = new SubscriptionService();

