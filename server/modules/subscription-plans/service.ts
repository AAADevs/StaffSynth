import { SubscriptionPlanModel, SubscriptionPlan, InsertSubscriptionPlan } from "./models";
import { CreateSubscriptionPlanInput, UpdateSubscriptionPlanInput } from "./validations";
import * as crypto from "crypto";

function toPlainObject<T>(doc: any): T {
  if (!doc) return doc;
  const obj = doc.toObject ? doc.toObject() : doc;
  // Convert _id to id if present
  if (obj._id) {
    obj.id = obj._id.toString();
    delete obj._id;
  }
  return obj as T;
}

export class SubscriptionPlanService {
  async create(data: CreateSubscriptionPlanInput): Promise<SubscriptionPlan> {
    const plan: InsertSubscriptionPlan = {
      ...data,
    };

    const newPlan = new SubscriptionPlanModel({
      ...plan,
      id: crypto.randomUUID(),
    });
    const saved = await newPlan.save();
    return toPlainObject<SubscriptionPlan>(saved);
  }

  async findById(id: string): Promise<SubscriptionPlan | null> {
    const plan = await SubscriptionPlanModel.findOne({ id });
    return plan ? toPlainObject<SubscriptionPlan>(plan) : null;
  }

  async findBySlug(slug: string): Promise<SubscriptionPlan | null> {
    const plan = await SubscriptionPlanModel.findOne({ slug });
    return plan ? toPlainObject<SubscriptionPlan>(plan) : null;
  }

  async findAll(activeOnly: boolean = false): Promise<SubscriptionPlan[]> {
    const query = activeOnly ? { isActive: true } : {};
    const plans = await SubscriptionPlanModel.find(query).sort({ monthlyPrice: 1 });
    return plans.map(toPlainObject<SubscriptionPlan>);
  }

  async findDefault(): Promise<SubscriptionPlan | null> {
    const plan = await SubscriptionPlanModel.findOne({ isDefault: true, isActive: true });
    return plan ? toPlainObject<SubscriptionPlan>(plan) : null;
  }

  async update(id: string, data: UpdateSubscriptionPlanInput): Promise<SubscriptionPlan | null> {
    const plan = await SubscriptionPlanModel.findOne({ id });
    if (!plan) return null;

    Object.assign(plan, { ...data, updatedAt: new Date() });
    const updated = await plan.save();
    return toPlainObject<SubscriptionPlan>(updated);
  }

  async delete(id: string): Promise<boolean> {
    const result = await SubscriptionPlanModel.deleteOne({ id });
    return result.deletedCount > 0;
  }

  // Initialize default subscription plans
  async initializeDefaultPlans(): Promise<void> {
    const plans = [
      {
        name: "Free Trial",
        slug: "free-trial",
        description: "Perfect for trying out StaffSynth",
        userLimit: 1, // 1 admin + 1 user = 2 total
        adminLimit: 1,
        monthlyPrice: 0,
        features: ["Basic attendance tracking", "Employee management", "3-day trial"],
        isActive: true,
        isDefault: true,
      },
      {
        name: "Tier 1",
        slug: "tier-1",
        description: "For small teams",
        userLimit: 10,
        adminLimit: 1,
        monthlyPrice: 9.99,
        features: ["Up to 10 users", "All basic features", "Email support"],
        isActive: true,
        isDefault: false,
      },
      {
        name: "Tier 2",
        slug: "tier-2",
        description: "For growing businesses",
        userLimit: 25,
        adminLimit: 1,
        monthlyPrice: 17.99,
        features: ["Up to 25 users", "Advanced reporting", "Priority support"],
        isActive: true,
        isDefault: false,
      },
      {
        name: "Tier 3",
        slug: "tier-3",
        description: "For established companies",
        userLimit: 50,
        adminLimit: 1,
        monthlyPrice: 31.99,
        features: ["Up to 50 users", "Custom integrations", "Dedicated support"],
        isActive: true,
        isDefault: false,
      },
      {
        name: "Enterprise",
        slug: "enterprise",
        description: "Unlimited users and features",
        userLimit: -1, // Unlimited
        adminLimit: 1,
        monthlyPrice: 299.99,
        features: ["Unlimited users", "All features", "Custom development", "24/7 support"],
        isActive: false,
        isDefault: false,
      },
    ];

    for (const planData of plans) {
      const existing = await this.findBySlug(planData.slug);
      if (!existing) {
        await this.create(planData);
      }
    }
  }
}

export const subscriptionPlanService = new SubscriptionPlanService();

