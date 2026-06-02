import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import PayrollTable from "@/components/payroll/PayrollTable";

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
    // <DashbordLayout>
    <PayrollTable data={filteredReport} onSave={() => {}} />
    // </DashbordLayout>

  );
};

export default PayrollPage;
