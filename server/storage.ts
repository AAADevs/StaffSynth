// MongoDB Storage Implementation
import { mongoose } from "./db";
import * as bcrypt from "bcrypt";

// Define MongoDB-compatible interfaces with proper null handling
interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  password?: string | null;
  profileImageUrl?: string | null;
  role: string;
  employeeId?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

interface Employee {
  id: number;
  employeeId: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  position?: string | null;
  departmentId?: number | null;
  shiftId?: number | null;
  biometricId?: string | null;
  status: string;
  hireDate?: Date | null;
  salary?: number | null;
  bitrix24Id?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface Department {
  id: number;
  name: string;
  description?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface Shift {
  id: number;
  name: string;
  startTime: string;
  endTime: string;
  description?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface AttendanceRecord {
  id: number;
  employeeId: number;
  clockIn: Date;
  clockOut?: Date | null;
  biometricStatus?: string | null;
  deviceId?: string | null;
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface Subscription {
  id: number;
  userId: string;
  planType: string;
  status: string;
  startDate: Date;
  expiryDate: Date;
  monthlyPrice?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Type aliases for compatibility
type InsertEmployee = Omit<Employee, 'id' | 'createdAt' | 'updatedAt'>;
type InsertDepartment = Omit<Department, 'id' | 'createdAt' | 'updatedAt'>;
type InsertShift = Omit<Shift, 'id' | 'createdAt' | 'updatedAt'>;
type InsertAttendanceRecord = Omit<AttendanceRecord, 'id' | 'createdAt' | 'updatedAt'>;
type InsertSubscription = Omit<Subscription, 'id' | 'createdAt' | 'updatedAt'>;
type UpsertUser = Partial<User> & { id: string };
type EmployeeWithDepartment = Employee & { department: Department | null; shift: Shift | null };
type AttendanceWithEmployee = AttendanceRecord & { employee: Employee | null };
type PayrollRecordWithEmployee = any;
type PayrollRecord = any;
type InsertPayrollRecord = any;
type SyncLog = any;
type InsertSyncLog = any;
type DeviceStatus = any;
type InsertDeviceStatus = any;
type CompanySettings = any;
type InsertCompanySettings = any;
type BiometricDevice = any;
type InsertBiometricDevice = any;
type DeviceSyncLog = any;
type InsertDeviceSyncLog = any;

// MongoDB Schemas
const UserSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  password: { type: String },
  profileImageUrl: { type: String },
  role: { type: String, default: "user" },
  employeeId: { type: Number },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const EmployeeSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  employeeId: { type: String, required: true, unique: true },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  phone: { type: String },
  position: { type: String },
  departmentId: { type: Number },
  shiftId: { type: Number },
  biometricId: { type: String },
  status: { type: String, default: "active" },
  bitrix24Id: { type: String },
  photoUrl: { type: String },
  // Payroll fields - Using Number type for proper numeric storage and calculations
  basicSalary: { type: Number, default: 0, required: false },
  medicalAllowance: { type: Number, default: 0, required: false },
  transportationAllowance: { type: Number, default: 0, required: false },
  hourlyRate: { type: Number, default: null, required: false },
  monthlySalary: { type: Number, default: null, required: false },
  salaryType: { type: String, enum: ["monthly", "hourly"], default: "monthly", required: false },
  overtimeRate: { type: Number, default: 1.5, required: false },
  monthlyTaxDeduction: { type: Number, default: null, required: false },
  currency: { type: String, default: "PKR", required: false },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}, {
  // Ensure all fields are saved even if undefined
  strict: true,
  // Don't remove undefined fields
  minimize: false
});

const DepartmentSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  name: { type: String, required: true },
  description: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const ShiftSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  name: { type: String, required: true },
  startTime: { type: String, required: true },
  endTime: { type: String, required: true },
  description: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const AttendanceRecordSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  employeeId: { type: Number, required: true },
  clockIn: { type: Date, required: true },
  clockOut: { type: Date },
  biometricStatus: { type: String },
  deviceId: { type: String },
  notes: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const SubscriptionSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  userId: { type: String, required: true },
  planType: { type: String, required: true },
  status: { type: String, required: true },
  startDate: { type: Date, required: true },
  expiryDate: { type: Date, required: true },
  monthlyPrice: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const CompanySettingsSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true, default: 1 },
  companyName: { type: String, required: true },
  address: { type: String },
  city: { type: String },
  state: { type: String },
  zipCode: { type: String },
  country: { type: String },
  phone: { type: String },
  email: { type: String },
  website: { type: String },
  taxId: { type: String },
  logoUrl: { type: String },
  // System settings
  defaultCurrency: { type: String, default: "PKR" },
  zktecoDeviceType: { type: String },
  zktecoDeviceIp: { type: String },
  zktecoDevicePort: { type: Number, default: 4370 },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false
});

// Create models
const UserModel = mongoose.model('User', UserSchema);
const EmployeeModel = mongoose.model('Employee', EmployeeSchema);
const DepartmentModel = mongoose.model('Department', DepartmentSchema);
const ShiftModel = mongoose.model('Shift', ShiftSchema);
const AttendanceRecordModel = mongoose.model('AttendanceRecord', AttendanceRecordSchema);
const SubscriptionModel = mongoose.model('Subscription', SubscriptionSchema);
const CompanySettingsModel = mongoose.model('CompanySettings', CompanySettingsSchema);

// Biometric Device Schema
const BiometricDeviceSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  // Device Identification
  deviceName: { type: String, required: true },
  deviceId: { type: String, required: true, unique: true },
  deviceModel: { type: String, required: true },
  deviceType: { type: String, default: "ZKTeco" },
  
  // Connectivity
  connectionType: { type: String, default: "Ethernet" },
  ipAddress: { type: String },
  gatewayIp: { type: String },
  dhcpEnabled: { type: Boolean, default: false },
  port: { type: Number, required: true, default: 4370 },
  protocol: { type: String, default: "TCP/IP" },
  timeout: { type: Number, default: 10000 },
  retryCount: { type: Number, default: 3 },
  retryDelay: { type: Number, default: 1000 },
  
  // Authentication & Security
  adminUsername: { type: String },
  adminPassword: { type: String }, // Will be encrypted
  authenticationKey: { type: String },
  encryptionEnabled: { type: Boolean, default: false },
  
  // Data Synchronization
  syncMode: { type: String, default: "scheduled" },
  syncInterval: { type: Number, default: 300 },
  syncFingerprints: { type: Boolean, default: true },
  syncFaceTemplates: { type: Boolean, default: false },
  syncCardTemplates: { type: Boolean, default: false },
  syncAttendanceLogs: { type: Boolean, default: true },
  lastSyncAt: { type: Date },
  lastSyncStatus: { type: String },
  lastSyncError: { type: String },
  conflictResolution: { type: String, default: "server_wins" },
  
  // Device Status
  isOnline: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  lastSeenAt: { type: Date },
  connectionStatus: { type: String, default: "disconnected" },
  
  // Device Information
  firmwareVersion: { type: String },
  serialNumber: { type: String },
  location: { type: String },
  branchId: { type: Number },
  departmentId: { type: Number },
  
  // Device Capabilities
  maxUserCapacity: { type: Number, default: 1000 },
  supportsFaceRecognition: { type: Boolean, default: false },
  supportsCardReader: { type: Boolean, default: false },
  supportsPassword: { type: Boolean, default: false },
  supportsAntiPassback: { type: Boolean, default: false },
  
  // Time & Access Settings
  timezone: { type: String, default: "UTC" },
  allowedShifts: [{ type: Number }],
  accessControlEnabled: { type: Boolean, default: false },
  
  // Metadata
  notes: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false
});

// Device Sync Log Schema
const DeviceSyncLogSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  deviceId: { type: Number, required: true },
  syncType: { type: String, required: true },
  status: { type: String, required: true },
  recordsProcessed: { type: Number, default: 0 },
  recordsCreated: { type: Number, default: 0 },
  recordsUpdated: { type: Number, default: 0 },
  recordsFailed: { type: Number, default: 0 },
  errorMessage: { type: String },
  startedAt: { type: Date, default: Date.now },
  completedAt: { type: Date },
  duration: { type: Number }
}, {
  strict: true,
  minimize: false
});

const BiometricDeviceModel = mongoose.model('BiometricDevice', BiometricDeviceSchema);
const DeviceSyncLogModel = mongoose.model('DeviceSyncLog', DeviceSyncLogSchema);

// Helper function to convert Mongoose document to plain object
function toPlainObject<T>(doc: any): T {
  if (!doc) return doc;
  // Use toObject with options to ensure all fields are included
  return doc.toObject({
    // Include virtuals if any
    virtuals: false,
    // Include fields with default values even if not explicitly set
    getters: true,
    // Don't remove undefined fields
    minimize: false,
    // Include all fields
    flattenMaps: true
  });
}

export interface IStorage {
  // Employees
  getEmployees(): Promise<EmployeeWithDepartment[]>;
  getEmployee(id: number): Promise<EmployeeWithDepartment | undefined>;
  createEmployee(employee: InsertEmployee): Promise<Employee>;
  updateEmployee(id: number, employee: Partial<InsertEmployee>): Promise<Employee>;
  deleteEmployee(id: number): Promise<void>;

  // Departments
  getDepartments(): Promise<Department[]>;
  getDepartment(id: number): Promise<Department | undefined>;
  createDepartment(department: InsertDepartment): Promise<Department>;
  updateDepartment(id: number, department: Partial<InsertDepartment>): Promise<Department>;
  deleteDepartment(id: number): Promise<void>;

  // Shifts
  getShifts(): Promise<Shift[]>;
  getShift(id: number): Promise<Shift | undefined>;
  createShift(shift: InsertShift): Promise<Shift>;
  updateShift(id: number, shift: Partial<InsertShift>): Promise<Shift>;
  deleteShift(id: number): Promise<void>;

  // Attendance
  getAttendanceRecords(): Promise<AttendanceWithEmployee[]>;
  getRecentAttendance(limit: number): Promise<AttendanceWithEmployee[]>;
  createAttendanceRecord(record: InsertAttendanceRecord): Promise<AttendanceRecord>;
  getActiveAttendance(employeeId: number): Promise<AttendanceRecord | undefined>;
  clockOut(recordId: number): Promise<AttendanceRecord>;

  // Sync Logs
  getSyncLogs(limit: number): Promise<SyncLog[]>;
  createSyncLog(log: InsertSyncLog): Promise<SyncLog>;

  // Device Status
  getDeviceStatus(deviceId: string): Promise<DeviceStatus | undefined>;
  upsertDeviceStatus(status: InsertDeviceStatus): Promise<DeviceStatus>;

  // Users
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUsers(): Promise<User[]>;
  upsertUser(user: UpsertUser): Promise<User>;
  updateUser(id: string, user: Partial<UpsertUser>): Promise<User>;
  deleteUser(id: string): Promise<void>;
  createUserWithPassword(data: { email: string; password: string; firstName: string; lastName: string; role?: string }): Promise<User>;
  authenticateUser(email: string, password: string): Promise<User | null>;
  changeUserPassword(userId: string, currentPassword: string, newPassword: string): Promise<boolean>;

  // Payroll Records
  getPayrollRecords(): Promise<PayrollRecordWithEmployee[]>;
  getPayrollRecordsByEmployee(employeeId: number): Promise<PayrollRecord[]>;
  getPayrollRecordsByPeriod(startDate: string, endDate: string): Promise<PayrollRecordWithEmployee[]>;
  createPayrollRecord(record: InsertPayrollRecord): Promise<PayrollRecord>;
  updatePayrollRecord(id: number, record: Partial<InsertPayrollRecord>): Promise<PayrollRecord>;
  deletePayrollRecord(id: number): Promise<void>;

  // Company Settings
  getCompanySettings(): Promise<CompanySettings | null>;
  upsertCompanySettings(settings: InsertCompanySettings): Promise<CompanySettings>;

  // Biometric Devices
  getBiometricDevices(): Promise<BiometricDevice[]>;
  getBiometricDevice(id: number): Promise<BiometricDevice | undefined>;
  getBiometricDeviceByDeviceId(deviceId: string): Promise<BiometricDevice | undefined>;
  createBiometricDevice(device: InsertBiometricDevice): Promise<BiometricDevice>;
  updateBiometricDevice(id: number, device: Partial<InsertBiometricDevice>): Promise<BiometricDevice>;
  deleteBiometricDevice(id: number): Promise<void>;
  
  // Device Sync Logs
  getDeviceSyncLogs(deviceId?: number, limit?: number): Promise<DeviceSyncLog[]>;
  createDeviceSyncLog(log: InsertDeviceSyncLog): Promise<DeviceSyncLog>;

  // Security/Sessions
  getUserSessions(userId: string): Promise<any[]>;
  deleteSession(sessionId: string): Promise<void>;

  // Subscriptions
  getUserSubscription(userId: string): Promise<Subscription | undefined>;
  createSubscription(subscription: InsertSubscription): Promise<Subscription>;
  updateSubscription(id: number, subscription: Partial<InsertSubscription>): Promise<Subscription>;
  checkSubscriptionStatus(userId: string): Promise<{ isActive: boolean; subscription: Subscription | null }>;

  // Stats
  getStats(): Promise<{
    totalEmployees: number;
    presentToday: number;
    absentToday: number;
    activeSessions: number;
  }>;

  // Reports
  getReportData(period: string): Promise<any>;
}

export class DatabaseStorage implements IStorage {
  // Helper to generate IDs
  private async getNextId(model: any, field: string = 'id'): Promise<number> {
    const result = await model.findOne().sort({ [field]: -1 });
    return result ? result[field] + 1 : 1;
  }

  // Employees
  async getEmployees(): Promise<EmployeeWithDepartment[]> {
    const employees = await EmployeeModel.find().sort({ createdAt: -1 });
    const departments = await DepartmentModel.find();
    const shifts = await ShiftModel.find();
    
    const departmentMap = new Map();
    departments.forEach(dept => departmentMap.set(dept.id, toPlainObject<Department>(dept)));
    
    const shiftMap = new Map();
    shifts.forEach(shift => shiftMap.set(shift.id, toPlainObject<Shift>(shift)));

    return employees.map(emp => ({
      ...toPlainObject<Employee>(emp),
      department: departmentMap.get(emp.departmentId) || null,
      shift: shiftMap.get(emp.shiftId) || null
    }));
  }

  async getEmployee(id: number): Promise<EmployeeWithDepartment | undefined> {
    const employee = await EmployeeModel.findOne({ id });
    if (!employee) return undefined;

    const department = employee.departmentId ? 
      await DepartmentModel.findOne({ id: employee.departmentId }) : null;
    
    const shift = employee.shiftId ? 
      await ShiftModel.findOne({ id: employee.shiftId }) : null;
    
    return {
      ...toPlainObject<Employee>(employee),
      department: department ? toPlainObject<Department>(department) : null,
      shift: shift ? toPlainObject<Shift>(shift) : null
    };
  }

  async createEmployee(employee: InsertEmployee): Promise<Employee> {
    const id = await this.getNextId(EmployeeModel);
    // Convert salary fields from strings/numbers to numbers for proper storage
    const employeeData: any = {
      ...employee,
      id,
      // Convert salary fields to numbers - handle both string and number inputs
      basicSalary: this.parseSalaryValue((employee as any).basicSalary, 0),
      medicalAllowance: this.parseSalaryValue((employee as any).medicalAllowance, 0),
      transportationAllowance: this.parseSalaryValue((employee as any).transportationAllowance, 0),
      salaryType: (employee as any).salaryType || "monthly",
      overtimeRate: this.parseSalaryValue((employee as any).overtimeRate, 1.5),
      currency: (employee as any).currency || "USD",
    };
    
    // Set optional fields only if they have values
    if ((employee as any).hourlyRate !== undefined && (employee as any).hourlyRate !== null && (employee as any).hourlyRate !== "") {
      employeeData.hourlyRate = this.parseSalaryValue((employee as any).hourlyRate, null);
    }
    if ((employee as any).monthlySalary !== undefined && (employee as any).monthlySalary !== null && (employee as any).monthlySalary !== "") {
      employeeData.monthlySalary = this.parseSalaryValue((employee as any).monthlySalary, null);
    }
    
    if ((employee as any).monthlyTaxDeduction !== undefined) {
      employeeData.monthlyTaxDeduction = this.parseSalaryValue((employee as any).monthlyTaxDeduction, null);
    }
    
    console.log("Creating employee with data:", JSON.stringify(employeeData, null, 2));
    
    const newEmployee = new EmployeeModel(employeeData);
    const saved = await newEmployee.save();
    
    console.log("Saved employee from DB:", JSON.stringify(saved.toObject(), null, 2));
    
    return toPlainObject<Employee>(saved);
  }

  // Helper method to parse salary values (string or number) to number
  private parseSalaryValue(value: any, defaultValue: number | null): number | null {
    if (value === undefined || value === null || value === "") {
      return defaultValue;
    }
    if (typeof value === 'number') {
      return isNaN(value) ? defaultValue : value;
    }
    if (typeof value === 'string') {
      const parsed = parseFloat(value);
      return isNaN(parsed) ? defaultValue : parsed;
    }
    return defaultValue;
  }

  async updateEmployee(id: number, employee: Partial<InsertEmployee>): Promise<Employee> {
    // CRITICAL FIX: Build updateData object and ALWAYS process salary fields if they exist
    const updateData: any = { updatedAt: new Date() };
    
    // Copy ALL non-salary fields from employee object
    for (const key in employee) {
      if (employee.hasOwnProperty(key)) {
        // Skip salary fields - we'll handle them explicitly below
        if (!['basicSalary', 'medicalAllowance', 'transportationAllowance', 'hourlyRate', 'monthlySalary', 'overtimeRate', 'currency', 'salaryType'].includes(key)) {
          const value = (employee as any)[key];
          if (value !== undefined) {
            updateData[key] = value;
          }
        }
      }
    }
    
    // CRITICAL: ALWAYS process salary fields if they exist in the employee parameter
    // Convert to numbers for proper storage
    if ('basicSalary' in employee) {
      updateData.basicSalary = this.parseSalaryValue((employee as any).basicSalary, 0);
    }
    
    if ('medicalAllowance' in employee) {
      updateData.medicalAllowance = this.parseSalaryValue((employee as any).medicalAllowance, 0);
    }
    
    if ('transportationAllowance' in employee) {
      updateData.transportationAllowance = this.parseSalaryValue((employee as any).transportationAllowance, 0);
    }
    
    if ('hourlyRate' in employee) {
      updateData.hourlyRate = this.parseSalaryValue((employee as any).hourlyRate, null);
    }
    
    if ('monthlySalary' in employee) {
      updateData.monthlySalary = this.parseSalaryValue((employee as any).monthlySalary, null);
    }
    
    if ('overtimeRate' in employee) {
      updateData.overtimeRate = this.parseSalaryValue((employee as any).overtimeRate, 1.5);
    }
    
    if ('monthlyTaxDeduction' in employee) {
      updateData.monthlyTaxDeduction = this.parseSalaryValue((employee as any).monthlyTaxDeduction, null);
    }
    
    if ('currency' in employee) {
      const val = (employee as any).currency;
      updateData.currency = (val !== undefined && val !== null && val !== "") 
        ? String(val) 
        : "PKR";
    }
    
    if ('salaryType' in employee) {
      const val = (employee as any).salaryType;
      updateData.salaryType = (val !== undefined && val !== null && val !== "") 
        ? String(val) 
        : "monthly";
    }
    
    // Remove undefined values to avoid issues with MongoDB
    Object.keys(updateData).forEach(key => {
      if (updateData[key] === undefined) {
        delete updateData[key];
      }
    });
    
    console.log(`Updating employee ${id} with data:`, JSON.stringify(updateData, null, 2));
    console.log(`UpdateData keys:`, Object.keys(updateData));
    console.log(`UpdateData has basicSalary:`, 'basicSalary' in updateData, updateData.basicSalary);
    console.log(`UpdateData has medicalAllowance:`, 'medicalAllowance' in updateData, updateData.medicalAllowance);
    console.log(`UpdateData has transportationAllowance:`, 'transportationAllowance' in updateData, updateData.transportationAllowance);
    
    // CRITICAL: Use $set to ensure all fields are updated, including salary fields
    // MongoDB will only update fields that are explicitly in the $set object
    const updateQuery = { $set: updateData };
    
    console.log(`Update query being sent to MongoDB:`, JSON.stringify(updateQuery, null, 2));
    console.log(`$set contains basicSalary:`, 'basicSalary' in updateData, updateData.basicSalary);
    
    const updated = await EmployeeModel.findOneAndUpdate(
      { id },
      updateQuery,
      { 
        new: true,           // Return the updated document
        runValidators: true  // Run schema validators
      }
    );
    if (!updated) throw new Error('Employee not found');
    
    // Log the raw document to see what's actually in the database
    const rawDoc = updated.toObject({ minimize: false, getters: true, virtuals: false });
    console.log("Updated employee from DB (raw):", JSON.stringify(rawDoc, null, 2));
    console.log("Raw doc has basicSalary:", 'basicSalary' in rawDoc, rawDoc.basicSalary);
    console.log("Raw doc has medicalAllowance:", 'medicalAllowance' in rawDoc, rawDoc.medicalAllowance);
    console.log("Raw doc has transportationAllowance:", 'transportationAllowance' in rawDoc, rawDoc.transportationAllowance);
    
    // Manually ensure all salary fields are included in the response
    const plainObj: any = toPlainObject<Employee>(updated);
    
    // ALWAYS explicitly add salary fields from updateData or rawDoc
    // Priority: updateData (what we tried to save) > rawDoc (what's in DB) > defaults
    // Keep as numbers (not strings) since schema now uses Number type
    plainObj.basicSalary = updateData.basicSalary !== undefined ? updateData.basicSalary : 
                          (rawDoc.basicSalary !== undefined ? rawDoc.basicSalary : 0);
    plainObj.medicalAllowance = updateData.medicalAllowance !== undefined ? updateData.medicalAllowance : 
                               (rawDoc.medicalAllowance !== undefined ? rawDoc.medicalAllowance : 0);
    plainObj.transportationAllowance = updateData.transportationAllowance !== undefined ? updateData.transportationAllowance : 
                                      (rawDoc.transportationAllowance !== undefined ? rawDoc.transportationAllowance : 0);
    
    if (updateData.hourlyRate !== undefined || rawDoc.hourlyRate !== undefined) {
      plainObj.hourlyRate = updateData.hourlyRate !== undefined ? updateData.hourlyRate : 
                           (rawDoc.hourlyRate !== undefined && rawDoc.hourlyRate !== null ? rawDoc.hourlyRate : undefined);
    }
    if (updateData.monthlySalary !== undefined || rawDoc.monthlySalary !== undefined) {
      plainObj.monthlySalary = updateData.monthlySalary !== undefined ? updateData.monthlySalary : 
                               (rawDoc.monthlySalary !== undefined && rawDoc.monthlySalary !== null ? rawDoc.monthlySalary : undefined);
    }
    
    plainObj.overtimeRate = updateData.overtimeRate !== undefined ? updateData.overtimeRate : 
                           (rawDoc.overtimeRate !== undefined ? rawDoc.overtimeRate : 1.5);
    plainObj.currency = updateData.currency !== undefined ? String(updateData.currency) : 
                       (rawDoc.currency !== undefined ? String(rawDoc.currency) : "PKR");
    
    if (updateData.monthlyTaxDeduction !== undefined || rawDoc.monthlyTaxDeduction !== undefined) {
      plainObj.monthlyTaxDeduction = updateData.monthlyTaxDeduction !== undefined ? updateData.monthlyTaxDeduction : 
                                    (rawDoc.monthlyTaxDeduction !== undefined && rawDoc.monthlyTaxDeduction !== null ? rawDoc.monthlyTaxDeduction : undefined);
    }
    plainObj.salaryType = updateData.salaryType !== undefined ? String(updateData.salaryType) : 
                         (rawDoc.salaryType !== undefined ? String(rawDoc.salaryType) : "monthly");
    
    console.log("Updated employee (plain object with salary fields):", JSON.stringify(plainObj, null, 2));
    
    return plainObj as Employee;
  }

  async deleteEmployee(id: number): Promise<void> {
    await EmployeeModel.deleteOne({ id });
  }

  // Departments
  async getDepartments(): Promise<Department[]> {
    const departments = await DepartmentModel.find().sort({ name: 1 });
    return departments.map(dept => toPlainObject<Department>(dept));
  }

  async getDepartment(id: number): Promise<Department | undefined> {
    const dept = await DepartmentModel.findOne({ id });
    return toPlainObject<Department>(dept);
  }

  async createDepartment(department: InsertDepartment): Promise<Department> {
    const id = await this.getNextId(DepartmentModel);
    const newDept = new DepartmentModel({ ...department, id });
    const saved = await newDept.save();
    return toPlainObject<Department>(saved);
  }

  async updateDepartment(id: number, department: Partial<InsertDepartment>): Promise<Department> {
    const updated = await DepartmentModel.findOneAndUpdate(
      { id },
      { ...department, updatedAt: new Date() },
      { new: true }
    );
    if (!updated) throw new Error('Department not found');
    return toPlainObject<Department>(updated);
  }

  async deleteDepartment(id: number): Promise<void> {
    // Check if any employees are assigned to this department
    const assignedEmployees = await EmployeeModel.findOne({ departmentId: id });
    if (assignedEmployees) {
      throw new Error("Cannot delete department with assigned employees. Please reassign employees first.");
    }
    await DepartmentModel.deleteOne({ id });
  }

  // Shifts
  async getShifts(): Promise<Shift[]> {
    const shifts = await ShiftModel.find().sort({ name: 1 });
    return shifts.map(shift => toPlainObject<Shift>(shift));
  }

  async getShift(id: number): Promise<Shift | undefined> {
    const shift = await ShiftModel.findOne({ id });
    return toPlainObject<Shift>(shift);
  }

  async createShift(shift: InsertShift): Promise<Shift> {
    const id = await this.getNextId(ShiftModel);
    const newShift = new ShiftModel({ ...shift, id });
    const saved = await newShift.save();
    return toPlainObject<Shift>(saved);
  }

  async updateShift(id: number, shift: Partial<InsertShift>): Promise<Shift> {
    const updated = await ShiftModel.findOneAndUpdate(
      { id },
      shift,
      { new: true }
    );
    if (!updated) throw new Error('Shift not found');
    return toPlainObject<Shift>(updated);
  }

  async deleteShift(id: number): Promise<void> {
    const assignedEmployees = await EmployeeModel.findOne({ shiftId: id });
    if (assignedEmployees) {
      throw new Error("Cannot delete shift with assigned employees. Please unassign employees first.");
    }
    await ShiftModel.deleteOne({ id });
  }

  // Attendance
  async getAttendanceRecords(): Promise<AttendanceWithEmployee[]> {
    const records = await AttendanceRecordModel.find().sort({ clockIn: -1 });
    const employees = await EmployeeModel.find();
    const employeeMap = new Map();
    employees.forEach(emp => employeeMap.set(emp.id, toPlainObject<Employee>(emp)));

    return records.map(record => ({
      ...toPlainObject<AttendanceRecord>(record),
      employee: employeeMap.get(record.employeeId) || null
    }));
  }

  async getRecentAttendance(limit: number): Promise<AttendanceWithEmployee[]> {
    const records = await AttendanceRecordModel.find().sort({ clockIn: -1 }).limit(limit);
    const employees = await EmployeeModel.find();
    const employeeMap = new Map();
    employees.forEach(emp => employeeMap.set(emp.id, toPlainObject<Employee>(emp)));

    return records.map(record => ({
      ...toPlainObject<AttendanceRecord>(record),
      employee: employeeMap.get(record.employeeId) || null
    }));
  }

  async createAttendanceRecord(record: InsertAttendanceRecord): Promise<AttendanceRecord> {
    const id = await this.getNextId(AttendanceRecordModel);
    const newRecord = new AttendanceRecordModel({ ...record, id });
    const saved = await newRecord.save();
    return toPlainObject<AttendanceRecord>(saved);
  }

  async getActiveAttendance(employeeId: number): Promise<AttendanceRecord | undefined> {
    const record = await AttendanceRecordModel.findOne({
      employeeId,
      clockOut: null
    }).sort({ clockIn: -1 });
    return toPlainObject<AttendanceRecord>(record);
  }

  async clockOut(recordId: number): Promise<AttendanceRecord> {
    const updated = await AttendanceRecordModel.findOneAndUpdate(
      { id: recordId },
      { clockOut: new Date() },
      { new: true }
    );
    if (!updated) throw new Error('Attendance record not found');
    return toPlainObject<AttendanceRecord>(updated);
  }

  async updateAttendanceRecord(id: number, updates: Partial<AttendanceRecord>): Promise<AttendanceRecord> {
    // Ensure clockOut is a Date object if provided
    const updateData: any = { ...updates, updatedAt: new Date() };
    if (updates.clockOut) {
      updateData.clockOut = updates.clockOut instanceof Date ? updates.clockOut : new Date(updates.clockOut);
    }
    
    const updated = await AttendanceRecordModel.findOneAndUpdate(
      { id },
      updateData,
      { new: true }
    );
    if (!updated) throw new Error(`Attendance record with id ${id} not found`);
    
    const result = toPlainObject<AttendanceRecord>(updated);
    console.log(`Updated attendance record ${id}: clockOut=${result.clockOut?.toISOString() || 'null'}`);
    return result;
  }

  async deleteAttendanceRecord(id: number): Promise<void> {
    const result = await AttendanceRecordModel.deleteOne({ id });
    if (result.deletedCount === 0) {
      throw new Error(`Attendance record with id ${id} not found`);
    }
  }

  async clearAllAttendanceRecords(): Promise<number> {
    const result = await AttendanceRecordModel.deleteMany({});
    return result.deletedCount || 0;
  }

  // Sync Logs (simplified for now)
  async getSyncLogs(limit: number): Promise<SyncLog[]> {
    return [];
  }

  async createSyncLog(log: InsertSyncLog): Promise<SyncLog> {
    return { ...log, id: 1, createdAt: new Date() } as SyncLog;
  }

  // Device Status (simplified for now)
  async getDeviceStatus(deviceId: string): Promise<DeviceStatus | undefined> {
    return undefined;
  }

  async upsertDeviceStatus(status: InsertDeviceStatus): Promise<DeviceStatus> {
    return { ...status, id: 1, createdAt: new Date(), updatedAt: new Date() } as DeviceStatus;
  }

  // Stats
  async getStats(): Promise<{
    totalEmployees: number;
    presentToday: number;
    absentToday: number;
    activeSessions: number;
  }> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const totalEmployees = await EmployeeModel.countDocuments({ status: "active" });
    
    const presentToday = await AttendanceRecordModel.countDocuments({
      clockIn: { $gte: today }
    });

    const activeSessions = await AttendanceRecordModel.countDocuments({
      clockOut: null
    });

    return {
      totalEmployees,
      presentToday,
      absentToday: totalEmployees - presentToday,
      activeSessions
    };
  }

  // Reports (simplified for now)
  async getReportData(period: string): Promise<any> {
    return {
      period,
      totalHours: 0,
      avgHoursPerEmployee: 0,
      attendanceRate: 0,
      lateArrivals: 0,
      attendanceChartData: [],
      trendData: []
    };
  }

  // Users
  async getUser(id: string): Promise<User | undefined> {
    const user = await UserModel.findOne({ id });
    return toPlainObject<User>(user);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const user = await UserModel.findOne({ email });
    return toPlainObject<User>(user);
  }

  async getUsers(): Promise<User[]> {
    const users = await UserModel.find().sort({ createdAt: -1 });
    return users.map(user => toPlainObject<User>(user));
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    const updateFields: any = {
      updatedAt: new Date(),
    };
    
    if (userData.email !== undefined) updateFields.email = userData.email;
    if (userData.firstName !== undefined) updateFields.firstName = userData.firstName;
    if (userData.lastName !== undefined) updateFields.lastName = userData.lastName;
    if (userData.profileImageUrl !== undefined) updateFields.profileImageUrl = userData.profileImageUrl;
    if (userData.role !== undefined) updateFields.role = userData.role;
    if (userData.employeeId !== undefined) updateFields.employeeId = userData.employeeId;

    // Check if user exists to preserve role if not provided
    const existingUser = await UserModel.findOne({ id: userData.id });
    if (!existingUser && !updateFields.role) {
      // New user - default to super_admin for first user
      updateFields.role = "super_admin";
    } else if (existingUser && !updateFields.role) {
      // Existing user - preserve current role
      updateFields.role = existingUser.role;
    }

    const user = await UserModel.findOneAndUpdate(
      { id: userData.id },
      updateFields,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return toPlainObject<User>(user);
  }

  async updateUser(id: string, userData: Partial<UpsertUser>): Promise<User> {
    const updateData: any = { 
      ...userData,
      updatedAt: new Date() 
    };
    
    // Handle password encryption if password is being updated
    if (updateData.password) {
      updateData.password = await bcrypt.hash(updateData.password, 12);
    } else {
      delete updateData.password; // Don't update password if not provided
    }
    
    const updated = await UserModel.findOneAndUpdate(
      { id },
      { $set: updateData },
      { new: true }
    );
    
    if (!updated) throw new Error('User not found');
    return toPlainObject<User>(updated);
  }

  async deleteUser(id: string): Promise<void> {
    const result = await UserModel.findOneAndDelete({ id });
    if (!result) throw new Error('User not found');
  }

  async createUserWithPassword(data: { email: string; password: string; firstName: string; lastName: string; role?: string }): Promise<User> {
    const hashedPassword = await bcrypt.hash(data.password, 12);
    const id = Date.now().toString();
    
    const user = new UserModel({
      id,
      email: data.email,
      password: hashedPassword,
      firstName: data.firstName,
      lastName: data.lastName,
      role: data.role || "user",
      createdAt: new Date(),
      updatedAt: new Date()
    });
    
    const savedUser = await user.save();
    return toPlainObject<User>(savedUser);
  }

  async authenticateUser(email: string, password: string): Promise<User | null> {
    try {
      const user = await UserModel.findOne({ email });
      if (!user || !user.password) {
        return null;
      }

      const isValidPassword = await bcrypt.compare(password, user.password);
      if (!isValidPassword) {
        return null;
      }

      return toPlainObject<User>(user);
    } catch (error) {
      console.error("Error authenticating user:", error);
      return null;
    }
  }

  async changeUserPassword(userId: string, currentPassword: string, newPassword: string): Promise<boolean> {
    try {
      const user = await UserModel.findOne({ id: userId });
      if (!user) {
        return false;
      }

      if (!user.password) {
        return false;
      }

      const isValidPassword = await bcrypt.compare(currentPassword, user.password);
      if (!isValidPassword) {
        return false;
      }

      const hashedPassword = await bcrypt.hash(newPassword, 12);
      await UserModel.updateOne(
        { id: userId },
        { password: hashedPassword, updatedAt: new Date() }
      );

      return true;
    } catch (error) {
      console.error("Error changing password:", error);
      return false;
    }
  }

  // Payroll Records (simplified for now)
  async getPayrollRecords(): Promise<PayrollRecordWithEmployee[]> {
    return [];
  }

  async getPayrollRecordsByEmployee(employeeId: number): Promise<PayrollRecord[]> {
    return [];
  }

  async getPayrollRecordsByPeriod(startDate: string, endDate: string): Promise<PayrollRecordWithEmployee[]> {
    return [];
  }

  async createPayrollRecord(record: InsertPayrollRecord): Promise<PayrollRecord> {
    return { ...record, id: 1, createdAt: new Date(), updatedAt: new Date() } as PayrollRecord;
  }

  async updatePayrollRecord(id: number, record: Partial<InsertPayrollRecord>): Promise<PayrollRecord> {
    return { ...record, id, updatedAt: new Date() } as PayrollRecord;
  }

  async deletePayrollRecord(id: number): Promise<void> {
    // Implementation for MongoDB
  }

  // Company Settings
  async getCompanySettings(): Promise<CompanySettings | null> {
    const settings = await CompanySettingsModel.findOne({ id: 1 });
    if (!settings) return null;
    return toPlainObject<CompanySettings>(settings);
  }

  async upsertCompanySettings(settings: InsertCompanySettings): Promise<CompanySettings> {
    const existing = await CompanySettingsModel.findOne({ id: 1 });
    const settingsData = {
      ...settings,
      id: 1,
      updatedAt: new Date(),
    };
    
    if (existing) {
      const updated = await CompanySettingsModel.findOneAndUpdate(
        { id: 1 },
        settingsData,
        { new: true }
      );
      return toPlainObject<CompanySettings>(updated!);
    } else {
      const newSettings = new CompanySettingsModel(settingsData);
      const saved = await newSettings.save();
      return toPlainObject<CompanySettings>(saved);
    }
  }

  // Biometric Devices
  async getBiometricDevices(): Promise<BiometricDevice[]> {
    const devices = await BiometricDeviceModel.find().sort({ createdAt: -1 });
    return devices.map(device => toPlainObject<BiometricDevice>(device));
  }

  async getBiometricDevice(id: number): Promise<BiometricDevice | undefined> {
    const device = await BiometricDeviceModel.findOne({ id });
    if (!device) return undefined;
    return toPlainObject<BiometricDevice>(device);
  }

  async getBiometricDeviceByDeviceId(deviceId: string): Promise<BiometricDevice | undefined> {
    const device = await BiometricDeviceModel.findOne({ deviceId });
    if (!device) return undefined;
    return toPlainObject<BiometricDevice>(device);
  }

  async createBiometricDevice(device: InsertBiometricDevice): Promise<BiometricDevice> {
    try {
      const id = await this.getNextId(BiometricDeviceModel);
      
      // Generate deviceId if not provided
      const ipForId = device.ipAddress || device.deviceModel || 'device';
      const deviceId = device.deviceId || `${device.deviceModel}_${ipForId.toString().replace(/\./g, '_')}_${Date.now()}`;
      
      // Encrypt password if provided
      let encryptedPassword = device.adminPassword;
      if (device.adminPassword && device.adminPassword.trim() !== '') {
        encryptedPassword = await bcrypt.hash(device.adminPassword, 10);
      } else {
        encryptedPassword = undefined;
      }
      
      // Clean up data - remove empty strings, set defaults
      const deviceData: any = {
        id,
        deviceId,
        deviceName: device.deviceName,
        deviceModel: device.deviceModel,
        deviceType: device.deviceType || "ZKTeco",
        connectionType: device.connectionType || "Ethernet",
        port: device.port || 4370,
        protocol: device.protocol || "TCP/IP",
        timeout: device.timeout || 10000,
        retryCount: device.retryCount || 3,
        retryDelay: device.retryDelay || 1000,
        syncMode: device.syncMode || "scheduled",
        syncInterval: device.syncInterval || 300,
        syncFingerprints: device.syncFingerprints ?? true,
        syncFaceTemplates: device.syncFaceTemplates ?? false,
        syncCardTemplates: device.syncCardTemplates ?? false,
        syncAttendanceLogs: device.syncAttendanceLogs ?? true,
        conflictResolution: device.conflictResolution || "server_wins",
        isActive: device.isActive ?? true,
        timezone: device.timezone || "UTC",
        encryptionEnabled: device.encryptionEnabled || false,
        accessControlEnabled: device.accessControlEnabled || false,
        dhcpEnabled: device.dhcpEnabled || false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      
      // Add optional fields only if they have values
      if (device.ipAddress) deviceData.ipAddress = device.ipAddress;
      if (device.gatewayIp) deviceData.gatewayIp = device.gatewayIp;
      if (device.adminUsername) deviceData.adminUsername = device.adminUsername;
      if (encryptedPassword) deviceData.adminPassword = encryptedPassword;
      if (device.location) deviceData.location = device.location;
      if (device.departmentId) deviceData.departmentId = device.departmentId;
      if (device.notes) deviceData.notes = device.notes;
      
      const newDevice = new BiometricDeviceModel(deviceData);
      const saved = await newDevice.save();
      return toPlainObject<BiometricDevice>(saved);
    } catch (error: any) {
      console.error("Error in createBiometricDevice:", error);
      throw error;
    }
  }

  async updateBiometricDevice(id: number, device: Partial<InsertBiometricDevice>): Promise<BiometricDevice> {
    const updateData: any = { updatedAt: new Date() };
    
    // Handle password encryption if password is being updated
    if (device.adminPassword) {
      updateData.adminPassword = await bcrypt.hash(device.adminPassword, 10);
    }
    
    // Copy all other fields
    Object.keys(device).forEach(key => {
      if (key !== 'adminPassword' && device[key as keyof typeof device] !== undefined) {
        updateData[key] = device[key as keyof typeof device];
      }
    });
    
    const updated = await BiometricDeviceModel.findOneAndUpdate(
      { id },
      { $set: updateData },
      { new: true }
    );
    
    if (!updated) throw new Error('Biometric device not found');
    return toPlainObject<BiometricDevice>(updated);
  }

  async deleteBiometricDevice(id: number): Promise<void> {
    const result = await BiometricDeviceModel.findOneAndDelete({ id });
    if (!result) throw new Error('Biometric device not found');
  }

  // Device Sync Logs
  async getDeviceSyncLogs(deviceId?: number, limit: number = 100): Promise<DeviceSyncLog[]> {
    const query: any = {};
    if (deviceId) {
      query.deviceId = deviceId;
    }
    
    const logs = await DeviceSyncLogModel.find(query)
      .sort({ startedAt: -1 })
      .limit(limit);
    
    return logs.map(log => toPlainObject<DeviceSyncLog>(log));
  }

  async createDeviceSyncLog(log: InsertDeviceSyncLog): Promise<DeviceSyncLog> {
    const id = await this.getNextId(DeviceSyncLogModel);
    const logData = {
      ...log,
      id,
      startedAt: new Date(),
    };
    
    const newLog = new DeviceSyncLogModel(logData);
    const saved = await newLog.save();
    return toPlainObject<DeviceSyncLog>(saved);
  }

  // Security/Sessions (simplified for now)
  async getUserSessions(userId: string): Promise<any[]> {
    return [];
  }

  async deleteSession(sessionId: string): Promise<void> {
    // Implementation for MongoDB
  }

  // Subscriptions
  async getUserSubscription(userId: string): Promise<Subscription | undefined> {
    const subscription = await SubscriptionModel.findOne({ userId }).sort({ createdAt: -1 });
    return toPlainObject<Subscription>(subscription);
  }

  async createSubscription(subscription: InsertSubscription): Promise<Subscription> {
    const id = await this.getNextId(SubscriptionModel);
    const newSubscription = new SubscriptionModel({ ...subscription, id });
    const saved = await newSubscription.save();
    return toPlainObject<Subscription>(saved);
  }

  async updateSubscription(id: number, subscription: Partial<InsertSubscription>): Promise<Subscription> {
    const updated = await SubscriptionModel.findOneAndUpdate(
      { id },
      { ...subscription, updatedAt: new Date() },
      { new: true }
    );
    if (!updated) throw new Error('Subscription not found');
    return toPlainObject<Subscription>(updated);
  }

  async checkSubscriptionStatus(userId: string): Promise<{ isActive: boolean; subscription: Subscription | null }> {
    const subscription = await this.getUserSubscription(userId);
    
    if (!subscription) {
      return { isActive: false, subscription: null };
    }

    const now = new Date();
    const expiryDate = new Date(subscription.expiryDate);
    
    if (expiryDate < now && subscription.status === "active") {
      await this.updateSubscription(subscription.id, { status: "expired" });
      return { isActive: false, subscription: { ...subscription, status: "expired" } };
    }

    return {
      isActive: subscription.status === "active" && expiryDate >= now,
      subscription,
    };
  }
}

export const storage = new DatabaseStorage();