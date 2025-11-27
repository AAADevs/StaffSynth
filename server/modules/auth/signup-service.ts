// Signup Service - Handles company creation, admin user, and subscription
import { companyService } from "../companies/service";
import { subscriptionService } from "../subscriptions/service";
import { subscriptionPlanService } from "../subscription-plans/service";
import { storage } from "../../storage";
import * as crypto from "crypto";

export interface SignupData {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  companyName: string;
}

export class SignupService {
  async signup(data: SignupData): Promise<{
    company: any;
    user: any;
    subscription: any;
  }> {
    // 1. Check if user already exists
    const existingUser = await storage.getUserByEmail(data.email);
    if (existingUser) {
      throw new Error("An account with this email already exists");
    }

    // 2. Get default subscription plan (Free Trial)
    const defaultPlan = await subscriptionPlanService.findDefault();
    if (!defaultPlan) {
      throw new Error("No default subscription plan found. Please contact support.");
    }

    // 3. Create company
    const company = await companyService.create({
      name: data.companyName,
      ownerId: "", // Will be set after user creation
    });

    // 4. Create admin user as owner
    const user = await storage.createUserWithPassword({
      email: data.email,
      password: data.password,
      firstName: data.firstName,
      lastName: data.lastName,
      role: "owner", // Special role for company owner
      companyId: company.id,
    });

    // 5. Update company with owner ID
    await companyService.update(company.id, { ownerId: user.id });

    // 6. Create subscription with Free Trial plan
    const trialExpiryDate = new Date();
    trialExpiryDate.setDate(trialExpiryDate.getDate() + 3); // 3 days trial

    const subscription = await subscriptionService.create({
      companyId: company.id,
      planId: defaultPlan.id,
      status: 'active',
      startDate: new Date(),
      expiryDate: trialExpiryDate,
    });

    // 7. Assign full permissions to owner (this will be handled by role-permission system)
    // For now, owner role has implicit full access

    return {
      company,
      user,
      subscription,
    };
  }
}

export const signupService = new SignupService();

