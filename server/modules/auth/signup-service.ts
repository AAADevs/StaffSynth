// Signup Service - Handles company creation, admin user, and subscription
import { companyService } from "../companies/service";
import { subscriptionService } from "../subscriptions/service";
import { subscriptionPlanService } from "../subscription-plans/service";
import { storage } from "../../storage";
import * as crypto from "crypto";

function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    + '-' + crypto.randomBytes(4).toString('hex');
}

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
    // If no plans exist, initialize them automatically
    let defaultPlan = await subscriptionPlanService.findDefault();
    if (!defaultPlan) {
      console.log("No subscription plans found. Initializing default plans...");
      await subscriptionPlanService.initializeDefaultPlans();
      defaultPlan = await subscriptionPlanService.findDefault();
      if (!defaultPlan) {
        throw new Error("Failed to initialize subscription plans. Please contact support.");
      }
      console.log("Default subscription plans initialized successfully.");
    }

    // 3. Create admin user as owner first to get the ID
    // We need to create the user first, but we need a companyId
    // So we'll create a temporary company, then update it with the user's ID
    const tempCompanyId = crypto.randomUUID();
    const user = await storage.createUserWithPassword({
      email: data.email,
      password: data.password,
      firstName: data.firstName,
      lastName: data.lastName,
      role: "super_admin", // Owner gets super_admin role for full access
      companyId: tempCompanyId, // Temporary, will be updated after company creation
    });

    // 4. Create company with the user's ID as ownerId
    const company = await companyService.create({
      name: data.companyName,
      slug: generateSlug(data.companyName),
      ownerId: user.id, // Set ownerId here
    });

    // 5. Update the user with the actual companyId
    const updatedUser = await storage.updateUser(user.id, { companyId: company.id });

    // 5.5. Initialize company settings with company name and default working days policy
    try {
      await storage.upsertCompanySettings({
        companyName: data.companyName,
        defaultCurrency: "PKR",
        dashboardComparisonPeriod: "yesterday",
        workingDays: {
          monday: true,
          tuesday: true,
          wednesday: true,
          thursday: true,
          friday: true,
          saturday: false,
          sunday: false,
        },
        defaultShiftStartTime: "09:00",
        defaultShiftEndTime: "17:00",
      }, company.id);
      console.log(`[SIGNUP] Initialized company settings for company ${company.id} with name: ${data.companyName}`);
    } catch (settingsError: any) {
      console.error("[SIGNUP] Error initializing company settings:", settingsError);
      // Don't fail signup if settings initialization fails, but log it
    }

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
      user: updatedUser, // Return the updated user with correct companyId
      subscription,
    };
  }
}

export const signupService = new SignupService();

