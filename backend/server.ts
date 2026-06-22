import http from 'http';
import app from './app';
import { socketService } from './src/services/socket.service';
import { initAttendanceWorker } from './src/services/queue.service';
import { startAttendanceSchedulers } from './src/attendance/attendance-scheduler.service';
import { restoreActiveEmployeeAttendance } from './modules/employee/employee-archive.service';
import { prisma } from './src/services/prisma.service';
import logger from './src/common/logger';
import dotenv from 'dotenv';

dotenv.config();

const port = process.env.PORT || 5000;
const server = http.createServer(app);

// Initialize Socket.io
socketService.init(server);

initAttendanceWorker();

server.listen(port, async () => {
  logger.info(`Server is running on port ${port}`);

  try {
    const { subscriptionPlanService } = await import(
      "./modules/subscription-plans/subscription-plan.service"
    );
    await subscriptionPlanService.initializeDefaultPlans();
    logger.info("Subscription plans initialized");
  } catch (error) {
    logger.error("Failed to initialize subscription plans", error);
  }

  try {
    const { startWhatsAppQueueScheduler } = await import(
      "./src/integrations/whatsapp.service"
    );
    startWhatsAppQueueScheduler();
    logger.info("WhatsApp queue scheduler started");
  } catch (error) {
    logger.error("Failed to start WhatsApp scheduler", error);
  }

  try {
    startAttendanceSchedulers();
    logger.info('Attendance schedulers started');
  } catch (error) {
    logger.error('Failed to start attendance schedulers', error);
  }

  try {
    const tenants = await prisma.tenant.findMany({ select: { id: true } });
    let restored = 0;
    for (const tenant of tenants) {
      const result = await restoreActiveEmployeeAttendance(tenant.id);
      restored += result.attendanceRestored;
    }
    if (restored > 0) {
      logger.info(`Restored ${restored} attendance row(s) hidden by legacy archive flags`);
    }
  } catch (error) {
    logger.error('Attendance restore check failed', error);
  }
});
