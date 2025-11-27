// Script to initialize default subscription plans
import { subscriptionPlanService } from "../modules/subscription-plans/service";

async function initializePlans() {
  console.log("Initializing default subscription plans...");
  
  try {
    await subscriptionPlanService.initializeDefaultPlans();
    console.log("✓ Default subscription plans initialized successfully!");
    
    // List all plans
    const plans = await subscriptionPlanService.findAll();
    console.log("\nAvailable plans:");
    plans.forEach(plan => {
      console.log(`  - ${plan.name} (${plan.slug}): ${plan.userLimit === -1 ? 'Unlimited' : plan.userLimit} users, $${plan.monthlyPrice}/month`);
    });
  } catch (error: any) {
    console.error("Failed to initialize plans:", error);
    throw error;
  }
}

// Run if called directly
if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes('initialize-subscription-plans')) {
  initializePlans()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

export { initializePlans };

