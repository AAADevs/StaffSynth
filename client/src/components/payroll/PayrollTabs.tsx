import { Link } from "wouter";

type PayrollTabsProps = {
  activeTab?: "payroll" | "loans";
};

export default function PayrollTabs({ activeTab = "payroll" }: PayrollTabsProps) {
  return (
    <div
      className="flex items-center gap-1 mb-6 p-1 rounded-[14px] bg-[rgba(8,13,31,0.4)] border border-[rgba(38,52,83,0.3)] w-fit"
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      <Link href="/payroll">
        <button
          type="button"
          className={`px-6 py-2 rounded-[10px] text-sm font-medium transition-all ${
            activeTab === "payroll"
              ? "bg-[rgba(178,76,255,0.15)] text-[#f9faff] border border-[rgba(178,76,255,0.3)] shadow-[0_0_20px_rgba(178,76,255,0.1)]"
              : "text-[#c3c8d9] hover:text-[#f9faff]"
          }`}
        >
          Payroll
        </button>
      </Link>
      <Link href="/payroll/loans">
        <button
          type="button"
          className={`px-6 py-2 rounded-[10px] text-sm font-medium transition-all ${
            activeTab === "loans"
              ? "bg-[rgba(178,76,255,0.15)] text-[#f9faff] border border-[rgba(178,76,255,0.3)] shadow-[0_0_20px_rgba(178,76,255,0.1)]"
              : "text-[#c3c8d9] hover:text-[#f9faff]"
          }`}
        >
          Loans & Advances
        </button>
      </Link>
    </div>
  );
}
