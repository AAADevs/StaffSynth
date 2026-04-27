import { ZKTecoService } from './zkteco-service.ts';

async function runTest(targetUserId) {
    const service = new ZKTecoService();
    
    // Explicitly update config for your K50 device
    const ip = process.env.BIOMETRIC_DEVICE_IP || "58.65.211.117";
    const port = parseInt(process.env.BIOMETRIC_DEVICE_PORT || "4370");
    service.updateDeviceConfig(ip, port, "K50");

    console.log(`--- Connecting to ${ip}:${port} (Model: K50) ---`);

    try {
        const status = await service.checkDeviceStatus();
        if (!status.isOnline) {
            console.error("❌ Device is unreachable. Check your network/firewall.");
            return;
        }
        // console.log("✅ Device Online. Firmware:", status.firmwareVersion);

        console.log("Fetching records...");
        const allRecords = await service.fetchAttendanceRecords();
        
        const filtered = allRecords.filter(r => r.biometricUserId === targetUserId);

        console.log(`\n--- Results for User ID: ${targetUserId} ---`, filtered);
        if (filtered.length > 0) {
            console.table(filtered);
        } else {
            console.log("No records found for this user.");
            console.log(`Sample of first 5 IDs on device: ${allRecords.slice(0, 5).map(r => r.biometricUserId).join(', ')}`);
        }

    } catch (error) {
        console.error("Test failed:", error);
    }
}


const COMPANY_ID = "69a90b9164e34ef5df945daa";
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

async function fixAttendanceTimezones() {
  // 1. Get all affected employee IDs and dates from rawrecords
  const affectedLogs = await db.collection('rawrecords').find({
    companyId: COMPANY_ID,
    "rawPayload.recordTime": { $regex: /GMT-0700/ },
    employeeId: { $ne: null } // Ensure we have a valid DB employeeId
  }).toArray();

  console.log(`Found ${affectedLogs.length} affected raw logs.`);

  // 2. Create a unique set of Employee + Date combinations to update
  const tasks = new Map();
  affectedLogs.forEach(log => {
    const dateKey = log.punchTimeUTC.toISOString().split('T')[0];
    const taskKey = `${log.employeeId}_${dateKey}`;
    tasks.set(taskKey, { employeeId: log.employeeId, date: dateKey });
  });

  // 3. Update the AttendanceDays collection
  for (const [key, task] of tasks) {
    const startOfDay = new Date(`${task.date}T00:00:00Z`);
    const endOfDay = new Date(`${task.date}T23:59:59Z`);

    const result = await db.collection('attendancedays').updateMany(
      {
        companyId: COMPANY_ID,
        employeeId: task.employeeId,
        clockIn: { $gte: startOfDay, $lte: endOfDay },
        isLocked: false // Don't touch manual edits
      },
      [
        {
          $set: {
            clockIn: { $add: ["$clockIn", TWELVE_HOURS_MS] },
            clockOut: { 
              $cond: [
                { $gt: ["$clockOut", null] }, 
                { $add: ["$clockOut", TWELVE_HOURS_MS] }, 
                "$clockOut"
              ] 
            },
            lastPunchAt: {
              $cond: [
                { $gt: ["$clockOut", null] },
                { $add: ["$clockOut", TWELVE_HOURS_MS] },
                { $add: ["$clockIn", TWELVE_HOURS_MS] }
              ]
            },
            updatedAt: new Date(),
            "flags.timezoneCorrected": "MST_TO_PKT"
          }
        }
      ]
    );

    if (result.modifiedCount > 0) {
      console.log(`Fixed ${result.modifiedCount} record(s) for Employee ${task.employeeId} on ${task.date}`);
    }
  }
}

// fixAttendanceTimezones();

runTest('7');
