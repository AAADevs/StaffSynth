// Subscription Plans Model
import { mongoose } from "../../db";

export interface SubscriptionPlan {
  id: string;
  name: string;
  slug: string; // free-trial, tier-1, tier-2, tier-3, enterprise
  description?: string;
  userLimit: number; // -1 for unlimited
  adminLimit: number; // Usually 1
  monthlyPrice: number;
  features: string[]; // Array of feature descriptions
  isActive: boolean;
  isDefault: boolean; // Default plan for new signups
  // WhatsApp Enterprise features (Phase 1 - Enterprise Hardening)
  whatsappEnabled: boolean; // Whether WhatsApp integration is available for this plan
  whatsappMonthlyLimit: number; // Monthly message limit (-1 for unlimited)
  createdAt: Date;
  updatedAt: Date;
}

export interface InsertSubscriptionPlan {
  name: string;
  slug: string;
  description?: string;
  userLimit: number;
  adminLimit: number;
  monthlyPrice: number;
  features?: string[];
  isActive?: boolean;
  isDefault?: boolean;
  // WhatsApp Enterprise features (Phase 1 - Enterprise Hardening)
  whatsappEnabled?: boolean;
  whatsappMonthlyLimit?: number;
}

const SubscriptionPlanSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  slug: { type: String, required: true },
  description: String,
  userLimit: { type: Number, required: true }, // -1 for unlimited
  adminLimit: { type: Number, required: true, default: 1 },
  monthlyPrice: { type: Number, required: true, default: 0 },
  features: [String],
  isActive: { type: Boolean, default: true },
  isDefault: { type: Boolean, default: false },
  // WhatsApp Enterprise features (Phase 1 - Enterprise Hardening)
  whatsappEnabled: { type: Boolean, default: false },
  whatsappMonthlyLimit: { type: Number, default: 1000 }, // Default 1000 messages/month
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

SubscriptionPlanSchema.index({ slug: 1 }, { unique: true });
SubscriptionPlanSchema.index({ isDefault: 1 });

export const SubscriptionPlanModel = mongoose.models.SubscriptionPlan || mongoose.model('SubscriptionPlan', SubscriptionPlanSchema);

