# MongoDB Index Analysis & Optimization Report

## 🔴 Critical Performance Issues Identified

### 1. **Inefficient Duplicate Detection (CRITICAL)**
**Location:** `server/services/biometric-device-service.ts:493`
```typescript
const existingRecords = await storage.getAllAttendanceRecords(companyId);
const existingRecord = existingRecords.find((rec: any) => 
  rec.deviceLogHash === deviceLogHash
);
```

**Problem:**
- Loads **ALL** attendance records for a company into memory
- Performs in-memory search for duplicate `deviceLogHash`
- O(n) scan on potentially millions of records
- Blocks sync operations

**Solution:**
- Use direct MongoDB query: `AttendanceRecordModel.findOne({ deviceLogHash, companyId })`
- Index: `{ deviceLogHash: 1, companyId: 1 }` (unique, sparse) ✅ **CREATED**

---

### 2. **Missing Index for Employee-Date Queries**
**Location:** `server/storage.ts:1888-1910` - `getAllAttendanceRecords()`
```typescript
const records = await AttendanceRecordModel.find(filter)
  .select('+attendanceStatus')
  .sort({ clockIn: -1 });
```

**Problem:**
- Sorts by `clockIn` without proper index
- Full collection scan for large datasets
- No optimization for employee-specific queries

**Solution:**
- Index: `{ companyId: 1, employeeId: 1, clockIn: -1 }` ✅ **CREATED**

---

### 3. **Active Sessions Query Without Index**
**Location:** `server/storage.ts:2335-2343` - Dashboard active sessions
```typescript
const activeSessionsRecordsForCount = await AttendanceRecordModel.find({
  companyId,
  clockOut: null,
  biometricStatus: "success",
  attendanceStatus: { $nin: ["absent", "paid_leave"] }
}).select('employeeId');
```

**Problem:**
- Queries `clockOut: null` without index
- Scans all records to find active sessions
- Called frequently for dashboard updates

**Solution:**
- Partial index: `{ companyId: 1, clockOut: 1, clockIn: -1 }` where `clockOut: null` ✅ **CREATED**

---

### 4. **Date Range Queries Inefficient**
**Location:** `server/routes.ts:1651-1652` - Month/Year filtering
```typescript
if (month && year) {
  // Filter by month and year
}
```

**Problem:**
- Client-side filtering after fetching all records
- Should use `workDate` field with proper index
- No database-level date range optimization

**Solution:**
- Index: `{ companyId: 1, workDate: 1, employeeId: 1 }` ✅ **CREATED**

---

### 5. **Duplicate Punch Detection Missing**
**Location:** `server/services/biometric-device-service.ts` - Sync logic

**Problem:**
- No database-level duplicate punch prevention
- Same employee punching multiple times in quick succession
- Risk of duplicate records even with `deviceLogHash` check

**Solution:**
- Index: `{ employeeId: 1, companyId: 1, clockIn: 1, deviceId: 1 }` ✅ **CREATED**
- Application should check: same employee + same device + clockIn within 2-minute window

---

## ✅ Indexes Created

### **Attendance Records** (10 indexes)
1. ✅ `deviceLogHash + companyId` (unique, sparse) - **Prevents duplicate device log processing**
2. ✅ `companyId + employeeId + clockIn` - **Employee attendance chronological**
3. ✅ `companyId + workDate + employeeId` - **Daily attendance reports**
4. ✅ `companyId + clockOut + clockIn` (partial: clockOut=null) - **Active sessions**
5. ✅ `employeeId + companyId + clockIn + deviceId` - **Duplicate punch detection**
6. ✅ `companyId + shiftStartDatetime + shiftEndDatetime` - **Overnight shift queries**
7. ✅ `companyId + stateMachineState + workDate` - **State machine queries**
8. ✅ `companyId + attendanceStatus + workDate` - **Status-based reports**
9. ✅ `companyId + source + createdAt` - **Source tracking**
10. ✅ `companyId + clockIn + clockOut` - **Time range queries**

### **Biometric Devices** (5 indexes)
1. ✅ `deviceId + companyId` (unique) - **Unique device per company**
2. ✅ `companyId + isActive + connectionStatus` - **Active devices**
3. ✅ `pushDeviceId` (unique, sparse) - **Push device lookup**
4. ✅ `companyId + connectionStatus + lastSeenAt` - **Connection status monitoring**
5. ✅ `companyId + isOnline + lastSeenAt` - **Online devices**

### **Employees** (6 indexes)
1. ✅ `employeeId + companyId` (unique) - **Unique employee per company**
2. ✅ `biometricId + companyId` (unique, sparse) - **Biometric ID lookup**
3. ✅ `companyId + status + departmentId` - **Active employees by department**
4. ✅ `companyId + shiftId + status` - **Employees by shift**
5. ✅ `companyId + firstName + lastName` - **Employee name search**
6. ✅ `email + companyId` (unique, sparse) - **Email lookup**

### **Device Sync Logs** (5 indexes + TTL)
1. ✅ `deviceId + companyId + startedAt` - **Device sync history**
2. ✅ `companyId + status + startedAt` (partial: failed) - **Failed syncs monitoring**
3. ✅ `companyId + syncType + startedAt` - **Sync type queries**
4. ✅ `startedAt` (TTL: 90 days) - **Auto-delete old logs**
5. ✅ `companyId + startedAt` - **Chronological sync logs**

### **Payroll Records** (3 indexes)
1. ✅ `employeeId + companyId + payPeriodStart` - **Employee payroll history**
2. ✅ `companyId + payPeriodStart + payPeriodEnd` - **Pay period queries**
3. ✅ `companyId + status + payPeriodStart` - **Payroll status filtering**

### **Employee Loans** (2 indexes)
1. ✅ `employeeId + companyId + status` - **Active loans per employee**
2. ✅ `companyId + startDate` - **Company loans by date**

### **Leaves** (3 indexes)
1. ✅ `companyId + employeeId + startDate` - **Employee leaves**
2. ✅ `companyId + startDate + endDate` - **Date range queries (overlapping leaves)**
3. ✅ `companyId + status + startDate` (partial: pending) - **Pending leave approvals**

---

## 📊 Expected Performance Improvements

| Query Type | Before | After | Improvement |
|------------|--------|-------|-------------|
| Duplicate detection | Full scan | Index lookup | **100-1000x faster** |
| Employee attendance | Full scan | Index scan | **10-100x faster** |
| Active sessions | Full scan | Partial index | **50-200x faster** |
| Daily reports | Full scan | Index scan | **10-50x faster** |
| Device sync history | Full scan | Index scan | **10-50x faster** |

---

## 🚨 Required Code Changes

### 1. Fix Duplicate Detection Query

**File:** `server/services/biometric-device-service.ts:493`

**Current (SLOW):**
```typescript
const existingRecords = await storage.getAllAttendanceRecords(companyId);
const existingRecord = existingRecords.find((rec: any) => 
  rec.deviceLogHash === deviceLogHash
);
```

**Fix (FAST):**
```typescript
const existingRecord = await AttendanceRecordModel.findOne({
  deviceLogHash,
  companyId
}).lean();
```

**Impact:** Eliminates full collection scan, uses index lookup

---

### 2. Optimize Dashboard Queries

**File:** `server/storage.ts:2309-2343`

**Current:**
```typescript
const presentTodayRecords = await AttendanceRecordModel.find({
  companyId,
  clockOut: null,
  // ...
});
```

**Optimization:** Ensure partial index is used by querying `clockOut: null` first:
```typescript
const presentTodayRecords = await AttendanceRecordModel.find({
  companyId,
  clockOut: null, // Uses partial index
  biometricStatus: "success",
  attendanceStatus: { $nin: ["absent", "paid_leave"] }
}).select('employeeId').hint('idx_attendance_active_sessions');
```

---

## 🔒 Data Integrity Improvements

### 1. **Database-Level Duplicate Prevention**
- Unique index on `deviceLogHash + companyId` prevents duplicate device logs
- Unique index on `biometricId + companyId` prevents duplicate employee-device mapping
- Unique index on `deviceId + companyId` prevents duplicate devices

### 2. **Query Consistency**
- All time-based queries use indexed fields (`clockIn`, `workDate`, `startedAt`)
- All multi-tenant queries include `companyId` first in compound indexes
- Partial indexes ensure only relevant records are indexed

---

## 📝 Deployment Instructions

### 1. **Run Index Creation Script**
```bash
# Connect to MongoDB
mongosh "mongodb://localhost:27017/staffsynth"

# Load and run index script
load("mongodb-indexes.js")
```

### 2. **Monitor Index Build Progress**
```javascript
// Check background index builds
db.currentOp({
  '$or': [
    { op: 'command', 'command.createIndexes': { $exists: true } }
  ]
})

// Verify indexes created
db.attendance_records.getIndexes()
db.biometric_devices.getIndexes()
```

### 3. **Verify Index Usage**
```javascript
// Explain query to see index usage
db.attendance_records.find({
  deviceLogHash: "abc123...",
  companyId: "company1"
}).explain("executionStats")

// Should show: "stage": "IXSCAN" with index: "idx_attendance_deviceloghash_unique"
```

---

## ⚠️ Important Notes

1. **Index Creation Time:**
   - Large collections may take hours to build indexes
   - All indexes use `background: true` to avoid blocking operations
   - Monitor `db.currentOp()` during creation

2. **Storage Impact:**
   - Indexes require additional disk space (~20-30% of collection size)
   - TTL index on sync logs will auto-delete old data (90 days)

3. **Query Optimization:**
   - Always include `companyId` first in queries for multi-tenant efficiency
   - Use `hint()` to force specific index if query planner chooses wrong index
   - Monitor slow queries: `db.setProfilingLevel(1, { slowms: 100 })`

4. **Maintenance:**
   - Rebuild indexes periodically: `db.attendance_records.reIndex()`
   - Monitor index usage: `db.attendance_records.aggregate([{ $indexStats: {} }])`
   - Remove unused indexes to save space

---

## ✅ Validation Checklist

- [ ] All indexes created successfully
- [ ] Duplicate detection query updated to use index
- [ ] Dashboard queries optimized
- [ ] Monitor query performance improvements
- [ ] Verify TTL index working (check sync logs deletion after 90 days)
- [ ] Test duplicate prevention (try inserting duplicate deviceLogHash)
- [ ] Monitor index size and storage usage

---

## 📈 Monitoring Queries

```javascript
// Check index sizes
db.stats()
db.attendance_records.stats()

// Check slow queries
db.system.profile.find().sort({ ts: -1 }).limit(10)

// Check index usage stats
db.attendance_records.aggregate([{ $indexStats: {} }])
```

---

**Total Indexes Created: 34**
**Critical Indexes: 3 (duplicate prevention)**
**TTL Indexes: 1 (sync logs cleanup)**
**Partial Indexes: 3 (filtered indexes)**

