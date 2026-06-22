import ZKLib from "node-zklib";
import { prisma } from "./prisma.service";
import { socketService } from "./socket.service";
import { AttendanceService } from "../../modules/attendance/attendance.service";
import logger from "../common/logger";

const attendanceService = new AttendanceService();

export class ZKService {
  private static instance: ZKService;

  private constructor() {}

  public static getInstance(): ZKService {
    if (!ZKService.instance) {
      ZKService.instance = new ZKService();
    }
    return ZKService.instance;
  }

  public async fetchAttendance(deviceId: string) {
    const delay = (ms: number) => new Promise((res) => setTimeout(res, ms));
    const device = await prisma.device.findUnique({
      where: { id: deviceId },
      include: { tenant: true },
    });

    if (!device || !device.isActive) {
      logger.warn(`Device ${deviceId} not found or inactive.`);
      return;
    }

    // Load Tenant Settings once per sync to avoid repeated DB calls in the loop
    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId: device.tenantId },
    });

    const zkInstance = new ZKLib(device.ip, device.port, 10000, 4000);

    try {
      await zkInstance.createSocket();
      const attendance = await zkInstance.getAttendances();

      if (attendance && attendance.data) {
        // FILTER: You can toggle between "User 7" and "All" here
        const targetLogs = attendance.data.filter(
          (log: any) => log.deviceUserId.toString() === "2" ||log.userId?.toString() ,
        );

        console.log(
          `Found ${targetLogs.length} logs for User ID 7 on ${device.name}`,
        );

        for (const record of targetLogs) {
          // Pass the settings down to the record processor
          await this.processRecord(record, device, settings);
          await delay(10);
        }
      }

      await prisma.device.update({
        where: { id: deviceId },
        data: { lastOnline: new Date() },
      });
    } catch (error) {
      logger.error(`Error connecting to device ${device.name}:`, error);
    } finally {
      try {
        await zkInstance.disconnect();
      } catch (e) {}
    }
  }

  private async processRecord(record: any, device: any, settings: any) {
    const { deviceUserId, recordTime, state } = record;
    const mId = deviceUserId.toString();
    const timestampDate = new Date(recordTime);

    try {
      // 1. Find Employee Linked to this Biometric ID
      const employee = await prisma.employee.findUnique({
        where: {
          tenantId_deviceUserId: {
            tenantId: device.tenantId,
            deviceUserId: mId,
          },
        },
      });

      console.log(
        `Processing punch for Device User ID ${mId} (${employee ? employee?.firstName : "No Employee"}) at ${timestampDate.toISOString()}`,
        employee?.id,
      );
      // 2. Upsert Raw Punch (Prevents duplicates)
      const punch = await prisma.rawPunch.upsert({
        where: {
          deviceUserId_timestamp_tenantId: {
            deviceUserId: mId,
            timestamp: timestampDate,
            tenantId: device.tenantId,
          },
        },
        update: {
          employeeId: employee ? employee.id : "",
        },
        create: {
          employeeId: employee ? employee.id : "",
          deviceUserId: mId,
          timestamp: timestampDate,
          deviceName: device.name,
          tenantId: device.tenantId,
          punchType: state ?? 0,
          isProcessed: false,
        },
      });

      // 3. Process to Attendance only if NEW and Employee exists
      if (!punch.isProcessed && employee) {
        socketService.emitToTenant(device.tenantId, "new_punch", punch);
        // Pass settings to attendance service for timezone/rule handling
        await attendanceService.processRawPunch(punch, settings);
      }
    } catch (error) {
      logger.error(`Failed to process punch for machine user ${mId}:`, error);
    }
  }
}

export const zkService = ZKService.getInstance();
