// Migration script to convert existing single-tenant data to multi-tenant
import { mongoose } from "../db";
import { companyService } from "../modules/companies/service";
import { subscriptionService } from "../modules/subscriptions/service";
import { subscriptionPlanService } from "../modules/subscription-plans/service";
import { storage } from "../storage";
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

async function migrateToMultiTenant() {
  console.log("Starting multi-tenant migration...");

  try {
    // Safety check: Verify we're using the correct database
    const db = mongoose.connection.db;
    if (db) {
      const dbName = db.databaseName;
      if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV !== 'production') {
        // Development: Must use "test" database
        if (dbName !== 'test') {
          console.error(`\n❌ ERROR: Expected "test" database but connected to "${dbName}"`);
          console.error("   This migration should only run on the 'test' database in local development!");
          throw new Error(`Wrong database: connected to "${dbName}" instead of "test"`);
        }
        console.log(`✓ Verified: Using "test" database (${dbName})`);
      } else if (process.env.NODE_ENV === 'production') {
        // Production: Must use "staffsynth" database
        if (dbName !== 'staffsynth') {
          console.error(`\n❌ ERROR: Expected "staffsynth" database but connected to "${dbName}"`);
          console.error("   This migration should only run on the 'staffsynth' database in production!");
          throw new Error(`Wrong database: connected to "${dbName}" instead of "staffsynth"`);
        }
        console.log(`✓ Verified: Using "staffsynth" database (${dbName})`);
      }
    }
    // 1. Initialize default subscription plans
    console.log("1. Initializing default subscription plans...");
    await subscriptionPlanService.initializeDefaultPlans();
    console.log("   ✓ Default subscription plans initialized");

    // 2. Get default plan (Free Trial)
    const defaultPlan = await subscriptionPlanService.findDefault();
    if (!defaultPlan) {
      throw new Error("Default subscription plan not found. Please initialize plans first.");
    }
    console.log(`   ✓ Using default plan: ${defaultPlan.name}`);

    // 3. Get all existing users without companyId
    console.log("\n2. Finding users without companies...");
    const UserModel = mongoose.models.User;
    const usersWithoutCompany = await UserModel.find({ 
      $or: [
        { companyId: { $exists: false } },
        { companyId: null }
      ]
    });

    console.log(`   Found ${usersWithoutCompany.length} users to migrate`);

    if (usersWithoutCompany.length === 0) {
      console.log("\n✓ No users to migrate. Migration complete!");
      return;
    }

    // 4. Create company and subscription for each user
    console.log("\n3. Creating companies and subscriptions for users...");
    let migrated = 0;
    let errors = 0;

    for (const user of usersWithoutCompany) {
      try {
        // Generate company name from user's name or email
        const companyName = user.firstName && user.lastName
          ? `${user.firstName} ${user.lastName}'s Company`
          : `${user.email.split('@')[0]}'s Company`;

        // Create company
        const company = await companyService.create({
          name: companyName,
          slug: generateSlug(companyName),
          ownerId: user.id,
        });

        // Update user with companyId
        user.companyId = company.id;
        await user.save();

        // Create subscription with default plan (Free Trial)
        const trialExpiryDate = new Date();
        trialExpiryDate.setDate(trialExpiryDate.getDate() + 3); // 3 days

        await subscriptionService.create({
          companyId: company.id,
          planId: defaultPlan.id,
          status: 'active',
          startDate: new Date(),
          expiryDate: trialExpiryDate,
        });

        migrated++;
        console.log(`   ✓ Migrated user: ${user.email} → Company: ${company.name}`);
      } catch (error: any) {
        errors++;
        console.error(`   ✗ Error migrating user ${user.email}:`, error.message);
      }
    }

    console.log(`\n✓ Migration complete!`);
    console.log(`   Migrated: ${migrated} users`);
    console.log(`   Errors: ${errors} users`);

    // 5. Verify migration
    console.log("\n4. Verifying migration...");
    const remainingUsers = await UserModel.find({ 
      $or: [
        { companyId: { $exists: false } },
        { companyId: null }
      ]
    });

    if (remainingUsers.length === 0) {
      console.log("   ✓ All users have been migrated");
    } else {
      console.log(`   ⚠️  ${remainingUsers.length} users still need migration`);
    }

  } catch (error: any) {
    console.error("Migration failed:", error);
    throw error;
  }
}

// Run migration if called directly
if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes('migrate-to-multi-tenant')) {
  migrateToMultiTenant()
    .then(() => {
      console.log("\nMigration completed successfully!");
      process.exit(0);
    })
    .catch((error) => {
      console.error("\nMigration failed:", error);
      process.exit(1);
    });
}

export { migrateToMultiTenant };

