/**
 * Dev-safe logging utility
 * 
 * In development, logs are throttled unless DEBUG_VERBOSE=true
 * In production, all logs are shown
 */

const isDev = process.env.NODE_ENV === "development";
const isVerbose = process.env.DEBUG_VERBOSE === "true";

/**
 * Log only in production or when DEBUG_VERBOSE=true in dev
 */
export function devLog(...args: any[]): void {
  if (!isDev || isVerbose) {
    console.log(...args);
  }
}

/**
 * Warn only in production or when DEBUG_VERBOSE=true in dev
 */
export function devWarn(...args: any[]): void {
  if (!isDev || isVerbose) {
    console.warn(...args);
  }
}

/**
 * Error always logs (critical)
 */
export function devError(...args: any[]): void {
  console.error(...args);
}

/**
 * Check if verbose logging is enabled
 */
export function isVerboseLogging(): boolean {
  return !isDev || isVerbose;
}

