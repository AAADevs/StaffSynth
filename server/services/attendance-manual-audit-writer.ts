import mongoose from 'mongoose';

export interface AttendanceManualAuditEntry {
  companyId: string;
  employeeId: number;
  workDate: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  adminId: string;
  reason: string;
  timestamp: Date;
  requestId?: string | null;
}

function getAuditModel() {
  const models = mongoose.models as Record<string, any>;
  if (models.AttendanceManualAudit) {
    return models.AttendanceManualAudit;
  }

  const auditSchema = new mongoose.Schema({
    companyId: { type: String, required: true, index: true },
    employeeId: { type: Number, required: true, index: true },
    workDate: { type: String, required: true, index: true },
    before: { type: mongoose.Schema.Types.Mixed, required: true },
    after: { type: mongoose.Schema.Types.Mixed, required: true },
    adminId: { type: String, required: true },
    reason: { type: String, required: true },
    timestamp: { type: Date, required: true },
    requestId: { type: String, default: null },
  }, {
    collection: 'attendance_manual_audits',
    strict: true,
    minimize: false,
  });

  return mongoose.model('AttendanceManualAudit', auditSchema);
}

export async function appendAttendanceManualAudit(entry: AttendanceManualAuditEntry): Promise<string | null> {
  const model = getAuditModel();
  const doc = await model.create(entry);
  return doc?._id ? String(doc._id) : null;
}
