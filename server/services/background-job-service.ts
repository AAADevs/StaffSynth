/**
 * Background Job Service
 * Centralized service for managing background jobs
 */

import { inactivityDetectionService } from './inactivity-detection-service';
import { autoCloseService } from './auto-close-service';

class BackgroundJobService {
  private inactivityJobInterval: NodeJS.Timeout | null = null;
  private autoCloseJobInterval: NodeJS.Timeout | null = null;
  private isShuttingDown: boolean = false;

  /**
   * Start the inactivity detection job
   * @param intervalMs Interval in milliseconds (default: 6 hours = 21600000 ms)
   */
  startInactivityJob(intervalMs: number = 6 * 60 * 60 * 1000): void {
    if (this.inactivityJobInterval) {
      console.log('[BackgroundJob] Inactivity job already running');
      return;
    }

    console.log(`[BackgroundJob] Starting inactivity detection job (interval: ${intervalMs / 1000 / 60} minutes)`);

    // Run immediately on startup
    this.runInactivityCheck();

    // Then run on interval
    this.inactivityJobInterval = setInterval(() => {
      if (!this.isShuttingDown) {
        this.runInactivityCheck();
      }
    }, intervalMs);
  }

  /**
   * Stop the inactivity detection job
   */
  stopInactivityJob(): void {
    if (this.inactivityJobInterval) {
      clearInterval(this.inactivityJobInterval);
      this.inactivityJobInterval = null;
      console.log('[BackgroundJob] Inactivity job stopped');
    }
  }

  /**
   * Run inactivity check manually
   */
  private async runInactivityCheck(): Promise<void> {
    try {
      console.log('[BackgroundJob] Running inactivity check...');
      const startTime = Date.now();
      
      const result = await inactivityDetectionService.checkAndMarkInactiveEmployees();
      
      const duration = Date.now() - startTime;
      console.log(
        `[BackgroundJob] Inactivity check completed in ${duration}ms: ` +
        `Checked ${result.checked} employees, marked ${result.marked} as absent`
      );
      
      if (result.errors.length > 0) {
        console.warn(`[BackgroundJob] Inactivity check had ${result.errors.length} errors:`, result.errors.slice(0, 5));
      }
    } catch (error: any) {
      console.error('[BackgroundJob] Error running inactivity check:', error);
    }
  }

  /**
   * Start the auto-close job
   * @param intervalMs Interval in milliseconds (default: 6 hours = 21600000 ms)
   */
  startAutoCloseJob(intervalMs: number = 6 * 60 * 60 * 1000): void {
    if (this.autoCloseJobInterval) {
      console.log('[BackgroundJob] Auto-close job already running');
      return;
    }

    console.log(`[BackgroundJob] Starting auto-close job (interval: ${intervalMs / 1000 / 60} minutes)`);

    // Run immediately on startup
    this.runAutoCloseCheck();

    // Then run on interval
    this.autoCloseJobInterval = setInterval(() => {
      if (!this.isShuttingDown) {
        this.runAutoCloseCheck();
      }
    }, intervalMs);
  }

  /**
   * Stop the auto-close job
   */
  stopAutoCloseJob(): void {
    if (this.autoCloseJobInterval) {
      clearInterval(this.autoCloseJobInterval);
      this.autoCloseJobInterval = null;
      console.log('[BackgroundJob] Auto-close job stopped');
    }
  }

  /**
   * Run auto-close check manually
   */
  private async runAutoCloseCheck(): Promise<void> {
    try {
      console.log('[BackgroundJob] Running auto-close check...');
      const startTime = Date.now();
      
      const result = await autoCloseService.checkAndCloseExceededSessions();
      
      const duration = Date.now() - startTime;
      console.log(
        `[BackgroundJob] Auto-close check completed in ${duration}ms: ` +
        `Checked ${result.checked} sessions, closed ${result.closed}`
      );
      
      if (result.errors.length > 0) {
        console.warn(`[BackgroundJob] Auto-close check had ${result.errors.length} errors:`, result.errors.slice(0, 5));
      }
    } catch (error: any) {
      console.error('[BackgroundJob] Error running auto-close check:', error);
    }
  }

  /**
   * Graceful shutdown - stop all background jobs
   */
  shutdown(): void {
    console.log('[BackgroundJob] Shutting down background jobs...');
    this.isShuttingDown = true;
    this.stopInactivityJob();
    this.stopAutoCloseJob();
    console.log('[BackgroundJob] All background jobs stopped');
  }
}

export const backgroundJobService = new BackgroundJobService();

