// import { Queue, Worker, Job } from 'bullmq';
// import { zkService } from './zk.service';
// import { prisma } from './prisma.service';
// import logger from '../common/logger';
// import IORedis from 'ioredis';

// const connection = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
//   maxRetriesPerRequest: null,
// });

// export const attendanceQueue = new Queue('attendance_fetching', { connection });

// export const initAttendanceWorker = () => {
//   const worker = new Worker(
//     'attendance_fetching',
//     async (job: Job) => {
//       const { deviceId } = job.data;
//       logger.info(`Starting attendance fetch for device: ${deviceId}`);
//       await zkService.fetchAttendance(deviceId);
//     },
//     { connection }
//   );

//   worker.on('completed', (job) => {
//     logger.info(`Fetch job completed for device: ${job.data.deviceId}`);
//   });

//   worker.on('failed', (job, err) => {
//     logger.error(`Fetch job failed for device: ${job?.data.deviceId}`, err);
//   });
// };

// export const scheduleAttendanceFetching = async () => {
//   // Clear existing repeatable jobs first
//   const repeatableJobs = await attendanceQueue.getRepeatableJobs();
//   for (const job of repeatableJobs) {
//     await attendanceQueue.removeRepeatableByKey(job.key);
//   }

//   const devices = await prisma.device.findMany({ where: { isActive: true } });

//   for (const device of devices) {
//     await attendanceQueue.add(
//       `fetch_${device.id}`,
//       { deviceId: device.id },
//       {
//         repeat: {
//           pattern: '*/5 * * * *', // every 5 minutes
//         },
//         jobId: device.id,
//       }
//     );
//   }
// };


import { zkService } from './zk.service';
import { prisma } from './prisma.service';
import logger from '../common/logger';

// No Redis/BullMQ for now
export const initAttendanceWorker = () => {
  logger.info('Attendance worker initialized in "Direct Mode" (No Redis)');
};

export const scheduleAttendanceFetching = async () => {
  try {
    logger.info('Starting manual attendance synchronization...');
    
    // Get all active devices
    const devices = await prisma.device.findMany({ 
      where: { isActive: true } 
    });

    if (devices.length === 0) {
      logger.info('No active devices found to sync.');
      return;
    }

    // Process each device one by one
    for (const device of devices) {
      try {
        logger.info(`Fetching attendance for device: ${device.name} (${device.ip})`);
        await zkService.fetchAttendance(device.id);
      } catch (err) {
        logger.error(`Failed to fetch from device ${device.id}:`, err);
      }
    }
    
    logger.info('Manual synchronization complete.');
  } catch (error) {
    logger.error('Error in scheduleAttendanceFetching:', error);
  }
};
