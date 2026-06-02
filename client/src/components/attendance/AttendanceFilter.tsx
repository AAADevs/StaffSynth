import React, { useState, useEffect } from "react";
import { X, Filter, RotateCcw, Calendar, UserCheck, Users } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface FilterState {
  startDate: string;
  endDate: string;
  status: string;
  employeeId: string;
}

export default function AttendanceFilterModal({ 
  isOpen, 
  onClose, 
  onApply, 
  initialFilters,
  employees 
}: { 
  isOpen: boolean; 
  onClose: () => void; 
  onApply: (filters: FilterState) => void;
  initialFilters: FilterState;
  employees: any[];
}) {
  const [filters, setFilters] = useState<FilterState>(initialFilters);

  // Keep internal state in sync with external initialFilters when modal opens
  useEffect(() => {
    if (isOpen) setFilters(initialFilters);
  }, [isOpen, initialFilters]);

  if (!isOpen) return null;

  const handleReset = () => {
    setFilters({ startDate: "", endDate: "", status: "all", employeeId: "all" });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4 animate-in fade-in duration-300">
      <div className="bg-[#0f172a] border border-slate-800 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-slate-800 bg-slate-900/30">
          <div className="flex items-center gap-3">
            <Filter className="h-5 w-5 text-purple-500" />
            <h3 className="text-lg font-bold text-white">Advanced Filters</h3>
          </div>
          <button onClick={onClose} className="hover:bg-slate-800 p-1 rounded-full transition-colors">
            <X className="h-5 w-5 text-slate-400" />
          </button>
        </div>

        <div className="p-6 space-y-8">
          
          {/* 1. DATE RANGE SECTION (RESTORED) */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-400 uppercase tracking-widest">
              <Calendar className="h-3.5 w-3.5" /> Time Period
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] text-slate-500 ml-1">From Date</label>
                <input 
                  type="date" 
                  value={filters.startDate}
                  onChange={(e) => setFilters({...filters, startDate: e.target.value})}
                  className="w-full bg-[#1e293b]/50 border border-slate-700 rounded-xl p-3 text-sm text-white outline-none focus:border-purple-500 [color-scheme:dark]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] text-slate-500 ml-1">To Date</label>
                <input 
                  type="date" 
                  value={filters.endDate}
                  onChange={(e) => setFilters({...filters, endDate: e.target.value})}
                  className="w-full bg-[#1e293b]/50 border border-slate-700 rounded-xl p-3 text-sm text-white outline-none focus:border-purple-500 [color-scheme:dark]"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-6">
            {/* 2. Status Section */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-400 uppercase tracking-widest">
                <UserCheck className="h-3.5 w-3.5" /> Status
              </div>
              <select 
                value={filters.status}
                onChange={(e) => setFilters({...filters, status: e.target.value})}
                className="w-full bg-[#1e293b]/50 border border-slate-700 rounded-xl p-3 text-sm text-white outline-none focus:border-purple-500"
              >
                <option value="all">All Statuses</option>
                <option value="PRESENT">Present</option>
                <option value="ABSENT">Absent</option>
                <option value="LATE">Late Arrival</option>
              </select>
            </div>

            {/* 3. Employee Section */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-400 uppercase tracking-widest">
                <Users className="h-3.5 w-3.5" /> Employee
              </div>
              <select 
                value={filters.employeeId}
                onChange={(e) => setFilters({...filters, employeeId: e.target.value})}
                className="w-full bg-[#1e293b]/50 border border-slate-700 rounded-xl p-3 text-sm text-white outline-none focus:border-purple-500"
              >
                <option value="all">All Employees</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.firstName} {emp.lastName}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-6 border-t border-slate-800 flex gap-4 bg-slate-900/30">
          <Button 
            variant="outline" 
            onClick={handleReset} 
            className="flex-1 bg-transparent border-slate-700 text-slate-400 hover:text-white"
          >
            <RotateCcw className="h-4 w-4 mr-2" /> Reset
          </Button>
          <Button 
            onClick={() => { onApply(filters); onClose(); }} 
            className="flex-1 bg-purple-600 hover:bg-purple-700 shadow-lg shadow-purple-500/20"
          >
            Apply Filters
          </Button>
        </div>
      </div>
    </div>
  );
}
