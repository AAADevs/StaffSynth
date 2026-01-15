// Script to lookup request ID in audit logs
// Usage: npx tsx server/scripts/lookup-request-id.ts [request-id]
import "dotenv/config";
import { connectDB } from "../db";
import { storage } from "../storage";

const REQUEST_ID = process.argv[2] || "1fb57935-6cca-414b-88e0-235e434a2cbb";

async function lookupRequestId() {
  try {
    console.log("=".repeat(80));
    console.log("REQUEST ID LOOKUP");
    console.log("=".repeat(80));
    console.log(`Looking up request ID: ${REQUEST_ID}`);
    console.log("");

    // Connect to database
    await connectDB();
    const dbName = process.env.NODE_ENV === 'production' ? 'staffsynth' : (process.env.NODE_ENV === 'development' ? 'test' : 'unknown');
    console.log(`✓ Connected to database: ${dbName} (NODE_ENV: ${process.env.NODE_ENV || 'undefined'})`);
    console.log("");

    // Query Admin Device Audit Logs
    console.log("Querying Admin Device Audit Logs...");
    const auditLogs = await storage.getAdminDeviceAuditLogsByRequestId(REQUEST_ID);
    
    if (auditLogs.length > 0) {
      console.log(`✓ Found ${auditLogs.length} audit log(s):`);
      console.log("");
      auditLogs.forEach((log, index) => {
        console.log(`  [${index + 1}] Audit Log:`);
        console.log(`      ID: ${log.id}`);
        console.log(`      Device ID: ${log.deviceId}`);
        console.log(`      Company ID: ${log.companyId}`);
        console.log(`      Action: ${log.action}`);
        console.log(`      Accessed By: ${log.accessedBy}`);
        console.log(`      IP Address: ${log.ipAddress}`);
        console.log(`      Is Remote: ${log.isRemote}`);
        console.log(`      Allowed: ${log.allowed}`);
        console.log(`      Reason: ${log.reason || "N/A"}`);
        console.log(`      User Agent: ${log.userAgent || "N/A"}`);
        console.log(`      Accessed At: ${log.accessedAt}`);
        console.log(`      Created At: ${log.createdAt}`);
        console.log("");
      });
    } else {
      console.log("  No audit logs found for this request ID");
      console.log("");
    }

    // Query Biometric Access Overrides
    console.log("Querying Biometric Access Overrides...");
    const accessOverrides = await storage.getBiometricAccessOverridesByRequestId(REQUEST_ID);
    
    if (accessOverrides.length > 0) {
      console.log(`✓ Found ${accessOverrides.length} access override(s):`);
      console.log("");
      accessOverrides.forEach((override, index) => {
        console.log(`  [${index + 1}] Access Override:`);
        console.log(`      ID: ${override.id}`);
        console.log(`      Device ID: ${override.deviceId}`);
        console.log(`      Company ID: ${override.companyId}`);
        console.log(`      User ID: ${override.userId}`);
        console.log(`      User Role: ${override.userRole}`);
        console.log(`      Request IP: ${override.requestIp}`);
        console.log(`      Action: ${override.action}`);
        console.log(`      User Agent: ${override.userAgent || "N/A"}`);
        console.log(`      Timestamp: ${override.timestamp}`);
        console.log(`      Created At: ${override.createdAt}`);
        console.log("");
      });
    } else {
      console.log("  No access overrides found for this request ID");
      console.log("");
    }

    // Summary
    const totalFound = auditLogs.length + accessOverrides.length;
    if (totalFound === 0) {
      console.log("⚠️  No records found for this request ID");
      console.log("   This could mean:");
      console.log("   1. The request ID doesn't exist in the database");
      console.log("   2. The request ID wasn't logged (requestId was null)");
      console.log("   3. The request hasn't been processed yet");
    } else {
      console.log(`✓ Total records found: ${totalFound}`);
    }

    console.log("");
    console.log("=".repeat(80));
    console.log("Lookup Complete");
    console.log("=".repeat(80));
    
    process.exit(0);
  } catch (error: any) {
    console.error("❌ Error during lookup:", error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

lookupRequestId();

