/**
 * Dev-safe logging utility
 * 
 * Policy:
 * - devLog: disabled (development-only info/debug logs removed)
 * - devWarn: always enabled
 * - devError: always enabled
 */

/**
 * Development/info logging is intentionally disabled.
 */
export function devLog(..._args: any[]): void {
  return;
}

/**
 * Warning logs are always enabled.
 */
export function devWarn(...args: any[]): void {
  console.warn(...args);
}

/**
 * Error always logs (critical)
 */
export function devError(...args: any[]): void {
  console.error(...args);
}

/**
 * Verbose logging is disabled by policy.
 */
export function isVerboseLogging(): boolean {
  return false;
}

