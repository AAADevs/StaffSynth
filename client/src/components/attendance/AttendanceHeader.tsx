import { Radio, Calendar as CalendarIcon, Filter, Download } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AttendanceHeader() {
  return (
    <div className="flex flex-col gap-2 mb-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">Attendance Records</h1>
          <p className="text-slate-400 text-sm">Track and manage employee clock-in and clock-out records</p>
        </div>
        
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 px-3 py-1 bg-green-500/10 border border-green-500/20 rounded-full">
            <Radio className="h-3 w-3 text-green-500 animate-pulse" />
            <span className="text-xs font-medium text-green-500 uppercase">Live Data</span>
          </div>
          {/* User Profile Placeholder */}
          <div className="flex items-center gap-3 border-l border-slate-700 pl-4">
            <div className="text-right">
              <p className="text-sm font-medium text-white">Adnan Dawood</p>
              <p className="text-xs text-slate-500">Super admin</p>
            </div>
            <div className="h-10 w-10 rounded-full bg-gradient-to-tr from-purple-500 to-blue-500 border border-slate-700" />
          </div>
        </div>
      </div>
    </div>
  );
}
