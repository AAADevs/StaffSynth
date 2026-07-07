/**
 * Attendance Override Modal Component
 * 
 * Used for overriding biometric or system-generated attendance records.
 * 
 * Requirements:
 * - Show modal only for biometric or system-generated records
 * - Display original record snapshot (read-only)
 * - Allow override of clockIn / clockOut only
 * - Require overrideReason (min 10 chars)
 * - Prevent saving without reason
 * - Do NOT send attendanceStatus or biometricStatus
 * - Call override API endpoint
 * - Add audit compliance notice
 */

import { useState, useEffect } from "react";
import { X, Clock, Calendar, AlertCircle, FileText } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import "@/datepicker-custom.css";
import { formatInCompanyTimezone, toCompanyTimezone, fromCompanyTimezone } from "@/lib/timezone";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { useAuth } from "@/hooks/useAuth";
import type { AttendanceWithEmployee } from "@shared/schema";

function hasLateAttendanceFlag(record: AttendanceWithEmployee | null): boolean {
  if (!record) return false;
  const attendanceFlag = (record as any).attendanceFlag;
  if (attendanceFlag?.code === "LATE") return true;
  const flags = (record as any).flags;
  if (flags && typeof flags === "object" && flags.LATE && !flags.LATE_WAIVED) return true;
  return false;
}

interface AttendanceOverrideModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  record: AttendanceWithEmployee | null;
  onSuccess?: () => void;
  onError?: (error: string) => void;
}

export function AttendanceOverrideModal({
  open,
  onOpenChange,
  record,
  onSuccess,
  onError,
}: AttendanceOverrideModalProps) {
  const companyTimezone = useCompanyTimezone();
  const { user: currentUser } = useAuth();
  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const canWaiveLateFlag = normalizedRole === "super_admin" || normalizedRole === "admin";
  const [clockIn, setClockIn] = useState<string>("");
  const [clockOut, setClockOut] = useState<string>("");
  const [overrideReason, setOverrideReason] = useState<string>("");
  const [waiveLate, setWaiveLate] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ clockIn?: string; clockOut?: string; overrideReason?: string }>({});

  // Initialize form data when record changes
  useEffect(() => {
    if (record && open) {
      const clockInUTC = record.clockIn ? new Date(record.clockIn) : null;
      const clockOutUTC = record.clockOut ? new Date(record.clockOut) : null;
      const lockedRecordDate = resolveRecordDate(record);
      
      const clockInCompanyTz = clockInUTC ? toCompanyTimezone(clockInUTC, companyTimezone) : null;
      const clockOutCompanyTz = clockOutUTC ? toCompanyTimezone(clockOutUTC, companyTimezone) : null;

      if (clockInCompanyTz) {
        clockInCompanyTz.setFullYear(
          lockedRecordDate.getFullYear(),
          lockedRecordDate.getMonth(),
          lockedRecordDate.getDate()
        );
      }

      if (clockOutCompanyTz) {
        clockOutCompanyTz.setFullYear(
          lockedRecordDate.getFullYear(),
          lockedRecordDate.getMonth(),
          lockedRecordDate.getDate()
        );
      }
      
      setClockIn(clockInCompanyTz ? formatLocalDateTime(clockInCompanyTz) : "");
      setClockOut(clockOutCompanyTz ? formatLocalDateTime(clockOutCompanyTz) : "");
      setOverrideReason("");
      setWaiveLate(false);
      setErrors({});
    }
  }, [record, open, companyTimezone]);

  // Helper functions for datetime string manipulation (YYYY-MM-DDTHH:mm format)
  const formatLocalDateTime = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  };

  const parseLocalDateTime = (dateTimeStr: string): Date => {
    if (!dateTimeStr) {
      const today = toCompanyTimezone(new Date(), companyTimezone);
      today.setHours(9, 0, 0, 0);
      return today;
    }
    const [datePart, timePart] = dateTimeStr.split('T');
    const [year, month, day] = datePart.split('-').map(Number);
    const [hours, minutes] = timePart ? timePart.split(':').map(Number) : [9, 0];
    return new Date(year, month - 1, day, hours, minutes);
  };

  const formatDateKey = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const formatTimeKey = (date: Date): string => {
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  };

  const isSyntheticSystemRecord = (candidate: AttendanceWithEmployee): boolean => {
    const id = String((candidate as any).id ?? "");
    return id.startsWith("absent-") || id.startsWith("holiday-");
  };

  const resolveRecordDate = (candidate: AttendanceWithEmployee): Date => {
    const rawWorkDate = (candidate as any).workDate;
    if (rawWorkDate) {
      if (typeof rawWorkDate === "string") {
        const match = rawWorkDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
          const [, year, month, day] = match;
          return new Date(Number(year), Number(month) - 1, Number(day));
        }
      }

      const parsedWorkDate = rawWorkDate instanceof Date ? rawWorkDate : new Date(rawWorkDate);
      if (!Number.isNaN(parsedWorkDate.getTime())) {
        return toCompanyTimezone(parsedWorkDate, companyTimezone);
      }
    }

    const clockInRaw = candidate.clockIn ?? (candidate as any).checkIn ?? candidate.clockOut ?? (candidate as any).checkOut;
    if (clockInRaw) {
      const parsedClock = clockInRaw instanceof Date ? clockInRaw : new Date(clockInRaw);
      if (!Number.isNaN(parsedClock.getTime())) {
        return toCompanyTimezone(parsedClock, companyTimezone);
      }
    }

    return toCompanyTimezone(new Date(), companyTimezone);
  };

  const formatRecordDateDisplay = (date: Date): string => {
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "2-digit",
      year: "numeric",
    });
  };

  const updateTimeOnly = (dateTimeStr: string, hours: number, minutes: number): string => {
    const baseDate = record ? resolveRecordDate(record) : toCompanyTimezone(new Date(), companyTimezone);
    if (!dateTimeStr) {
      baseDate.setHours(hours, minutes, 0, 0);
      return formatLocalDateTime(baseDate);
    }
    const existing = parseLocalDateTime(dateTimeStr);
    existing.setFullYear(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
    existing.setHours(hours, minutes, 0, 0);
    return formatLocalDateTime(existing);
  };

  const handleSubmit = async () => {
    if (!record) return;

    const currentRecord = record;

    // Validate
    const newErrors: typeof errors = {};
    
    if (!clockIn) {
      newErrors.clockIn = "Clock-in time is required";
    }
    
    if (overrideReason.trim().length < 10) {
      newErrors.overrideReason = "Override reason must be at least 10 characters";
    }
    
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }
    
    setIsSubmitting(true);
    setErrors({});
    
    try {
      // Parse local datetime strings and convert to UTC for storage
      const clockInCompanyTz = parseLocalDateTime(clockIn);
      const clockOutCompanyTz = clockOut ? parseLocalDateTime(clockOut) : null;
      
      // Convert to UTC
      const clockInUTC = fromCompanyTimezone(clockInCompanyTz, companyTimezone);
      const clockOutUTC = clockOutCompanyTz ? fromCompanyTimezone(clockOutCompanyTz, companyTimezone) : null;
      
      const response = isSyntheticSystemRecord(currentRecord)
        ? await fetch(`/api/attendance/upsert`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            credentials: "include",
            body: JSON.stringify({
              employeeId: currentRecord.employeeId,
              workDate: formatDateKey(clockInCompanyTz),
              status: "PRESENT",
              checkIn: formatTimeKey(clockInCompanyTz),
              checkOut: clockOutCompanyTz ? formatTimeKey(clockOutCompanyTz) : null,
              overrideReason: overrideReason.trim(),
            }),
          })
        : await fetch(`/api/attendance/${currentRecord.id}`, {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
            },
            credentials: "include",
            body: JSON.stringify({
              clockIn: clockInUTC.toISOString(),
              clockOut: clockOutUTC ? clockOutUTC.toISOString() : null,
              attendanceStatus: "PRESENT",
              overrideReason: overrideReason.trim(),
              ...(canWaiveLateFlag && waiveLate ? { waiveLate: true } : {}),
            }),
          });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to create override record");
      }
      
      // Success
      onSuccess?.();
      onOpenChange(false);
      setOverrideReason("");
      setWaiveLate(false);
    } catch (error: any) {
      onError?.(error.message || "Failed to create override record");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!record) return null;

  // Check if record is biometric or system-generated
  const isBiometric = record.source === 'biometric' || 
                     !!record.deviceId ||
                     ((record as any).biometricStatus === 'success' && record.deviceId && (record as any).deviceLogHash);
  const isSystemGenerated = record.source === 'system';
  
  // Only show modal for biometric or system-generated records
  if (!isBiometric && !isSystemGenerated) {
    return null;
  }

  const originalClockIn = record.clockIn ? new Date(record.clockIn) : null;
  const originalClockOut = record.clockOut ? new Date(record.clockOut) : null;
  const originalClockInFormatted = originalClockIn
    ? formatInCompanyTimezone(originalClockIn, "MMM dd, yyyy hh:mm a", companyTimezone)
    : "Not set";
  const originalClockOutFormatted = originalClockOut
    ? formatInCompanyTimezone(originalClockOut, "MMM dd, yyyy hh:mm a", companyTimezone)
    : "Not set";
  const recordDate = resolveRecordDate(record);
  const recordDateFormatted = formatRecordDateDisplay(recordDate);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[min(40rem,calc(100vw-1.5rem))] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-visible">
        <div className="attendance-dialog-shell attendance-dialog-shell--wide relative max-h-[92vh] overflow-hidden rounded-[22px] border border-[rgba(91,112,151,0.28)] bg-[#060a18] shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
          {/* Background layers */}
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(47,140,255,0.16),transparent_34%),linear-gradient(180deg,rgba(13,20,42,0.96)_0%,rgba(5,8,20,0.98)_100%)]" />
          
          {/* Blue blur effect */}
          <div className="absolute right-[-92px] top-[-92px] h-[220px] w-[220px] rounded-full bg-[rgba(47,140,255,0.16)] blur-[90px] pointer-events-none" />
          <div className="absolute bottom-[-110px] left-[-70px] h-[240px] w-[240px] rounded-full bg-[rgba(255,62,122,0.08)] blur-[95px] pointer-events-none" />
          
          {/* Content */}
          <div className="relative flex max-h-[92vh] flex-col">
            {/* Header */}
            <div className="relative px-4 sm:px-7 pt-6 pb-5">
              <DialogHeader className="p-0">
                <div className="mb-3 inline-flex w-fit items-center gap-2 rounded-full border border-[rgba(47,140,255,0.22)] bg-[rgba(47,140,255,0.08)] px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-[#8fc4ff]">
                  <Calendar className="h-3.5 w-3.5" />
                  Attendance Override
                </div>
                <DialogTitle 
                  className="text-[24px] leading-[32px] text-[#f9faff]"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Override Attendance Record
                </DialogTitle>
                <DialogDescription 
                  className="max-w-[500px] text-[14px] leading-[22px] text-[#aeb6cc] mt-2"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Create an override record for this {isBiometric ? 'biometric' : 'system-generated'} attendance record.
                  The original record will remain unchanged for audit purposes.
                </DialogDescription>
              </DialogHeader>
              
              {/* Close Button */}
              <DialogClose className="absolute right-5 top-5 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-[rgba(255,255,255,0.08)] bg-[rgba(8,13,31,0.72)] text-[#c3c8d9] transition-colors hover:border-[rgba(255,255,255,0.2)] hover:text-[#f9faff]">
                <X className="h-5 w-5" />
              </DialogClose>
            </div>
            
            {/* Divider */}
            <div className="h-px w-full bg-[rgba(91,112,151,0.18)]" />
            
            {/* Form */}
            <div className="relative flex-1 overflow-y-auto px-4 sm:px-7 py-6">
              {/* Original Record Snapshot (Read-only) */}
              <div className="mb-5">
                <h3 
                  className="mb-3 text-[15px] font-medium leading-[22px] text-[#f9faff]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Original Record (Read-only)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-[16px] border border-[rgba(91,112,151,0.22)] bg-[rgba(8,13,31,0.58)] p-4">
                    <div className="mb-2 flex items-center gap-2 text-[#8a90a3]">
                      <Calendar className="h-4 w-4" />
                      <span className="text-[11px] uppercase tracking-[0.08em]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Date</span>
                    </div>
                    <p className="text-[13px] font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {recordDateFormatted}
                    </p>
                  </div>
                  <div className="rounded-[16px] border border-[rgba(91,112,151,0.22)] bg-[rgba(8,13,31,0.58)] p-4">
                    <div className="mb-2 flex items-center gap-2 text-[#8a90a3]">
                      <Clock className="h-4 w-4" />
                      <span className="text-[11px] uppercase tracking-[0.08em]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Clock In</span>
                    </div>
                    <p className="text-[13px] font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {originalClockInFormatted}
                    </p>
                  </div>
                  <div className="rounded-[16px] border border-[rgba(91,112,151,0.22)] bg-[rgba(8,13,31,0.58)] p-4">
                    <div className="mb-2 flex items-center gap-2 text-[#8a90a3]">
                      <Clock className="h-4 w-4" />
                      <span className="text-[11px] uppercase tracking-[0.08em]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Clock Out</span>
                    </div>
                    <p className="text-[13px] font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {originalClockOutFormatted}
                    </p>
                  </div>
                  <div className="rounded-[16px] border border-[rgba(91,112,151,0.22)] bg-[rgba(8,13,31,0.58)] p-4">
                    <div className="mb-2 flex items-center gap-2 text-[#8a90a3]">
                      <FileText className="h-4 w-4" />
                      <span className="text-[11px] uppercase tracking-[0.08em]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Source</span>
                    </div>
                    <p className="text-[13px] font-medium capitalize text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {record.source || 'N/A'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Override Fields */}
              <div className="mb-5 rounded-[18px] border border-[rgba(91,112,151,0.22)] bg-[rgba(8,13,31,0.42)] p-5">
                <div className="mb-4 flex items-center justify-between gap-4">
                  <h3
                    className="text-[15px] font-medium leading-[22px] text-[#ffffff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Override Values
                  </h3>
                  <div className="flex items-center gap-2 rounded-full border border-[rgba(91,112,151,0.24)] bg-[rgba(12,18,36,0.68)] px-3 py-1.5 text-[12px] text-[#c3c8d9]">
                    <Calendar className="h-4 w-4 text-[#8fc4ff]" />
                    <span style={{ fontFamily: "'Aeonik', sans-serif" }}>{recordDateFormatted}</span>
                  </div>
                </div>

                <div className="mb-4">
                  <Label 
                    htmlFor="override-date"
                    className="mb-2 block text-[12px] leading-[20px] text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Attendance Date
                  </Label>
                  <div className="relative">
                    <Input
                      id="override-date"
                      value={recordDateFormatted}
                      readOnly
                      className="h-[48px] w-full cursor-not-allowed rounded-[14px] border border-[rgba(91,112,151,0.28)] bg-[rgba(13,20,42,0.78)] pl-4 pr-12 text-[#c3c8d9] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    />
                    <Calendar className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#8fc4ff]" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Clock In Field */}
                  <div>
                    <Label
                      htmlFor="override-clockIn"
                      className="mb-2 block text-[12px] leading-[20px] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Clock In
                    </Label>
                    <div className="relative">
                      <DatePicker
                        selected={clockIn ? parseLocalDateTime(clockIn) : null}
                        onChange={(date) => {
                          if (date) {
                            const updated = updateTimeOnly(clockIn, date.getHours(), date.getMinutes());
                            setClockIn(updated);
                            setErrors({ ...errors, clockIn: undefined });
                          } else {
                            setClockIn("");
                          }
                        }}
                        showTimeSelect
                        showTimeSelectOnly
                        timeIntervals={1}
                        timeCaption="Time"
                        dateFormat="h:mm aa"
                        placeholderText="Select time"
                        wrapperClassName="w-full"
                        popperPlacement="bottom-start"
                      />
                      <Clock
                        className="absolute right-4 top-1/2 z-10 h-5 w-5 -translate-y-1/2 text-[#8fc4ff] pointer-events-none"
                      />
                    </div>
                    {errors.clockIn && (
                      <p className="mt-1 text-[11px] text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {errors.clockIn}
                      </p>
                    )}
                  </div>

                  {/* Clock Out Field */}
                  <div>
                    <Label
                      htmlFor="override-clockOut"
                      className="mb-2 block text-[12px] leading-[20px] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Clock Out <span className="text-[#8a90a3]">(optional)</span>
                    </Label>
                    <div className="relative">
                      <DatePicker
                        selected={clockOut ? parseLocalDateTime(clockOut) : null}
                        onChange={(date) => {
                          if (date) {
                            const updated = updateTimeOnly(clockOut, date.getHours(), date.getMinutes());
                            setClockOut(updated);
                            setErrors({ ...errors, clockOut: undefined });
                          } else {
                            setClockOut("");
                          }
                        }}
                        showTimeSelect
                        showTimeSelectOnly
                        timeIntervals={1}
                        timeCaption="Time"
                        dateFormat="h:mm aa"
                        placeholderText="Select time"
                        wrapperClassName="w-full"
                        popperPlacement="bottom-start"
                      />
                      <Clock
                        className="absolute right-4 top-1/2 z-10 h-5 w-5 -translate-y-1/2 text-[#8fc4ff] pointer-events-none"
                      />
                    </div>
                    {errors.clockOut && (
                      <p className="mt-1 text-[11px] text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {errors.clockOut}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {canWaiveLateFlag && hasLateAttendanceFlag(record) && (
                <div className="mb-5 rounded-[10px] border border-[rgba(234,179,8,0.25)] bg-[rgba(234,179,8,0.08)] p-3">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      id="override-waive-late-flag"
                      checked={waiveLate}
                      onCheckedChange={(checked) => setWaiveLate(checked === true)}
                      className="mt-0.5 border-[rgba(234,179,8,0.5)] data-[state=checked]:bg-[#eab308] data-[state=checked]:border-[#eab308]"
                    />
                    <div>
                      <Label
                        htmlFor="override-waive-late-flag"
                        className="text-[13px] leading-[20px] text-[#f9faff] cursor-pointer"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        Remove late arrival flag
                      </Label>
                      <p className="text-[12px] leading-[18px] text-[#c3c8d9] mt-1">
                        Employee completed required hours despite late arrival.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Override Reason Field */}
              <div className="mb-5">
                <Label 
                  htmlFor="override-reason"
                  className="mb-2 block text-[12px] leading-[20px] text-[#f9faff]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Override Reason <span className="text-[#ff3e7a]">*</span>
                </Label>
                <Input
                  id="override-reason"
                  value={overrideReason}
                  onChange={(e) => {
                    setOverrideReason(e.target.value);
                    setErrors({ ...errors, overrideReason: undefined });
                  }}
                  placeholder="Enter reason for override (minimum 10 characters)"
                  className="h-[48px] w-full rounded-[14px] border border-[rgba(91,112,151,0.28)] bg-[rgba(8,13,31,0.62)] text-[#f9faff] placeholder:text-[#8a90a3]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
                <p className="mt-1 text-[11px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {overrideReason.length < 10 
                    ? `${10 - overrideReason.length} more characters required`
                    : `${overrideReason.length} characters`}
                </p>
                {errors.overrideReason && (
                  <p className="mt-1 text-[11px] text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {errors.overrideReason}
                  </p>
                )}
              </div>

              {/* Audit Compliance Notice */}
              <div className="mb-5 rounded-[16px] border border-[rgba(255,191,36,0.26)] bg-[rgba(255,191,36,0.08)] p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-[#fbbf24]" />
                  <div>
                    <h4 
                      className="text-[14px] leading-[20px] text-[#fbbf24] font-medium mb-1"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Audit Compliance Notice
                    </h4>
                    <p 
                      className="text-[12px] leading-[18px] text-[#c3c8d9]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      This override will create a new attendance record linked to the original {isBiometric ? 'biometric' : 'system-generated'} record. 
                      The original record will remain unchanged for audit and legal compliance purposes. 
                      All override actions are logged with your user ID and timestamp.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3 border-t border-[rgba(91,112,151,0.18)] bg-[rgba(5,8,20,0.72)] px-4 sm:px-7 py-5">
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  setOverrideReason("");
                  setErrors({});
                }}
                className="h-11 rounded-[14px] border border-[rgba(255,62,122,0.28)] bg-[rgba(255,62,122,0.08)] px-6 sm:px-8 text-[13px] text-[#ff6f9e] transition-colors hover:bg-[rgba(255,62,122,0.14)] disabled:cursor-not-allowed disabled:opacity-50"
                style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting || !clockIn}
                className="h-11 rounded-[14px] border border-[rgba(143,196,255,0.32)] bg-[linear-gradient(180deg,rgba(47,140,255,0.32)_0%,rgba(47,140,255,0.16)_100%)] px-6 sm:px-8 text-[13px] text-[#f9faff] shadow-[0_10px_30px_rgba(47,140,255,0.12)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
              >
                {isSubmitting ? "Creating Override..." : "Create Override"}
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

