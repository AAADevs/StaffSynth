import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CheckCircle, Building2, Clock, Calendar, Briefcase, Umbrella, Shield, Eye } from "lucide-react";

const STEPS = [
  { id: 0, label: "Company Profile", icon: Building2 },
  { id: 1, label: "Attendance", icon: Clock },
  { id: 2, label: "Leave Policy", icon: Calendar },
  { id: 3, label: "Work Rules", icon: Briefcase },
  { id: 4, label: "Holidays", icon: Umbrella },
  { id: 5, label: "Security", icon: Shield },
  { id: 6, label: "Review", icon: Eye },
];

const TIMEZONES = [
  "UTC", "Asia/Karachi", "America/New_York", "America/Los_Angeles",
  "Europe/London", "Europe/Berlin", "Asia/Dubai", "Asia/Kolkata",
  "Asia/Riyadh", "Asia/Singapore", "Australia/Sydney",
];

const CURRENCIES = [
  { value: "PKR", label: "PKR - Pakistani Rupee" },
  { value: "USD", label: "USD - US Dollar" },
  { value: "AED", label: "AED - UAE Dirham" },
  { value: "EUR", label: "EUR - Euro" },
  { value: "GBP", label: "GBP - British Pound" },
  { value: "SAR", label: "SAR - Saudi Riyal" },
  { value: "INR", label: "INR - Indian Rupee" },
];

const COUNTRIES = [
  { value: "PK", label: "Pakistan" },
  { value: "US", label: "United States" },
  { value: "AE", label: "UAE" },
  { value: "GB", label: "United Kingdom" },
  { value: "IN", label: "India" },
  { value: "SA", label: "Saudi Arabia" },
];

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

export default function Onboarding() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch current onboarding status
  const { data: status } = useQuery({
    queryKey: ["/api/onboarding/status"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/onboarding/status");
      if (!res.ok) throw new Error("Failed to fetch onboarding status");
      return res.json();
    },
  });

  const [currentStep, setCurrentStep] = useState(0);

  useEffect(() => {
    if (status?.setupCompleted) {
      setLocation("/");
    } else if (status?.setupStep != null) {
      setCurrentStep(Math.min(status.setupStep, 6));
    }
  }, [status, setLocation]);

  // Step state
  const [companyProfile, setCompanyProfile] = useState({
    companyName: "", country: "PK", city: "", timezone: "Asia/Karachi",
    phone: "", email: "", defaultCurrency: "PKR",
  });

  const [attendancePolicy, setAttendancePolicy] = useState({
    workingDays: {
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: false, sunday: false,
    },
    defaultShiftStartTime: "09:00",
    defaultShiftEndTime: "17:00",
    minHoursForPresent: 6,
    minHoursForHalfDay: 4,
    duplicatePunchWindowMinutes: 2,
    autoAbsentAfterHours: 17,
  });

  const [leaveTypes, setLeaveTypes] = useState([
    { name: "Annual Leave", maxDaysPerYear: 15, isPaid: true, requiresApproval: true },
    { name: "Sick Leave", maxDaysPerYear: 10, isPaid: true, requiresApproval: false },
    { name: "Casual Leave", maxDaysPerYear: 5, isPaid: true, requiresApproval: true },
    { name: "Unpaid Leave", maxDaysPerYear: 0, isPaid: false, requiresApproval: true },
  ]);

  const [workRules, setWorkRules] = useState({
    requiredDailyHours: 8,
    requiredWeeklyHours: 40,
    maxOvertimeHoursPerDay: 4,
    breakDurationMinutes: 60,
    breakDeductFromWorkHours: false,
    payCycleType: "monthly",
  });

  const [selectedCountry, setSelectedCountry] = useState("PK");
  const [holidays, setHolidays] = useState<Array<{ name: string; date: string; isRecurring: boolean }>>([]);
  const [customHoliday, setCustomHoliday] = useState({ name: "", date: "" });

  const [security, setSecurity] = useState({
    sessionTimeoutDays: 7,
    dateFormat: "DD/MM/YYYY",
  });

  // Fetch holiday presets
  const { data: presets } = useQuery({
    queryKey: ["/api/onboarding/holiday-presets", selectedCountry],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/onboarding/holiday-presets?country=${selectedCountry}`);
      if (!res.ok) throw new Error("Failed to fetch holiday presets");
      return res.json();
    },
  });

  // Mutation to save each step
  const saveStepMutation = useMutation({
    mutationFn: async ({ step, data }: { step: number; data: any }) => {
      const res = await apiRequest("PUT", `/api/onboarding/step/${step}`, data);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to save step");
      }
      return res.json();
    },
  });

  // Mutation to complete onboarding
  const completeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/onboarding/complete");
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to complete setup");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Setup complete!", description: "Your company is ready to go." });
      queryClient.invalidateQueries({ queryKey: ["/api/onboarding/status"] });
      setTimeout(() => setLocation("/"), 1000);
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const handleNext = async () => {
    try {
      let stepData: any = {};

      switch (currentStep) {
        case 0:
          stepData = {
            companyName: companyProfile.companyName,
            country: companyProfile.country,
            city: companyProfile.city,
            timezone: companyProfile.timezone,
            phone: companyProfile.phone,
            email: companyProfile.email,
            defaultCurrency: companyProfile.defaultCurrency,
          };
          break;
        case 1:
          stepData = { ...attendancePolicy };
          break;
        case 2:
          stepData = { leaveTypes };
          break;
        case 3:
          stepData = { ...workRules };
          break;
        case 4:
          stepData = { holidays };
          break;
        case 5:
          stepData = { ...security };
          break;
        default:
          break;
      }

      if (currentStep < 6) {
        await saveStepMutation.mutateAsync({ step: currentStep, data: stepData });
        setCurrentStep(s => s + 1);
      }
    } catch (err: any) {
      toast({ title: "Error saving step", description: err.message, variant: "destructive" });
    }
  };

  const handleComplete = () => completeMutation.mutate();

  const addHolidayFromPreset = (h: { name: string; date: string }) => {
    if (!holidays.find(x => x.date === h.date)) {
      setHolidays(prev => [...prev, { name: h.name, date: h.date, isRecurring: true }]);
    }
  };

  const addCustomHoliday = () => {
    if (customHoliday.name && customHoliday.date) {
      setHolidays(prev => [...prev, { ...customHoliday, isRecurring: false }]);
      setCustomHoliday({ name: "", date: "" });
    }
  };

  const progressPercent = Math.round((currentStep / 6) * 100);

  return (
    <div className="min-h-screen bg-[#080d1f] flex items-center justify-center p-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <div className="w-full max-w-3xl">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-2xl font-semibold text-white mb-2">Company Setup</h1>
          <p className="text-[#9ca3af] text-sm">Configure your company policies before using Staffsynth</p>
        </div>

        {/* Step Indicators */}
        <div className="flex justify-between mb-8 overflow-x-auto">
          {STEPS.map((step) => {
            const Icon = step.icon;
            const isDone = currentStep > step.id;
            const isActive = currentStep === step.id;
            return (
              <div key={step.id} className="flex flex-col items-center flex-1 min-w-0 px-1">
                <div className={`w-9 h-9 rounded-full flex items-center justify-center mb-1 transition-all ${
                  isDone ? "bg-[#7c3aed]" : isActive ? "bg-[#7c3aed] ring-2 ring-[#a78bfa]" : "bg-[#1e293b]"
                }`}>
                  {isDone ? (
                    <CheckCircle className="w-5 h-5 text-white" />
                  ) : (
                    <Icon className={`w-4 h-4 ${isActive ? "text-white" : "text-[#6b7280]"}`} />
                  )}
                </div>
                <span className={`text-[10px] text-center leading-tight ${isActive ? "text-white" : "text-[#6b7280]"}`}>
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Progress Bar */}
        <div className="w-full h-1 bg-[#1e293b] rounded-full mb-8">
          <div
            className="h-full bg-[#7c3aed] rounded-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Step Content */}
        <div className="bg-[rgba(8,13,31,0.8)] border border-[#1e293b] rounded-2xl p-8">

          {/* Step 0: Company Profile */}
          {currentStep === 0 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white">Company Profile</h2>
              <p className="text-[#9ca3af] text-sm">Basic information about your company</p>
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Company Name *</Label>
                  <Input
                    value={companyProfile.companyName}
                    onChange={e => setCompanyProfile(p => ({ ...p, companyName: e.target.value }))}
                    placeholder="Acme Corp"
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Country *</Label>
                  <Select value={companyProfile.country} onValueChange={v => setCompanyProfile(p => ({ ...p, country: v }))}>
                    <SelectTrigger className="bg-[#1e293b] border-[#334155] text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COUNTRIES.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">City</Label>
                  <Input
                    value={companyProfile.city}
                    onChange={e => setCompanyProfile(p => ({ ...p, city: e.target.value }))}
                    placeholder="Karachi"
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Timezone *</Label>
                  <Select value={companyProfile.timezone} onValueChange={v => setCompanyProfile(p => ({ ...p, timezone: v }))}>
                    <SelectTrigger className="bg-[#1e293b] border-[#334155] text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIMEZONES.map(tz => <SelectItem key={tz} value={tz}>{tz}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Currency</Label>
                  <Select value={companyProfile.defaultCurrency} onValueChange={v => setCompanyProfile(p => ({ ...p, defaultCurrency: v }))}>
                    <SelectTrigger className="bg-[#1e293b] border-[#334155] text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CURRENCIES.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Contact Phone</Label>
                  <Input
                    value={companyProfile.phone}
                    onChange={e => setCompanyProfile(p => ({ ...p, phone: e.target.value }))}
                    placeholder="+92 300 0000000"
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Contact Email</Label>
                  <Input
                    value={companyProfile.email}
                    onChange={e => setCompanyProfile(p => ({ ...p, email: e.target.value }))}
                    placeholder="hr@company.com"
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Step 1: Attendance Policy */}
          {currentStep === 1 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white">Attendance Policy</h2>
              <p className="text-[#9ca3af] text-sm">Configure how attendance is tracked and evaluated</p>

              <div>
                <Label className="text-[#9ca3af] text-sm mb-2 block">Working Days</Label>
                <div className="flex gap-3 flex-wrap">
                  {DAYS.map(day => (
                    <label key={day} className="flex items-center gap-2 cursor-pointer">
                      <Checkbox
                        checked={(attendancePolicy.workingDays as any)[day]}
                        onCheckedChange={v => setAttendancePolicy(p => ({
                          ...p, workingDays: { ...p.workingDays, [day]: !!v }
                        }))}
                      />
                      <span className="text-white text-sm capitalize">{day.slice(0, 3)}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Default Shift Start</Label>
                  <Input
                    type="time"
                    value={attendancePolicy.defaultShiftStartTime}
                    onChange={e => setAttendancePolicy(p => ({ ...p, defaultShiftStartTime: e.target.value }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Default Shift End</Label>
                  <Input
                    type="time"
                    value={attendancePolicy.defaultShiftEndTime}
                    onChange={e => setAttendancePolicy(p => ({ ...p, defaultShiftEndTime: e.target.value }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Min Hours for Present</Label>
                  <Input
                    type="number"
                    min={1} max={24} step={0.5}
                    value={attendancePolicy.minHoursForPresent}
                    onChange={e => setAttendancePolicy(p => ({ ...p, minHoursForPresent: parseFloat(e.target.value) }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Min Hours for Half Day</Label>
                  <Input
                    type="number"
                    min={1} max={24} step={0.5}
                    value={attendancePolicy.minHoursForHalfDay}
                    onChange={e => setAttendancePolicy(p => ({ ...p, minHoursForHalfDay: parseFloat(e.target.value) }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Duplicate Punch Window (min)</Label>
                  <Input
                    type="number"
                    min={1} max={60}
                    value={attendancePolicy.duplicatePunchWindowMinutes}
                    onChange={e => setAttendancePolicy(p => ({ ...p, duplicatePunchWindowMinutes: parseInt(e.target.value) }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Auto-Absent After (hours)</Label>
                  <Input
                    type="number"
                    min={8} max={24}
                    value={attendancePolicy.autoAbsentAfterHours}
                    onChange={e => setAttendancePolicy(p => ({ ...p, autoAbsentAfterHours: parseInt(e.target.value) }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Step 2: Leave Policy */}
          {currentStep === 2 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white">Leave Policy</h2>
              <p className="text-[#9ca3af] text-sm">Configure leave types and entitlements</p>
              <div className="space-y-3">
                {leaveTypes.map((lt, i) => (
                  <div key={i} className="bg-[#1e293b] rounded-lg p-4 grid grid-cols-3 gap-3">
                    <div>
                      <Label className="text-[#9ca3af] text-xs mb-1 block">Leave Type</Label>
                      <Input
                        value={lt.name}
                        onChange={e => setLeaveTypes(prev => prev.map((x, j) => j === i ? { ...x, name: e.target.value } : x))}
                        className="bg-[#0f172a] border-[#334155] text-white text-sm"
                      />
                    </div>
                    <div>
                      <Label className="text-[#9ca3af] text-xs mb-1 block">Max Days/Year</Label>
                      <Input
                        type="number"
                        min={0}
                        value={lt.maxDaysPerYear}
                        onChange={e => setLeaveTypes(prev => prev.map((x, j) => j === i ? { ...x, maxDaysPerYear: parseInt(e.target.value) } : x))}
                        className="bg-[#0f172a] border-[#334155] text-white text-sm"
                      />
                    </div>
                    <div className="flex flex-col gap-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={lt.isPaid}
                          onCheckedChange={v => setLeaveTypes(prev => prev.map((x, j) => j === i ? { ...x, isPaid: !!v } : x))}
                        />
                        <span className="text-white text-xs">Paid</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={lt.requiresApproval}
                          onCheckedChange={v => setLeaveTypes(prev => prev.map((x, j) => j === i ? { ...x, requiresApproval: !!v } : x))}
                        />
                        <span className="text-white text-xs">Requires Approval</span>
                      </label>
                    </div>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setLeaveTypes(prev => [...prev, { name: "", maxDaysPerYear: 0, isPaid: true, requiresApproval: true }])}
                  className="border-[#334155] text-[#9ca3af]"
                >
                  + Add Leave Type
                </Button>
              </div>
            </div>
          )}

          {/* Step 3: Work Rules */}
          {currentStep === 3 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white">Work Rules</h2>
              <p className="text-[#9ca3af] text-sm">Define work hour requirements and overtime policies</p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Required Daily Hours</Label>
                  <Input
                    type="number" min={1} max={24} step={0.5}
                    value={workRules.requiredDailyHours}
                    onChange={e => setWorkRules(p => ({ ...p, requiredDailyHours: parseFloat(e.target.value) }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Required Weekly Hours</Label>
                  <Input
                    type="number" min={1} max={168}
                    value={workRules.requiredWeeklyHours}
                    onChange={e => setWorkRules(p => ({ ...p, requiredWeeklyHours: parseInt(e.target.value) }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Max Overtime Per Day (hours)</Label>
                  <Input
                    type="number" min={0} max={16}
                    value={workRules.maxOvertimeHoursPerDay}
                    onChange={e => setWorkRules(p => ({ ...p, maxOvertimeHoursPerDay: parseInt(e.target.value) }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Break Duration (minutes)</Label>
                  <Input
                    type="number" min={0} max={120}
                    value={workRules.breakDurationMinutes}
                    onChange={e => setWorkRules(p => ({ ...p, breakDurationMinutes: parseInt(e.target.value) }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Pay Cycle</Label>
                  <Select value={workRules.payCycleType} onValueChange={v => setWorkRules(p => ({ ...p, payCycleType: v }))}>
                    <SelectTrigger className="bg-[#1e293b] border-[#334155] text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="monthly">Monthly</SelectItem>
                      <SelectItem value="biweekly">Bi-weekly</SelectItem>
                      <SelectItem value="weekly">Weekly</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-2 mt-6">
                  <Checkbox
                    checked={workRules.breakDeductFromWorkHours}
                    onCheckedChange={v => setWorkRules(p => ({ ...p, breakDeductFromWorkHours: !!v }))}
                  />
                  <Label className="text-[#9ca3af] text-sm">Deduct break time from worked hours</Label>
                </div>
              </div>
            </div>
          )}

          {/* Step 4: Holidays */}
          {currentStep === 4 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white">Holidays & Calendar</h2>
              <p className="text-[#9ca3af] text-sm">Import regional holidays and add company-specific holidays</p>

              <div>
                <Label className="text-[#9ca3af] text-sm mb-2 block">Import Regional Holidays</Label>
                <div className="flex gap-2 mb-3">
                  <Select value={selectedCountry} onValueChange={setSelectedCountry}>
                    <SelectTrigger className="bg-[#1e293b] border-[#334155] text-white w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COUNTRIES.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {presets?.holidays && (
                  <div className="space-y-2 mb-4">
                    {presets.holidays.map((h: { name: string; date: string }) => (
                      <div key={h.date} className="flex items-center justify-between bg-[#1e293b] rounded-lg px-3 py-2">
                        <div>
                          <span className="text-white text-sm">{h.name}</span>
                          <span className="text-[#6b7280] text-xs ml-2">{h.date}</span>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => addHolidayFromPreset(h)}
                          disabled={holidays.some(x => x.date === h.date)}
                          className="border-[#334155] text-xs"
                        >
                          {holidays.some(x => x.date === h.date) ? "Added" : "Add"}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <Label className="text-[#9ca3af] text-sm mb-2 block">Add Custom Holiday</Label>
                <div className="flex gap-2">
                  <Input
                    placeholder="Holiday name"
                    value={customHoliday.name}
                    onChange={e => setCustomHoliday(p => ({ ...p, name: e.target.value }))}
                    className="bg-[#1e293b] border-[#334155] text-white flex-1"
                  />
                  <Input
                    type="date"
                    value={customHoliday.date}
                    onChange={e => setCustomHoliday(p => ({ ...p, date: e.target.value }))}
                    className="bg-[#1e293b] border-[#334155] text-white w-40"
                  />
                  <Button onClick={addCustomHoliday} variant="outline" className="border-[#334155]">
                    Add
                  </Button>
                </div>
              </div>

              {holidays.length > 0 && (
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-2 block">Selected Holidays ({holidays.length})</Label>
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {holidays.map((h, i) => (
                      <div key={i} className="flex items-center justify-between bg-[#1e293b] rounded px-3 py-1.5">
                        <span className="text-white text-sm">{h.name} — {h.date}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setHolidays(prev => prev.filter((_, j) => j !== i))}
                          className="text-[#6b7280] h-6 px-2"
                        >
                          ×
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 5: Security */}
          {currentStep === 5 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white">Security Settings</h2>
              <p className="text-[#9ca3af] text-sm">Configure session and access control policies</p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Session Timeout (days)</Label>
                  <Input
                    type="number" min={1} max={90}
                    value={security.sessionTimeoutDays}
                    onChange={e => setSecurity(p => ({ ...p, sessionTimeoutDays: parseInt(e.target.value) }))}
                    className="bg-[#1e293b] border-[#334155] text-white"
                  />
                  <p className="text-[#6b7280] text-xs mt-1">Users will be logged out after this many days of inactivity</p>
                </div>
                <div>
                  <Label className="text-[#9ca3af] text-sm mb-1 block">Date Format</Label>
                  <Select value={security.dateFormat} onValueChange={v => setSecurity(p => ({ ...p, dateFormat: v }))}>
                    <SelectTrigger className="bg-[#1e293b] border-[#334155] text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="DD/MM/YYYY">DD/MM/YYYY</SelectItem>
                      <SelectItem value="MM/DD/YYYY">MM/DD/YYYY</SelectItem>
                      <SelectItem value="YYYY-MM-DD">YYYY-MM-DD</SelectItem>
                      <SelectItem value="DD-MM-YYYY">DD-MM-YYYY</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}

          {/* Step 6: Review */}
          {currentStep === 6 && (
            <div className="space-y-6">
              <h2 className="text-lg font-semibold text-white">Review & Activate</h2>
              <p className="text-[#9ca3af] text-sm">Review your configuration before activating</p>

              <div className="grid grid-cols-2 gap-4 text-sm">
                <div className="bg-[#1e293b] rounded-lg p-4">
                  <h3 className="text-[#7c3aed] font-medium mb-2">Company Profile</h3>
                  <p className="text-white">{companyProfile.companyName || "—"}</p>
                  <p className="text-[#9ca3af]">{companyProfile.city}, {companyProfile.country}</p>
                  <p className="text-[#9ca3af]">Timezone: {companyProfile.timezone}</p>
                  <p className="text-[#9ca3af]">Currency: {companyProfile.defaultCurrency}</p>
                </div>
                <div className="bg-[#1e293b] rounded-lg p-4">
                  <h3 className="text-[#7c3aed] font-medium mb-2">Attendance Policy</h3>
                  <p className="text-[#9ca3af]">Shift: {attendancePolicy.defaultShiftStartTime} – {attendancePolicy.defaultShiftEndTime}</p>
                  <p className="text-[#9ca3af]">Present threshold: {attendancePolicy.minHoursForPresent}h</p>
                  <p className="text-[#9ca3af]">Half-day threshold: {attendancePolicy.minHoursForHalfDay}h</p>
                  <p className="text-[#9ca3af]">Working days: {Object.entries(attendancePolicy.workingDays).filter(([, v]) => v).map(([k]) => k.slice(0, 3)).join(", ")}</p>
                </div>
                <div className="bg-[#1e293b] rounded-lg p-4">
                  <h3 className="text-[#7c3aed] font-medium mb-2">Leave Types</h3>
                  {leaveTypes.map((lt, i) => (
                    <p key={i} className="text-[#9ca3af]">{lt.name}: {lt.maxDaysPerYear > 0 ? `${lt.maxDaysPerYear} days/yr` : "Unlimited"} ({lt.isPaid ? "Paid" : "Unpaid"})</p>
                  ))}
                </div>
                <div className="bg-[#1e293b] rounded-lg p-4">
                  <h3 className="text-[#7c3aed] font-medium mb-2">Work Rules</h3>
                  <p className="text-[#9ca3af]">Daily: {workRules.requiredDailyHours}h | Weekly: {workRules.requiredWeeklyHours}h</p>
                  <p className="text-[#9ca3af]">Max overtime: {workRules.maxOvertimeHoursPerDay}h/day</p>
                  <p className="text-[#9ca3af]">Pay cycle: {workRules.payCycleType}</p>
                </div>
                <div className="bg-[#1e293b] rounded-lg p-4">
                  <h3 className="text-[#7c3aed] font-medium mb-2">Holidays</h3>
                  <p className="text-[#9ca3af]">{holidays.length} holidays configured</p>
                </div>
                <div className="bg-[#1e293b] rounded-lg p-4">
                  <h3 className="text-[#7c3aed] font-medium mb-2">Security</h3>
                  <p className="text-[#9ca3af]">Session timeout: {security.sessionTimeoutDays} days</p>
                  <p className="text-[#9ca3af]">Date format: {security.dateFormat}</p>
                </div>
              </div>
            </div>
          )}

          {/* Navigation */}
          <div className="flex justify-between mt-8">
            <Button
              variant="outline"
              onClick={() => setCurrentStep(s => Math.max(0, s - 1))}
              disabled={currentStep === 0}
              className="border-[#334155] text-[#9ca3af]"
            >
              Back
            </Button>
            {currentStep < 6 ? (
              <Button
                onClick={handleNext}
                disabled={saveStepMutation.isPending}
                className="bg-[#7c3aed] hover:bg-[#6d28d9] text-white"
              >
                {saveStepMutation.isPending ? "Saving..." : "Next"}
              </Button>
            ) : (
              <Button
                onClick={handleComplete}
                disabled={completeMutation.isPending}
                className="bg-[#7c3aed] hover:bg-[#6d28d9] text-white"
              >
                {completeMutation.isPending ? "Activating..." : "Activate"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
