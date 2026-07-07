import { Role } from "@prisma/client";

type CachedRbac = {
  isElevated: boolean;
  permissions: string[];
  systemRole: Role | null;
  expiresAt: number;
};

const RBAC_CACHE_TTL_MS = 60_000;
const cache = new Map<string, CachedRbac>();

function cacheKey(tenantId: string, userId: string) {
  return `${tenantId}:${userId}`;
}

export function getCachedRbac(tenantId: string, userId: string): CachedRbac | null {
  const key = cacheKey(tenantId, userId);
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry;
}

export function setCachedRbac(
  tenantId: string,
  userId: string,
  value: Omit<CachedRbac, "expiresAt">,
) {
  cache.set(cacheKey(tenantId, userId), {
    ...value,
    expiresAt: Date.now() + RBAC_CACHE_TTL_MS,
  });
}

export function invalidateRbacCache(tenantId: string, userId?: string) {
  if (userId) {
    cache.delete(cacheKey(tenantId, userId));
    return;
  }

  const prefix = `${tenantId}:`;
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) {
      cache.delete(key);
    }
  }
}
