// Subscriptions Model
import { mongoose } from "../../db";

export interface Subscription {
  id: string;
  companyId: string; // Company this subscription belongs to
  planId: string; // Subscription plan ID
  status: 'active' | 'expired' | 'cancelled' | 'suspended';
  startDate: Date;
  expiryDate: Date;
  cancelledAt?: Date;
  cancelledReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface InsertSubscription {
  companyId: string;
  planId: string;
  status?: Subscription['status'];
  startDate: Date;
  expiryDate: Date;
  cancelledAt?: Date;
  cancelledReason?: string;
}

const SubscriptionSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true },
  planId: { type: String, required: true },
  status: { 
    type: String, 
    enum: ['active', 'expired', 'cancelled', 'suspended'],
    default: 'active',
    required: true 
  },
  startDate: { type: Date, required: true },
  expiryDate: { type: Date, required: true },
  cancelledAt: Date,
  cancelledReason: String,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

SubscriptionSchema.index({ companyId: 1 });
SubscriptionSchema.index({ planId: 1 });
SubscriptionSchema.index({ status: 1 });
SubscriptionSchema.index({ expiryDate: 1 });

export const SubscriptionModel = mongoose.models.Subscription || mongoose.model('Subscription', SubscriptionSchema);

