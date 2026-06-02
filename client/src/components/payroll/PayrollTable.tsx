import React from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";

const PayrollTable = ({ data = [], onSave = () => {} }: { data?: any[]; onSave?: (row: any) => void }) => {
  return (
    <div className="rounded-[20px] bg-[rgba(8,13,31,0.4)] border border-[rgba(38,52,83,0.3)] overflow-hidden">
      <div className="p-6 border-b border-[rgba(38,52,83,0.3)]">
        <h2 className="text-[#f9faff] text-lg font-medium" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Calculated Results
        </h2>
      </div>
      
      <Table>
        <TableHeader className="bg-[rgba(14,22,42,0.5)]">
          <TableRow className="border-b border-[rgba(38,52,83,0.3)] hover:bg-transparent">
            <TableHead className="text-[#c3c8d9] text-xs uppercase py-4 px-6">Employee</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase text-center">Total Hours</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase">Basic Salary</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase">Medical</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase">Transport</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase">Hours Pay</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase">Gross Salary</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase">Tax</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase w-[100px]">Loan</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase w-[100px]">Advance</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase">Net Salary</TableHead>
            <TableHead className="text-[#c3c8d9] text-xs uppercase text-right">Action</TableHead>
          </TableRow>
        </TableHeader>
        
        <TableBody>
          {data.map((row) => (
            <TableRow key={row.employeeId} className="border-b border-[rgba(38,52,83,0.15)] hover:bg-[rgba(255,255,255,0.02)] transition-colors">
              {/* Employee Name */}
              <TableCell className="py-4 px-6 text-[#f9faff] font-medium">{row.employeeName}</TableCell>
              
              {/* Total Hours */}
              <TableCell className="text-center">
                <div className="text-[#f9faff]">{row.totalHours}</div>
                <div className="text-[10px] text-[#c3c8d9]">hrs</div>
              </TableCell>

              {/* Earnings Columns */}
              <TableCell className="text-[#c3c8d9]">Rs {row.basicSalary}</TableCell>
              <TableCell className="text-[#c3c8d9]">Rs {row.medical}</TableCell>
              <TableCell className="text-[#c3c8d9]">Rs {row.transport}</TableCell>
              <TableCell className="text-[#c3c8d9]">Rs {row.hoursPay}</TableCell>
              <TableCell className="text-[#f9faff] font-semibold">Rs {row.grossSalary}</TableCell>
              <TableCell className="text-[#ff4c4c]">Rs {row.tax}</TableCell>

              {/* Deduction Inputs */}
              <TableCell>
                <Input 
                  type="number" 
                  defaultValue={0}
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] h-8 text-center" 
                />
              </TableCell>
              <TableCell>
                <Input 
                  type="number" 
                  defaultValue={0}
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] h-8 text-center" 
                />
              </TableCell>

              {/* Net Result */}
              <TableCell className="text-[#2f8cff] font-bold text-base">Rs {row.netSalary}</TableCell>

              {/* Action */}
              <TableCell className="text-right">
                <button 
                  onClick={() => onSave(row)}
                  className="px-4 py-1.5 rounded-full text-xs font-medium text-[#f9faff] bg-gradient-to-r from-[#b24cff] to-[#ff3fbf] hover:opacity-80 transition-opacity"
                >
                  Save Record
                </button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};

export default PayrollTable;
