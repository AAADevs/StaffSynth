import { AttendanceWithEmployee } from "@shared/schema";

interface StatusBadgeProps {
  record: AttendanceWithEmployee;
  className?: string;
}

export function StatusBadge({ record, className = "" }: StatusBadgeProps) {
  const attendanceStatus = (record as any).status ?? (record as any).attendanceStatus ?? "Present";
  const normalizedStatus = String(attendanceStatus).toLowerCase().replace(/\s+/g, "_") || "present";
  
  // Status badge logic with EXACT priority
  const isOverride = (record as any).isOverride === true;
  const hasClockOut = record.clockOut !== null && record.clockOut !== undefined;
  
  // Priority 1: Overridden (takes precedence over all)
  if (isOverride) {
    return (
      <div className={`relative h-[28px] inline-flex items-center justify-center whitespace-nowrap ${className}`}>
        <div className="relative bg-[rgba(178,76,255,0.2)] border border-[rgba(178,76,255,0.4)] flex items-center justify-center px-[10px] py-[6px] rounded-full h-full">
          <p className="text-[10px] text-[#d08cff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Overridden
          </p>
        </div>
      </div>
    );
  }
  
  // Priority 2: Absent or Paid Leave (if status indicates)
  if (normalizedStatus === "absent") {
    return (
      <div className={`relative h-[28px] inline-flex items-center justify-center whitespace-nowrap ${className}`}>
        <div className="relative bg-[rgba(255,62,122,0.2)] overflow-hidden rounded-full flex items-center justify-center px-[13px] py-[7px] whitespace-nowrap h-full">
          <div 
            className="absolute inset-0 z-0 rounded-full"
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
          <p 
            className="text-xs text-[#ff3e7a] relative z-10 capitalize"
            style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
          >
            Absent
          </p>
        </div>
      </div>
    );
  }
  
  if (normalizedStatus === "paid_leave") {
    return (
      <div className={`relative h-[28px] inline-flex items-center justify-center whitespace-nowrap ${className}`}>
        <div className="relative bg-[rgba(168,85,247,0.2)] overflow-hidden rounded-full flex items-center justify-center px-[13px] py-[7px] whitespace-nowrap h-full">
          <div 
            className="absolute inset-0 z-0 rounded-full"
            style={{
              padding: '1px',
              background: 'linear-gradient(-45deg, rgba(168,85,247,0.4) 0%, rgba(168,85,247,0.15) 25%, rgba(168,85,247,0.05) 50%, rgba(168,85,247,0.15) 75%, rgba(168,85,247,0.4) 100%)',
              WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              maskComposite: 'exclude',
              pointerEvents: 'none'
            }}
          />
          <p 
            className="text-xs text-[#a855f7] relative z-10 capitalize"
            style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
          >
            Paid Leave
          </p>
        </div>
      </div>
    );
  }

  if (normalizedStatus === "urgency") {
    return (
      <div className={`relative h-[28px] inline-flex items-center justify-center whitespace-nowrap ${className}`}>
        <div className="relative bg-[rgba(251,146,60,0.2)] overflow-hidden rounded-full flex items-center justify-center px-[13px] py-[7px] whitespace-nowrap h-full">
          <div 
            className="absolute inset-0 z-0 rounded-full"
            style={{
              padding: '1px',
              background: 'linear-gradient(-45deg, rgba(251,146,60,0.4) 0%, rgba(251,146,60,0.15) 25%, rgba(251,146,60,0.05) 50%, rgba(251,146,60,0.15) 75%, rgba(251,146,60,0.4) 100%)',
              WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              maskComposite: 'exclude',
              pointerEvents: 'none'
            }}
          />
          <p 
            className="text-xs text-[#fb923c] relative z-10 capitalize"
            style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
          >
            Urgency
          </p>
        </div>
      </div>
    );
  }

  if (normalizedStatus === "half_day") {
    return (
      <div className={`relative h-[28px] inline-flex items-center justify-center whitespace-nowrap ${className}`}>
        <div className="relative bg-[rgba(255,165,0,0.2)] overflow-hidden rounded-full flex items-center justify-center px-[13px] py-[7px] whitespace-nowrap h-full">
          <div 
            className="absolute inset-0 z-0 rounded-full"
            style={{
              padding: '1px',
              background: 'linear-gradient(-45deg, rgba(255,165,0,0.4) 0%, rgba(255,165,0,0.15) 25%, rgba(255,165,0,0.05) 50%, rgba(255,165,0,0.15) 75%, rgba(255,165,0,0.4) 100%)',
              WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              maskComposite: 'exclude',
              pointerEvents: 'none'
            }}
          />
          <p 
            className="text-xs text-[#ffb84d] relative z-10 capitalize"
            style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
          >
            Half Day
          </p>
        </div>
      </div>
    );
  }

  // Priority 3: Present (completed day with clock in/out)
  if (normalizedStatus === "present") {
    return (
     <div className={`relative h-[28px] inline-flex items-center justify-center whitespace-nowrap ${className}`}>
        <div className="relative bg-[rgba(47,140,255,0.2)] border border-[rgba(47,140,255,0.4)] flex items-center justify-center px-[13px] py-[7px] rounded-full h-full">
          <p className="text-xs text-[#76b4ff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Clocked Out
          </p>
        </div>
      </div>
    );
  }

    if (normalizedStatus === "clockedIn") {
    return (
     <div className={`relative h-[28px] inline-flex items-center justify-center whitespace-nowrap ${className}`}>
        <div className="relative bg-[rgba(47,140,255,0.2)] border border-[rgba(47,140,255,0.4)] flex items-center justify-center px-[13px] py-[7px] rounded-full h-full">
          <p className="text-xs text-[#76b4ff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Clocked In
          </p>
        </div>
      </div>
    );
  }
  
  // Priority 4: Clocked Out (has clockOut but not explicitly "present" status)
  if (hasClockOut) {
    return (
      <div className={`relative h-[28px] inline-flex items-center justify-center whitespace-nowrap ${className}`}>
        <div className="relative bg-[rgba(47,140,255,0.2)] border border-[rgba(47,140,255,0.4)] flex items-center justify-center px-[13px] py-[7px] rounded-full h-full">
          <p className="text-xs text-[#76b4ff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Clocked Out
          </p>
        </div>
      </div>
    );
  }
  
  // Priority 4: Active
  return (
    <div className={`relative h-[28px] inline-flex items-center justify-center whitespace-nowrap ${className}`}>
      <div className="relative bg-[rgba(92,255,113,0.2)] border border-[rgba(92,255,113,0.4)] flex items-center justify-center px-[13px] py-[7px] rounded-full h-full">
        <p className="text-xs text-[#c4ffd0]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Clocked In
        </p>
      </div>
    </div>
  );
}

