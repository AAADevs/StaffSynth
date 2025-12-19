/**
 * Policy Cache Service
 * Provides in-memory caching for company policies with TTL and safe invalidation
 */

interface CachedPolicy {
  policy: CompanyPolicy;
  timestamp: number;
  ttl: number; // Time to live in milliseconds
}

interface CompanyPolicy {
  workingDays: {
    monday: boolean;
    tuesday: boolean;
    wednesday: boolean;
    thursday: boolean;
    friday: boolean;
    saturday: boolean;
    sunday: boolean;
  };
  defaultShiftStartTime: string;
  defaultShiftEndTime: string;
  companyId: string;
}

class PolicyCacheService {
  private cache: Map<string, CachedPolicy>;
  private defaultTTL: number = 5 * 60 * 1000; // 5 minutes

  constructor() {
    this.cache = new Map();
    
    // Cleanup expired entries every minute
    setInterval(() => {
      this.cleanupExpired();
    }, 60 * 1000);
  }

  /**
   * Get cached policy or return null if not cached or expired
   */
  getPolicy(companyId: string): CompanyPolicy | null {
    const cached = this.cache.get(companyId);
    
    if (!cached) {
      return null;
    }

    // Check if expired
    const now = Date.now();
    if (now - cached.timestamp > cached.ttl) {
      this.cache.delete(companyId);
      return null;
    }

    return cached.policy;
  }

  /**
   * Cache a policy with TTL
   */
  setPolicy(companyId: string, policy: CompanyPolicy, ttl?: number): void {
    const cacheEntry: CachedPolicy = {
      policy,
      timestamp: Date.now(),
      ttl: ttl || this.defaultTTL,
    };

    this.cache.set(companyId, cacheEntry);
  }

  /**
   * Invalidate cache for a specific company
   */
  invalidatePolicy(companyId: string): void {
    this.cache.delete(companyId);
  }

  /**
   * Invalidate cache for all companies
   */
  invalidateAll(): void {
    this.cache.clear();
  }

  /**
   * Cleanup expired entries
   */
  private cleanupExpired(): void {
    const now = Date.now();
    const expired: string[] = [];

    for (const [companyId, cached] of this.cache.entries()) {
      if (now - cached.timestamp > cached.ttl) {
        expired.push(companyId);
      }
    }

    expired.forEach(companyId => this.cache.delete(companyId));
  }

  /**
   * Get cache statistics (for debugging)
   */
  getStats(): { size: number; entries: string[] } {
    return {
      size: this.cache.size,
      entries: Array.from(this.cache.keys()),
    };
  }
}

export const policyCacheService = new PolicyCacheService();
export type { CompanyPolicy };

