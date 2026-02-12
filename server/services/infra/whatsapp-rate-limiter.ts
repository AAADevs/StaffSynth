/**
 * WhatsApp Rate Limiter Service
 * Phase 3 - Enterprise Hardening
 * 
 * Implements sliding window rate limiting with:
 * - Redis backend when REDIS_URL is configured
 * - In-memory fallback when Redis is unavailable
 * - Per-company configurable limits
 */

import { storage } from "../../storage";

export interface RateLimiter {
  allow(companyId: string): Promise<boolean>;
  getRemaining(companyId: string): Promise<number>;
  reset(companyId: string): Promise<void>;
  getStatus(): RateLimiterStatus;
}

export interface RateLimiterStatus {
  type: "redis" | "memory";
  connected: boolean;
  latencyMs?: number;
}

// In-memory sliding window storage
interface WindowEntry {
  timestamps: number[];
  limit: number;
}

const memoryStore: Map<string, WindowEntry> = new Map();

// Window size in milliseconds (1 minute)
const WINDOW_SIZE_MS = 60 * 1000;

// Default rate limit per minute
const DEFAULT_RATE_LIMIT = 30;

// Redis client (lazy loaded)
let redisClient: any = null;
let redisAvailable = false;
let redisLastCheck = 0;
const REDIS_CHECK_INTERVAL = 60000; // Check Redis availability every minute

/**
 * Attempt to connect to Redis if REDIS_URL is configured
 */
async function initRedis(): Promise<boolean> {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    return false;
  }

  // Don't retry too frequently
  if (Date.now() - redisLastCheck < REDIS_CHECK_INTERVAL) {
    return redisAvailable;
  }
  redisLastCheck = Date.now();

  try {
    // Dynamic import to avoid requiring redis if not used
    const redis = await import("redis");
    
    if (!redisClient) {
      redisClient = redis.createClient({ url: redisUrl });
      
      redisClient.on("error", (err: Error) => {
        console.error("[RateLimiter] Redis error:", err.message);
        redisAvailable = false;
      });

      redisClient.on("connect", () => {
        console.log("[RateLimiter] Redis connected");
        redisAvailable = true;
      });

      await redisClient.connect();
    }

    // Test connection
    await redisClient.ping();
    redisAvailable = true;
    return true;
  } catch (error) {
    console.warn("[RateLimiter] Redis not available, using in-memory fallback");
    redisAvailable = false;
    return false;
  }
}

/**
 * Get the configured rate limit for a company
 */
async function getCompanyRateLimit(companyId: string): Promise<number> {
  try {
    const integration = await storage.getWhatsAppIntegration(companyId);
    return integration?.rateLimitPerMinute ?? DEFAULT_RATE_LIMIT;
  } catch {
    return DEFAULT_RATE_LIMIT;
  }
}

/**
 * Generate Redis key for rate limiting
 */
function getRedisKey(companyId: string): string {
  return `whatsapp:ratelimit:${companyId}`;
}

/**
 * Check if a request is allowed (Redis implementation)
 */
async function allowRedis(companyId: string): Promise<boolean> {
  const key = getRedisKey(companyId);
  const now = Date.now();
  const windowStart = now - WINDOW_SIZE_MS;
  const limit = await getCompanyRateLimit(companyId);

  try {
    // Use Redis sorted set for sliding window
    const multi = redisClient.multi();
    
    // Remove old entries outside the window
    multi.zRemRangeByScore(key, 0, windowStart);
    
    // Count current entries in window
    multi.zCard(key);
    
    // Add new entry with current timestamp
    multi.zAdd(key, { score: now, value: `${now}:${Math.random()}` });
    
    // Set expiry on the key
    multi.expire(key, Math.ceil(WINDOW_SIZE_MS / 1000) + 1);
    
    const results = await multi.exec();
    const count = results[1] as number;
    
    if (count >= limit) {
      // Remove the entry we just added since we're over limit
      await redisClient.zRemRangeByRank(key, -1, -1);
      return false;
    }
    
    return true;
  } catch (error) {
    console.error("[RateLimiter] Redis operation failed:", error);
    // Fall back to in-memory
    redisAvailable = false;
    return allowMemory(companyId);
  }
}

/**
 * Check if a request is allowed (in-memory implementation)
 */
async function allowMemory(companyId: string): Promise<boolean> {
  const now = Date.now();
  const windowStart = now - WINDOW_SIZE_MS;
  const limit = await getCompanyRateLimit(companyId);

  let entry = memoryStore.get(companyId);
  
  if (!entry) {
    entry = { timestamps: [], limit };
    memoryStore.set(companyId, entry);
  }

  // Remove old entries outside the window
  entry.timestamps = entry.timestamps.filter(ts => ts > windowStart);
  
  // Check if under limit
  if (entry.timestamps.length >= limit) {
    return false;
  }
  
  // Add new entry
  entry.timestamps.push(now);
  entry.limit = limit;
  
  return true;
}

/**
 * Get remaining requests in current window (Redis implementation)
 */
async function getRemainingRedis(companyId: string): Promise<number> {
  const key = getRedisKey(companyId);
  const now = Date.now();
  const windowStart = now - WINDOW_SIZE_MS;
  const limit = await getCompanyRateLimit(companyId);

  try {
    // Remove old entries
    await redisClient.zRemRangeByScore(key, 0, windowStart);
    
    // Count current entries
    const count = await redisClient.zCard(key);
    
    return Math.max(0, limit - count);
  } catch (error) {
    console.error("[RateLimiter] Redis operation failed:", error);
    redisAvailable = false;
    return getRemainingMemory(companyId);
  }
}

/**
 * Get remaining requests in current window (in-memory implementation)
 */
async function getRemainingMemory(companyId: string): Promise<number> {
  const now = Date.now();
  const windowStart = now - WINDOW_SIZE_MS;
  const limit = await getCompanyRateLimit(companyId);
  
  const entry = memoryStore.get(companyId);
  if (!entry) {
    return limit;
  }

  // Filter to current window
  const currentCount = entry.timestamps.filter(ts => ts > windowStart).length;
  
  return Math.max(0, limit - currentCount);
}

/**
 * Reset rate limit for a company (Redis implementation)
 */
async function resetRedis(companyId: string): Promise<void> {
  const key = getRedisKey(companyId);
  try {
    await redisClient.del(key);
  } catch (error) {
    console.error("[RateLimiter] Redis reset failed:", error);
    redisAvailable = false;
    await resetMemory(companyId);
  }
}

/**
 * Reset rate limit for a company (in-memory implementation)
 */
async function resetMemory(companyId: string): Promise<void> {
  memoryStore.delete(companyId);
}

/**
 * Check rate limiter status
 */
async function getStatus(): Promise<RateLimiterStatus> {
  if (!redisAvailable && process.env.REDIS_URL) {
    // Try to reconnect
    await initRedis();
  }

  if (redisAvailable && redisClient) {
    try {
      const start = Date.now();
      await redisClient.ping();
      const latencyMs = Date.now() - start;
      return { type: "redis", connected: true, latencyMs };
    } catch {
      return { type: "redis", connected: false };
    }
  }

  return { type: "memory", connected: true };
}

/**
 * Create rate limiter instance
 */
export function createRateLimiter(): RateLimiter {
  // Initialize Redis connection on startup (async, don't block)
  initRedis().catch(() => {});

  return {
    async allow(companyId: string): Promise<boolean> {
      if (redisAvailable) {
        return allowRedis(companyId);
      }
      return allowMemory(companyId);
    },

    async getRemaining(companyId: string): Promise<number> {
      if (redisAvailable) {
        return getRemainingRedis(companyId);
      }
      return getRemainingMemory(companyId);
    },

    async reset(companyId: string): Promise<void> {
      if (redisAvailable) {
        return resetRedis(companyId);
      }
      return resetMemory(companyId);
    },

    getStatus(): RateLimiterStatus {
      if (redisAvailable) {
        return { type: "redis", connected: true };
      }
      return { type: "memory", connected: true };
    },
  };
}

// Singleton instance
let rateLimiterInstance: RateLimiter | null = null;

export function getRateLimiter(): RateLimiter {
  if (!rateLimiterInstance) {
    rateLimiterInstance = createRateLimiter();
  }
  return rateLimiterInstance;
}

/**
 * Cleanup old in-memory entries periodically
 */
function cleanupMemoryStore(): void {
  const now = Date.now();
  const windowStart = now - WINDOW_SIZE_MS;

  for (const [companyId, entry] of memoryStore.entries()) {
    entry.timestamps = entry.timestamps.filter(ts => ts > windowStart);
    if (entry.timestamps.length === 0) {
      memoryStore.delete(companyId);
    }
  }
}

// Run cleanup every 5 minutes
setInterval(cleanupMemoryStore, 5 * 60 * 1000);

export const whatsappRateLimiter = {
  createRateLimiter,
  getRateLimiter,
  getStatus,
};
