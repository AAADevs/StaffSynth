import { Link } from "wouter";
import { Pencil, Trash2, Fingerprint, PenLine, Flag, Clock as ClockIcon } from "lucide-react";
import type { AttendanceWithEmployee } from "@/types";
import { StatusBadge } from "@/components/attendance/StatusBadge";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import { usePermissions } from "@/hooks/usePermissions";
import {
  buildAttendanceRowModel,
  formatWorkDateDisplay,
  getDeviceTooltip,
  isManualAttendanceRecord,
  resolveClockInDisplay,
  resolveClockOutDisplay,
} from "@/components/attendance/attendance-row-model";

interface AttendanceTableMobileCardsProps {
  records: AttendanceWithEmployee[];
  isLoading?: boolean;
  isFetching?: boolean;
  variant: "dashboard" | "attendance";
  onEdit?: (record: AttendanceWithEmployee) => void;
  onDelete?: (recordId: string | number) => void;
  deviceMap?: Map<string | number, string>;
}

function MobileCardField({ label, value }: { label: string; value: string }) {
  return (
    <div className="attendance-mobile-card__field">
      <span className="attendance-mobile-card__label">{label}</span>
      <span className="attendance-mobile-card__value">{value}</span>
    </div>
  );
}

function Avatar({ record, initials }: { record: AttendanceWithEmployee; initials: string }) {
  return (
    <div className="attendance-mobile-card__avatar">
      {record.employee?.photoUrl ? (
        <img
          src={record.employee.photoUrl}
          alt={initials}
          className="h-full w-full rounded-full object-cover"
        />
      ) : (
        <span className="text-xs font-semibold text-white">{initials}</span>
      )}
    </div>
  );
}

export function AttendanceTableMobileCards({
  records,
  isLoading = false,
  isFetching = false,
  variant,
  onEdit,
  onDelete,
  deviceMap = new Map(),
}: AttendanceTableMobileCardsProps) {
  const companyTimezone = useCompanyTimezone();
  const { hasPermission } = usePermissions();
  const canEditAttendance = hasPermission("attendance", "edit");
  const canDeleteAttendance = hasPermission("attendance", "delete");
  const isAttendanceVariant = variant === "attendance";

  if (isLoading && records.length === 0) {
    return (
      <div className="attendance-table-mobile-cards">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="attendance-mobile-card attendance-mobile-card--skeleton rounded-xl" />
        ))}
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <div className="attendance-table-mobile-empty">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[rgba(38,52,83,0.5)]">
          <ClockIcon className="h-8 w-8 text-[#c3c8d9]" />
        </div>
        <p className="text-sm text-[#c3c8d9]">No attendance records found</p>
      </div>
    );
  }

  return (
    <div className="attendance-table-mobile-cards">
      {records.map((record) => {
        const row = buildAttendanceRowModel(record);
        const canEdit = isAttendanceVariant && canEditAttendance && !!onEdit;
        const canDelete = isAttendanceVariant && canDeleteAttendance && !!onDelete;

        if (row.isHoliday) {
          return (
            <article
              key={row.rowKey}
              className="attendance-mobile-card attendance-mobile-card--holiday"
              data-record-id={record.id}
            >
              <div className="attendance-mobile-card__content">
              <div className="attendance-mobile-card__header">
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#d084ff]">
                  {row.holidayName}
                </p>
                <StatusBadge record={record} className="max-w-full shrink" />
              </div>
              <MobileCardField label="Date" value={formatWorkDateDisplay(row.workDateForDisplay)} />
              </div>
            </article>
          );
        }

        return (
          <article
            key={row.rowKey}
            className="attendance-mobile-card"
            data-testid={`row-attendance-${record.id}`}
            data-record-id={record.id}
          >
            <div className="attendance-mobile-card__content">
            <div className="attendance-mobile-card__header">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar record={record} initials={row.initials} />
                <div className="min-w-0">
                  <Link href={`/employees?view=${record.employeeId}`}>
                    <p className="truncate text-sm font-medium text-[#f9faff]">{row.safeEmployeeName}</p>
                  </Link>
                  <p className="text-xs text-[#76b4ff]/80">
                    {formatWorkDateDisplay(row.workDateForDisplay)}
                  </p>
                </div>
              </div>
              <StatusBadge record={record} className="max-w-[8.5rem] shrink-0" />
            </div>

            <div className="attendance-mobile-card__grid">
              <MobileCardField
                label="Clock in"
                value={
                  row.isAbsentOrLeave && !row.clockInValue
                    ? "—"
                    : resolveClockInDisplay(record, companyTimezone)
                }
              />
              <MobileCardField
                label="Clock out"
                value={
                  row.isActive || (row.isAbsentOrLeave && !row.clockOutValue)
                    ? "—"
                    : resolveClockOutDisplay(record, companyTimezone)
                }
              />
              <MobileCardField label="Work hours" value={row.workHoursLabel} />
            </div>

            {(isAttendanceVariant || row.attendanceFlag) && (
              <div className="attendance-mobile-card__actions">
                {row.attendanceFlag && (
                  <span
                    className="attendance-mobile-card__flag"
                    title={row.attendanceFlag.label}
                  >
                    <Flag
                      className={`h-4 w-4 shrink-0 ${
                        row.attendanceFlag.severity === "red" ? "text-[#ef4444]" : "text-[#facc15]"
                      }`}
                      fill="currentColor"
                      aria-label={row.attendanceFlag.label}
                    />
                    <span className="line-clamp-2 text-xs text-[#c3c8d9]">{row.attendanceFlag.label}</span>
                  </span>
                )}
                {isAttendanceVariant && (
                  <div className="ml-auto flex items-center gap-2">
                    <span title={getDeviceTooltip(record, deviceMap)} className="inline-flex">
                      {isManualAttendanceRecord(record) ? (
                        <PenLine className="h-4 w-4 text-[#93c5fd]" aria-hidden />
                      ) : (
                        <Fingerprint className="h-4 w-4 text-[#10b981]" aria-hidden />
                      )}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onEdit?.(record)}
                        className="attendance-mobile-card__icon-btn"
                        data-testid={`button-edit-${record.id}`}
                        title={row.isOverride ? "Edit Override" : "Edit"}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => onDelete?.(record.id)}
                        className="attendance-mobile-card__icon-btn attendance-mobile-card__icon-btn--danger"
                        data-testid={`button-delete-${record.id}`}
                        title={row.isOverride ? "Revoke Override" : "Delete"}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            </div>
          </article>
        );
      })}

      {isFetching && (
        <div className="space-y-3">
          {[...Array(2)].map((_, i) => (
            <div key={`mobile-fetch-${i}`} className="attendance-mobile-card attendance-mobile-card--skeleton rounded-xl opacity-70" />
          ))}
        </div>
      )}
    </div>
  );
}
