import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";

const PayrollPage = () => {
  // Logic for "Default to Last Month"
  const today = new Date();
  const lastMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const [year, setYear] = useState(lastMonthDate.getFullYear().toString());
  const [month, setMonth] = useState(
    (lastMonthDate.getMonth() + 1).toString().padStart(2, "0"),
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedEmp, setSelectedEmp] = useState<any | null>(null);

  const { data, isLoading } = useQuery<any>({
    queryKey: ["payroll-view", year, month],
    queryFn: async () => {
      const res = await fetch(`/api/payroll/view/${year}/${month}`);
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    },
  });

  const filteredReport =
    data?.report?.filter(
      (emp: any) =>
        emp.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        emp.employeeId.toString().includes(searchTerm),
    ) || [];
  const monthNames = [
    { val: "01", name: "January" },
    { val: "02", name: "February" },
    { val: "03", name: "March" },
    { val: "04", name: "April" },
    { val: "05", name: "May" },
    { val: "06", name: "June" },
    { val: "07", name: "July" },
    { val: "08", name: "August" },
    { val: "09", name: "September" },
    { val: "10", name: "October" },
    { val: "11", name: "November" },
    { val: "12", name: "December" },
  ];

  return (
    <div className="min-h-screen bg-[#0f0716] text-white p-8">
      {/* Header Section */}
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-2xl font-bold text-white">Payroll</h1>
          <p className="text-gray-400 text-sm">
            Manage payroll periods and calculations
          </p>
        </div>

        {/* Month/Year Picker styled to match the dark theme */}

        <div className="flex gap-2 bg-[#1a1025] p-1.5 rounded-xl border border-purple-900/30">
          <div className="relative">
            <input
              type="text"
              placeholder="Search employee..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-[#1a1025] border border-purple-900/30 rounded-xl px-4 py-2 pl-10 text-sm text-purple-100 outline-none focus:ring-2 focus:ring-purple-600/50 w-64 transition-all"
            />
            <svg
              className="w-4 h-4 absolute left-3 top-2.5 text-gray-500"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
          </div>
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="bg-transparent text-sm font-semibold px-3 py-1 outline-none text-purple-200"
          >
            <option value="2026">2026</option>
            <option value="2025">2025</option>
          </select>
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="bg-transparent text-sm font-semibold px-3 py-1 border-l border-purple-900/30 text-purple-200"
          >
            {monthNames.map((m) => (
              <option key={m.val} value={m.val} className="bg-[#1a1025]">
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="bg-white rounded-3xl p-6 shadow-xl">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
            Total Monthly Payroll
          </p>
          <p className="text-3xl font-black text-[#7a28cf] mt-2">
            PKR {data?.totalCompanyCost?.toLocaleString() || 0}
          </p>
          <p className="text-[10px] text-purple-400 mt-2 font-bold uppercase">
            Month of {data?.month} {year}
          </p>
        </div>

        <div className="bg-white rounded-3xl p-6 shadow-xl">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
            Total Headcount
          </p>
          <p className="text-3xl font-black text-gray-800 mt-2">
            {data?.report?.length || 0}
          </p>
          <p className="text-[10px] text-green-500 mt-2 font-bold uppercase flex items-center">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full mr-1.5"></span>{" "}
            Active Employees
          </p>
        </div>

        <div className="bg-white rounded-3xl p-6 shadow-xl">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
            Avg. Net Salary
          </p>
          <p className="text-3xl font-black text-emerald-600 mt-2">
            PKR{" "}
            {data?.report?.length > 0
              ? Math.round(
                  data.totalCompanyCost / data.report.length,
                ).toLocaleString()
              : 0}
          </p>
          <p className="text-[10px] text-gray-400 mt-2 font-bold uppercase">
            Per employee average
          </p>
        </div>
      </div>

      {/* Salary Statement Table */}
      <div className="bg-white rounded-3xl shadow-2xl overflow-hidden">
        <div className="px-8 py-6 flex justify-between items-center">
          <h2 className="text-xl font-black text-gray-800">Salary Statement</h2>
          <span className="text-xs bg-gray-100 text-gray-400 px-4 py-1.5 rounded-full font-bold uppercase tracking-widest">
            {data?.report?.length || 0} Records Found
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-gray-50/50">
              <tr className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                <th className="px-8 py-4">Employee Information</th>
                <th className="px-8 py-4 text-center">Attendance</th>
                <th className="px-8 py-4 text-right">Gross Pay</th>
                <th className="px-8 py-4 text-right">Leaves</th>
                <th className="px-8 py-4 text-right">Total Deductions</th>
                <th className="px-8 py-4 text-right">Net Payable</th>
                <th className="px-8 py-4 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {isLoading ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-20 text-center text-gray-300 animate-pulse font-bold"
                  >
                    CALCULATING PAYROLL...
                  </td>
                </tr>
              ) : (
                filteredReport?.map((emp: any) => {
                  const totalDeds =
                    emp.financials.absentDeduction +
                    emp.financials.loanDeduction +
                    emp.financials.taxDeduction;
                  return (
                    <tr
                      key={emp.employeeId}
                      className="hover:bg-purple-50/30 transition-colors"
                    >
                      <td className="px-8 py-5">
                        <p className="font-bold text-gray-800">{emp.name}</p>
                        <p className="text-[10px] text-gray-400 font-mono">
                          EMP-ID: {emp.employeeId}
                        </p>
                      </td>
                      <td className="px-8 py-5 text-center">
                        <p className="text-sm font-bold text-gray-700">
                          {emp.stats.presentDays} / {emp.stats.workingDays}
                        </p>
                        <p className="text-[9px] text-gray-400 font-bold uppercase">
                          Work Days
                        </p>
                      </td>
                      <td className="px-8 py-5 text-right font-medium text-gray-600">
                        {emp.financials.monthlyGross.toLocaleString()}
                      </td>
                      <td className="px-8 py-5 text-right font-medium text-gray-600">
                        {emp.leaves.length}
                      </td>
                      <td className="px-8 py-5 text-right font-bold text-red-500">
                        -{totalDeds.toLocaleString()}
                      </td>
                      <td className="px-8 py-5 text-right font-black text-emerald-600">
                        PKR {emp.financials.netPay.toLocaleString()}
                      </td>
                      <td className="px-8 py-5 text-center">
                        <button
                          onClick={() => setSelectedEmp(emp)}
                          className="bg-purple-100 text-purple-700 px-4 py-1.5 rounded-lg text-xs font-black hover:bg-purple-200 transition"
                        >
                          VIEW DETAILS
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>

          {/* --- MODAL OVERLAY --- */}
          {selectedEmp && (
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="bg-white rounded-[2rem] w-full max-w-lg overflow-hidden shadow-2xl animate-in fade-in zoom-in duration-200">
                {/* Modal Header */}
                <div className="bg-[#7a28cf] p-8 text-white">
                  <div className="flex justify-between items-start">
                    <div>
                      <h2 className="text-2xl font-black">
                        {selectedEmp.name}
                      </h2>
                      <p className="text-purple-200 text-sm font-bold uppercase tracking-widest mt-1">
                        Salary Slip: {data?.month} {year}
                      </p>
                    </div>
                    <button
                      onClick={() => setSelectedEmp(null)}
                      className="bg-white/20 hover:bg-white/30 p-2 rounded-full transition"
                    >
                      <svg
                        className="w-5 h-5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="3"
                          d="M6 18L18 6M6 6l12 12"
                        />
                      </svg>
                    </button>
                  </div>
                </div>

                {/* Modal Body */}
                <div className="p-8 space-y-6 text-gray-800">
                  {/* Attendance Summary */}
                  <div className="flex justify-between items-center bg-gray-50 p-4 rounded-2xl">
                    <span className="text-xs font-black text-gray-400 uppercase">
                      Attendance
                    </span>
                    <span className="font-bold text-gray-700">
                      {selectedEmp.stats.presentDays} Days Present /{" "}
                      {selectedEmp.stats.workingDays} Total
                    </span>
                  </div>

                    {/* Leaves Section */}
                  {selectedEmp.leaves && selectedEmp.leaves.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex justify-between items-end border-b pb-2">
                      <h3 className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">
                        Leave Summary
                      </h3>
                      {selectedEmp.stats.leaveExceededDays > 0 && (
                        <span className="text-[9px] font-black bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full uppercase">
                          {selectedEmp.stats.leaveExceededDays} Days Exceeded Limit
                        </span>
                      )}
                    </div>

                    <div className="grid gap-2">
                      {selectedEmp.leaves.map((leave, idx) => (
                        <div 
                          key={idx} 
                          className="flex justify-between items-center bg-indigo-50 p-3 rounded-xl border border-indigo-100"
                        >
                          <div>
                            <div className="text-xs font-bold text-indigo-900">
                              {leave.type || 'General'} Leave
                            </div>
                            <div className="text-[10px] font-medium text-indigo-600 mt-0.5">
                              {new Date(leave.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} - {new Date(leave.endDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                            </div>
                          </div>
                          
                          <div className="flex flex-col items-end gap-1">
                              {leave.reason && (
                              <div className="text-[10px] font-bold text-indigo-400 bg-white px-2 py-1 rounded-md border border-indigo-100 italic shadow-sm">
                                {leave.reason}
                              </div>
                            )}
                            <span className="text-[9px] font-bold text-indigo-400 uppercase">
                              Approved
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="bg-gray-50 p-3 rounded-xl flex justify-between items-center">
                      <span className="text-[10px] font-bold text-gray-500 uppercase">Total Monthly Usage</span>
                      <span className="text-xs font-black text-gray-700">
                        {selectedEmp.stats.approvedLeaveDays + selectedEmp.stats.leaveExceededDays} Days Taken
                      </span>
                    </div>
                  </div>
                  )}


                  {/* Earnings */}
                  <div className="space-y-3">
                    <h3 className="text-[10px] font-black text-gray-400 uppercase tracking-widest border-b pb-2">
                      Earnings
                    </h3>
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">Monthly Gross Salary</span>
                      <span className="font-bold">
                        PKR{" "}
                        {selectedEmp.financials.monthlyGross.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Deductions */}
                  <div className="space-y-3">
                    <h3 className="text-[10px] font-black text-red-400 uppercase tracking-widest border-b pb-2">
                      Deductions
                    </h3>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500 italic">
                        Absent Deductions ({selectedEmp.stats.absentDays} days)
                      </span>
                      <span className="font-bold text-red-500">
                        -
                        {selectedEmp.financials.absentDeduction.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500 italic">
                        Exceed Leave Deduction
                      </span>
                      <span className="font-bold text-red-500">
                        -{selectedEmp.financials.loanDeduction.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500 italic">Income Tax</span>
                      <span className="font-bold text-red-500">
                        -{selectedEmp.financials.taxDeduction.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500 italic">
                        Loan Recovery
                      </span>
                      <span className="font-bold text-red-500">
                        -{selectedEmp.financials.loanDeduction.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Final Total */}
                  <div className="pt-4 border-t-2 border-dashed border-gray-100 flex justify-between items-center">
                    <span className="text-lg font-black uppercase italic text-gray-400">
                      Net Payable
                    </span>
                    <span className="text-3xl font-black text-emerald-600">
                      PKR {selectedEmp.financials.netPay.toLocaleString()}
                    </span>
                  </div>
                </div>

                {/* Modal Footer */}
                <div className="p-6 bg-gray-50 flex gap-3">
                  <button
                    onClick={() => window.print()}
                    className="flex-1 bg-gray-800 text-white font-bold py-3 rounded-xl hover:bg-gray-900 transition"
                  >
                    PRINT SLIP
                  </button>
                  <button
                    onClick={() => setSelectedEmp(null)}
                    className="flex-1 border-2 border-gray-200 text-gray-500 font-bold py-3 rounded-xl hover:bg-gray-100 transition"
                  >
                    CLOSE
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PayrollPage;
