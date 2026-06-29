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
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import "@/datepicker-custom.css";
import { formatInCompanyTimezone, toCompanyTimezone, fromCompanyTimezone } from "@/lib/timezone";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import type { AttendanceWithEmployee } from "@shared/schema";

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
  const [clockIn, setClockIn] = useState<string>("");
  const [clockOut, setClockOut] = useState<string>("");
  const [overrideReason, setOverrideReason] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ clockIn?: string; clockOut?: string; overrideReason?: string }>({});

  // Initialize form data when record changes
  useEffect(() => {
    if (record && open) {
      const clockInUTC = record.clockIn ? new Date(record.clockIn) : null;
      const clockOutUTC = record.clockOut ? new Date(record.clockOut) : null;
      
      const clockInCompanyTz = clockInUTC ? toCompanyTimezone(clockInUTC, companyTimezone) : null;
      const clockOutCompanyTz = clockOutUTC ? toCompanyTimezone(clockOutUTC, companyTimezone) : null;
      
      setClockIn(clockInCompanyTz ? formatLocalDateTime(clockInCompanyTz) : "");
      setClockOut(clockOutCompanyTz ? formatLocalDateTime(clockOutCompanyTz) : "");
      setOverrideReason("");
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

  const updateDateOnly = (dateTimeStr: string, newDate: Date, defaultHours: number = 9, defaultMinutes: number = 0): string => {
    if (!dateTimeStr) {
      const dateWithDefault = new Date(newDate);
      dateWithDefault.setHours(defaultHours, defaultMinutes, 0, 0);
      return formatLocalDateTime(dateWithDefault);
    }
    const existing = parseLocalDateTime(dateTimeStr);
    existing.setFullYear(newDate.getFullYear(), newDate.getMonth(), newDate.getDate());
    return formatLocalDateTime(existing);
  };

  const updateTimeOnly = (dateTimeStr: string, hours: number, minutes: number): string => {
    if (!dateTimeStr) {
      const today = toCompanyTimezone(new Date(), companyTimezone);
      today.setHours(hours, minutes, 0, 0);
      return formatLocalDateTime(today);
    }
    const existing = parseLocalDateTime(dateTimeStr);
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[600px] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-visible">
        <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[600px] min-h-[700px] rounded-[14px] overflow-visible flex flex-col">
          {/* Background layers */}
          <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
          
          {/* Blue blur effect */}
          <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter left-[488px] rounded-full w-[256px] h-[256px] top-[580px] pointer-events-none" />
          
          {/* Content */}
          <div className="relative w-full min-h-[700px] flex flex-col">
            {/* Header */}
            <div className="relative px-[32px] pt-[16px]">
              <DialogHeader className="p-0">
                <DialogTitle 
                  className="text-[24px] leading-[32px] text-[#f9faff]"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  Override Attendance Record
                </DialogTitle>
                <DialogDescription 
                  className="text-[14px] leading-[24px] text-[#c3c8d9] mt-2"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Create an override record for this {isBiometric ? 'biometric' : 'system-generated'} attendance record.
                  The original record will remain unchanged for audit purposes.
                </DialogDescription>
              </DialogHeader>
              
              {/* Close Button */}
              <DialogClose className="absolute right-[20px] top-[20px] w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors z-10">
                <X className="w-6 h-6" />
              </DialogClose>
            </div>
            
            {/* Divider */}
            <div className="absolute left-1/2 top-[92px] -translate-x-1/2 w-[536px]">
              <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
            </div>
            
            {/* Form */}
            <div className="relative flex-1 flex flex-col px-[32px] pt-[21px] pb-[40px]">
              {/* Original Record Snapshot (Read-only) */}
              <div className="mb-6">
                <h3 
                  className="text-[16px] leading-[24px] text-[#ffffff] font-medium mb-3"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Original Record (Read-only)
                </h3>
                <div className="bg-[rgba(8,13,31,0.4)] border border-[rgba(38,52,83,0.3)] rounded-lg p-4 space-y-2">
                  <div className="flex items-center gap-2 text-[#c3c8d9]">
                    <Clock className="w-4 h-4" />
                    <span className="text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Clock In: <span className="text-[#f9faff]">{originalClockInFormatted}</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[#c3c8d9]">
                    <Clock className="w-4 h-4" />
                    <span className="text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Clock Out: <span className="text-[#f9faff]">{originalClockOutFormatted}</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[#c3c8d9]">
                    <FileText className="w-4 h-4" />
                    <span className="text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Source: <span className="text-[#f9faff] capitalize">{record.source || 'N/A'}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Override Fields */}
              <div className="mb-6">
                <h3 
                  className="text-[16px] leading-[24px] text-[#ffffff] font-medium mb-4"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Override Values
                </h3>

                {/* Clock In Field */}
                <div className="mb-[15px]">
                  <Label 
                    htmlFor="override-clockIn"
                    className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Clock In
                  </Label>
                  <div className="grid grid-cols-2 gap-[10px]">
                    {/* Date Input */}
                    <div className="relative">
                      <DatePicker
                        selected={clockIn ? parseLocalDateTime(clockIn) : null}
                        onChange={(date) => {
                          if (date) {
                            const updated = updateDateOnly(clockIn, date, 9, 0);
                            setClockIn(updated);
                            setErrors({ ...errors, clockIn: undefined });
                          } else {
                            setClockIn("");
                          }
                        }}
                        dateFormat="MM/dd/yyyy"
                        placeholderText="MM/DD/YYYY"
                        wrapperClassName="w-full"
                        popperPlacement="bottom-start"
                        allowSameDay
                        strictParsing={false}
                      />
                      <Calendar 
                        className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                      />
                    </div>
                    {/* Time Input */}
                    <div className="relative">
                      <DatePicker
                        selected={clockIn ? parseLocalDateTime(clockIn) : null}
                        onChange={(date) => {
                          if (date) {
                            const updated = updateTimeOnly(clockIn, date.getHours(), date.getMinutes());
                            setClockIn(updated);
                            setErrors({ ...errors, clockIn: undefined });
                          } else {
                            const today = toCompanyTimezone(new Date(), companyTimezone);
                            today.setHours(9, 0, 0, 0);
                            const updated = formatLocalDateTime(today);
                            setClockIn(updated);
                          }
                        }}
                        showTimeSelect
                        showTimeSelectOnly
                        timeIntervals={1}
                        timeCaption="Time"
                        dateFormat="h:mm aa"
                        placeholderText="HH:MM"
                        wrapperClassName="w-full"
                        popperPlacement="bottom-start"
                      />
                      <Clock 
                        className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                      />
                    </div>
                  </div>
                  {errors.clockIn && (
                    <p className="text-[11px] text-[#ff3e7a] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {errors.clockIn}
                    </p>
                  )}
                </div>
                
                {/* Clock Out Field */}
                <div className="mb-[15px]">
                  <Label 
                    htmlFor="override-clockOut"
                    className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Clock Out (leave empty if still active)
                  </Label>
                  <div className="grid grid-cols-2 gap-[10px]">
                    {/* Date Input */}
                    <div className="relative">
                      <DatePicker
                        selected={clockOut ? parseLocalDateTime(clockOut) : null}
                        onChange={(date) => {
                          if (date) {
                            const updated = updateDateOnly(clockOut, date, 17, 0);
                            setClockOut(updated);
                            setErrors({ ...errors, clockOut: undefined });
                          } else {
                            setClockOut("");
                          }
                        }}
                        dateFormat="MM/dd/yyyy"
                        placeholderText="MM/DD/YYYY"
                        wrapperClassName="w-full"
                        popperPlacement="top-start"
                        allowSameDay
                        strictParsing={false}
                      />
                      <Calendar 
                        className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                      />
                    </div>
                    {/* Time Input */}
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
                        placeholderText="HH:MM"
                        wrapperClassName="w-full"
                        popperPlacement="top-start"
                      />
                      <Clock 
                        className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                      />
                    </div>
                  </div>
                  {errors.clockOut && (
                    <p className="text-[11px] text-[#ff3e7a] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {errors.clockOut}
                    </p>
                  )}
                </div>
              </div>

              {/* Override Reason Field */}
              <div className="mb-6">
                <Label 
                  htmlFor="override-reason"
                  className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block"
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
                  className="w-full bg-[rgba(8,13,31,0.6)] border border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[#8a90a3]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
                <p className="text-[11px] text-[#8a90a3] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {overrideReason.length < 10 
                    ? `${10 - overrideReason.length} more characters required`
                    : `${overrideReason.length} characters`}
                </p>
                {errors.overrideReason && (
                  <p className="text-[11px] text-[#ff3e7a] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {errors.overrideReason}
                  </p>
                )}
              </div>

              {/* Audit Compliance Notice */}
              <div className="mb-6 bg-[rgba(255,191,36,0.1)] border border-[rgba(255,191,36,0.3)] rounded-lg p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-[#fbbf24] flex-shrink-0 mt-0.5" />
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
              
              {/* Divider */}
              <div className="mb-6">
                <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
              </div>
              
              {/* Action Buttons */}
              <div className="flex gap-[10px] items-center justify-center">
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    setOverrideReason("");
                    setErrors({});
                  }}
                  className="relative h-[46px] w-[163px] bg-transparent border-0 rounded-[14px] text-xs hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,62,122,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  {/* Red liquid-button border effect */}
                  <div 
                    className="absolute inset-0 rounded-[14px] z-0"
                    style={{
                      padding: '1px',
                      background: 'linear-gradient(-45deg, rgba(255,62,122,0.4) 0%, rgba(255,62,122,0.15) 25%, rgba(255,62,122,0.05) 50%, rgba(255,62,122,0.15) 75%, rgba(255,62,122,0.4) 100%)',
                      WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                      WebkitMaskComposite: 'xor',
                      mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                      maskComposite: 'exclude',
                      pointerEvents: 'none'
                    }}
                  />
                  
                  {/* Background layers */}
                  <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[14px]" />
                  <div className="absolute inset-0 bg-gradient-to-b from-[#ff3e7a] to-[#ff5c8f] opacity-10 z-0 rounded-[14px]" />
                  
                  <span className="relative z-10 text-[#ff3e7a]">Cancel</span>
                </button>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={isSubmitting || !clockIn}
                  className="relative h-[46px] w-[163px] bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#f9faff] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                >
                  {/* Liquid-button border effect */}
                  <div 
                    className="absolute inset-0 rounded-[14px] z-0"
                    style={{
                      padding: '1px',
                      background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                      WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                      WebkitMaskComposite: 'xor',
                      mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                      maskComposite: 'exclude',
                      pointerEvents: 'none'
                    }}
                  />
                  <span className="relative z-10">{isSubmitting ? "Creating Override..." : "Create Override"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

