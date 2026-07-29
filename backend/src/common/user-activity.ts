import { prisma } from "../services/prisma.service";

/** Users with activity within this window are considered "online". */
export const ONLINE_USER_THRESHOLD_MINUTES = 15;

/** Minimum gap between DB writes per user during API traffic. */
const ACTIVITY_TOUCH_DEBOUNCE_MS = 5 * 60 * 1000;

const lastTouchByUserId = new Map<string, number>();

export function getOnlineSinceDate(now = new Date()) {
  return new Date(now.getTime() - ONLINE_USER_THRESHOLD_MINUTES * 60 * 1000);
}

export function touchUserActivity(userId: string) {
  const now = Date.now();
  const lastTouch = lastTouchByUserId.get(userId) ?? 0;
  if (now - lastTouch < ACTIVITY_TOUCH_DEBOUNCE_MS) return;

  lastTouchByUserId.set(userId, now);
  prisma.user
    .update({
      where: { id: userId },
      data: { lastActiveAt: new Date() },
    })
    .catch(() => {
      lastTouchByUserId.delete(userId);
    });
}

export async function markUserLoggedIn(userId: string) {
  lastTouchByUserId.set(userId, Date.now());
  return prisma.user.update({
    where: { id: userId },
    data: { lastActiveAt: new Date() },
  });
}

export async function markUserLoggedOut(userId: string) {
  lastTouchByUserId.delete(userId);
  return prisma.user.update({
    where: { id: userId },
    data: { lastActiveAt: null },
  });
}
