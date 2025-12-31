/**
 * Development Feature Flags
 * 
 * Controls background jobs, schedulers, and ChangeStreams in development.
 * All flags default to false in development for clean terminal output.
 * 
 * Set environment variables to enable:
 * - ENABLE_BIOMETRIC_SYNC=true
 * - ENABLE_AUTO_REPAIR=true
 * - ENABLE_CHANGE_STREAMS=true
 */

const isDev = process.env.NODE_ENV === "development";

export const DEV_FLAGS = {
  // Biometric sync scheduler (runs every 30 seconds)
  ENABLE_BIOMETRIC_SYNC: isDev 
    ? process.env.ENABLE_BIOMETRIC_SYNC === "true"
    : true, // Always enabled in production

  // Auto-repair jobs (runs before each sync)
  ENABLE_AUTO_REPAIR: isDev
    ? process.env.ENABLE_AUTO_REPAIR === "true"
    : true, // Always enabled in production

  // MongoDB ChangeStreams (real-time event listeners)
  ENABLE_CHANGE_STREAMS: isDev
    ? process.env.ENABLE_CHANGE_STREAMS === "true"
    : true, // Always enabled in production

  // Device status change listener (triggers backfill on device online)
  ENABLE_DEVICE_STATUS_LISTENER: isDev
    ? process.env.ENABLE_DEVICE_STATUS_LISTENER === "true"
    : true, // Always enabled in production
} as const;

/**
 * Log current dev flags status (once at startup)
 */
export function logDevFlags(): void {
  if (isDev) {
    console.log("\n[DEV_FLAGS] Development mode - Background jobs disabled by default");
    console.log("[DEV_FLAGS] To enable, set environment variables:");
    console.log(`  - ENABLE_BIOMETRIC_SYNC=${DEV_FLAGS.ENABLE_BIOMETRIC_SYNC}`);
    console.log(`  - ENABLE_AUTO_REPAIR=${DEV_FLAGS.ENABLE_AUTO_REPAIR}`);
    console.log(`  - ENABLE_CHANGE_STREAMS=${DEV_FLAGS.ENABLE_CHANGE_STREAMS}`);
    console.log(`  - ENABLE_DEVICE_STATUS_LISTENER=${DEV_FLAGS.ENABLE_DEVICE_STATUS_LISTENER}`);
    console.log("");
  }
}

