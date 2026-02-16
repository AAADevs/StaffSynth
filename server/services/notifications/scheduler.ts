import { storage } from "../../storage";
import { notificationService } from "./notification.service";
import { fromZonedTime } from "date-fns-tz";
import { getDateKey } from "../../utils/date-key";
import { getDerivedOpenSessions } from "../attendance-derived-sessions";

export interface MissingClockOutResult {
  checked: number;
  notified: number;
  errors: string[];
}

function getEmployeeDisplayName(employee: unknown, employeeId: number): string {
  const fallback = `Employee ${employeeId}`;
  if (typeof employee !== "object" || employee === null) return fallback;

  const record = employee as Record<string, unknown>;
  const fullName = typeof record.fullName === "string" ? record.fullName.trim() : "";
  if (fullName) return fullName;

  const displayName = typeof record.displayName === "string" ? record.displayName.trim() : "";
  if (displayName) return displayName;

  const firstName = typeof record.firstName === "string" ? record.firstName.trim() : "";
  const lastName = typeof record.lastName === "string" ? record.lastName.trim() : "";
  const combined = `${firstName} ${lastName}`.trim();
  if (combined) return combined;
  if (firstName) return firstName;

  return fallback;
}

export async function checkMissingClockOuts(): Promise<MissingClockOutResult> {
  const result: MissingClockOutResult = { checked: 0, notified: 0, errors: [] };

  try {
    const employees = await storage.getEmployees().catch(() => [] as any[]);
    const companyIds = Array.from(
      new Set(
        employees
          .map((employee: any) => String(employee?.companyId || "").trim())
          .filter((companyId: string) => companyId.length > 0)
      )
    );
    const openSessions: any[] = [];
    for (const companyId of companyIds) {
      const derived = await getDerivedOpenSessions(companyId, { limit: 2000 });
      openSessions.push(...derived);
    }

    if (!openSessions.length) return result;

    const now = new Date();

    for (const session of openSessions) {
      result.checked++;
      try {
        const companyId = String(session.companyId || "");
        if (!companyId || !session.clockInUTC) continue;

        const settings = await storage.getCompanySettings(companyId);
        const maxHours = Number(settings?.maxShiftDurationHours || 16);
        const cutoffMs = Math.max(1, maxHours) * 60 * 60 * 1000;
        const clockIn = new Date(session.clockInUTC);

        if (isNaN(clockIn.getTime())) continue;
        if (now.getTime() - clockIn.getTime() < cutoffMs) continue;

        const employeeId = Number(session.employeeId);
        const employee = await storage.getEmployee(employeeId, companyId).catch(() => null);
        const displayName = getEmployeeDisplayName(employee, employeeId);

        const dedupeHash = `MISSING_CLOCK_OUT:${employeeId}:${session.workDate || ""}`;

        await notificationService.createNotification({
          companyId,
          userId: null,
          type: "MISSING_CLOCK_OUT",
          title: "Missing Clock Out",
          message: `${displayName} has an open session since ${clockIn.toISOString()}`,
          meta: {
            employeeId,
            clockInUTC: clockIn.toISOString(),
            workDate: session.workDate || null,
          },
          priority: "normal",
          dedupeHash,
        });

        try {
          const { formatMissedPunchMessage } = await import("../integrations/whatsapp.service");
          const settingsTimezone = settings?.timezone || "UTC";
          const shiftEndTime = employee?.shift?.endTime || settings?.defaultShiftEndTime || "17:00";
          const workDateStr = session.workDate || getDateKey(clockIn);
          const shiftEndLocal = new Date(`${workDateStr}T${shiftEndTime}:00`);
          const shiftEndUTC = fromZonedTime(shiftEndLocal, settingsTimezone);
          const shiftEndDisplay = new Intl.DateTimeFormat("en-US", {
            timeZone: settingsTimezone,
            month: "short",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }).format(shiftEndUTC);

          const message = formatMissedPunchMessage({
            name: displayName,
            shiftEnd: shiftEndDisplay,
          });
          await notificationService.sendWhatsApp({
            companyId,
            eventType: "missed",
            text: message,
            payload: { employeeId, workDate: workDateStr, shiftEnd: shiftEndDisplay },
          });
        } catch (err) {
          console.error("[WhatsApp] missed punch send failed", err);
        }

        result.notified++;
      } catch (err: any) {
        result.errors.push(err?.message || String(err));
      }
    }
  } catch (err: any) {
    result.errors.push(err?.message || String(err));
  }

  return result;
}

let schedulerHandle: NodeJS.Timeout | null = null;
let isRunning = false;

export function startMissingClockOutScheduler(intervalMs: number = 30 * 60 * 1000): void {
  if (schedulerHandle) return;

  schedulerHandle = setInterval(async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      await checkMissingClockOuts();
    } catch (err) {
      console.error("[Notifications] Missing clock-out scheduler error", err);
    } finally {
      isRunning = false;
    }
  }, intervalMs);
}

export function stopMissingClockOutScheduler(): void {
  if (schedulerHandle) {
    clearInterval(schedulerHandle);
    schedulerHandle = null;
  }
}
