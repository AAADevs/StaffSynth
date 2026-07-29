import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { AuthDialog } from "@/components/auth-dialog";
import { 
  Search, 
  Clock, 
  Fingerprint, 
  Calendar, 
  Activity, 
  DollarSign, 
  Shield, 
  Check, 
  Twitter, 
  Heart, 
  Instagram, 
  Hash,
  Sparkles,
  Users,
  TrendingUp,
  Zap
} from "lucide-react";
import { APP_LOGO } from "@/lib/constants";
import { AnimatedBorder } from "@/components/ui/animated-border";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

// Graph styling (inline SVG to match design)

export default function Landing() {
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [invitationToken, setInvitationToken] = useState<string | null>(null);

  // Pricing Toggle
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annually">("monthly");

  // Add class to body for CSS targeting
  useEffect(() => {
    document.body.classList.add('landing-page');
    document.documentElement.classList.add('landing-page');
    return () => {
      document.body.classList.remove('landing-page');
      document.documentElement.classList.remove('landing-page');
    };
  }, []);

  // Check for invitation token in URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get("invite");
    if (inviteToken) {
      setInvitationToken(inviteToken);
      setAuthMode("signup");
      setAuthDialogOpen(true);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const handleGetStarted = () => {
    setAuthMode("signin");
    setAuthDialogOpen(true);
  };

  // Heatmap colors (5 rows x 13 columns)
  const heatmapColors = [
    ["#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)"],
    ["rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)"],
    ["rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff"],
    ["#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)"],
    ["rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff", "#51a2ff", "rgba(142,197,255,0.8)", "rgba(43,127,255,0.6)", "rgba(142,197,255,0.4)", "#2b7fff"],
  ];

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0a0118]" data-landing-page>
      {/* Background gradient blurs */}
      <div className="absolute -left-[207px] -top-[99px] h-[818px] w-[818px] rounded-full bg-[rgba(47,140,255,0.2)] opacity-[0.989] blur-[120px]" />
      <div className="absolute left-[1207.5px] top-[2222.38px] h-[1030px] w-[1031px] rounded-full bg-[rgba(47,140,255,0.2)] opacity-[0.989] blur-[154.35px]" />
      <div className="absolute left-[1082px] -top-5 h-[710px] w-[711px] rounded-full bg-[rgba(152,16,250,0.3)] opacity-[0.511] blur-[120px]" />
      <div className="absolute -left-[307.42px] top-[2348.88px] h-[895px] w-[1437px] rounded-full bg-[rgba(152,16,250,0.2)] opacity-[0.511] blur-[125.35px]" />
      <div className="absolute left-[526px] top-[808px] h-[358px] w-[358px] rounded-full bg-[rgba(0,184,219,0.2)] blur-[100px]" />
      <div className="absolute left-[142px] top-[3256px] h-[614px] w-[705px] rounded-full bg-[rgba(0,184,219,0.1)] blur-[132.45px]" />

      {/* Header */}
      <header className="relative z-10 flex items-center justify-between px-6 pt-6 sm:px-[107px] sm:pt-10">
        <div className="h-[72px] w-[72px] sm:h-[100px] sm:w-[100px]">
          <img 
            src={APP_LOGO} 
              alt="StaffSynth Logo" 
            className="h-full w-full object-contain drop-shadow-[0px_0px_16px_rgba(47,140,255,0.3)]"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = "none";
            }}
            />
          </div>
        
        <AnimatedBorder borderRadius="10px" duration={5} lightColor="rgba(195, 196, 197, 0.8)">
        <div className="relative">
            <div className="absolute h-[54px] w-[137px] rounded-full bg-[rgba(28,94,214,0.4)] opacity-[0.857] blur-lg" />
          <button
            onClick={handleGetStarted}
              className="relative flex h-[46px] w-[120px] items-center justify-center rounded-[10px] bg-[rgba(8,13,31,0.6)] px-[12px] py-[8px] text-[14px] font-medium leading-[20px] text-[#c3c8d9] transition-opacity hover:opacity-90 sm:h-[54px] sm:w-[137px] sm:px-[15px] sm:py-[10px] sm:text-[18px]"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            Get Started
          </button>
        </div>
        </AnimatedBorder>
      </header>

      {/* Hero Section */}
      <section className="relative z-10 px-6 pt-16 pb-16 sm:px-[120px] sm:pt-[140px] sm:pb-20">
        <div className="flex flex-col items-start justify-between gap-10 lg:flex-row lg:items-start lg:gap-8">
          {/* Left Content */}
          <div className="flex-1 space-y-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            <h1 className="text-[40px] font-normal leading-[46px] text-white sm:text-[72px] sm:leading-[79.2px]">
              <span className="block">Cloud HR Management.</span>
              <span className="block">Built for Modern Teams.</span>
            </h1>
            <p className="w-full max-w-[555px] text-[16px] leading-[26px] text-[#90a1b9] whitespace-pre-wrap sm:text-[20px] sm:leading-[32.5px]">
              {`Simplify workforce management with StaffSynth, a cloud-based HR Management System that centralizes biometric attendance, employee management, organizational structure, leave tracking, payroll, and reporting. No local installation required—simply connect your biometric device through a Static IP and manage your workforce securely from anywhere. `}
            </p>
          </div>

          {/* Right Dashboard Cards */}
          <div className="flex w-full flex-col gap-4 lg:w-auto">
            {/* Top Row - Two Small Cards */}
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:gap-4 lg:self-end">
              {/* Real-Time Attendance Card */}
              <AnimatedBorder borderRadius="24px" duration={4} lightColor="rgba(195, 196, 197, 0.8)">
                <div className="relative h-[110px] w-full overflow-hidden rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[20px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[119px] sm:w-[154px] sm:p-[25px]">
                <div className="absolute left-[24px] top-[24px] h-6 w-6 blur-[25px]" style={{ backgroundImage: "linear-gradient(135deg, rgba(5, 223, 114, 0.6) 0%, rgba(0, 212, 146, 0.6) 100%)" }} />
                <div className="relative mb-2 flex items-center gap-2">
                  <Clock className="h-6 w-6 text-green-400" />
                </div>
                <div className="h-[44px]">
                  <p className="text-[12px] leading-[20px] tracking-[0.3px] text-white whitespace-nowrap sm:text-[13px] sm:leading-[23px]" style={{ fontFamily: "Arial, sans-serif" }}>
                    <span className="block">Cloud HR</span>
                    <span className="block">Platform</span>
                  </p>
          </div>
                </div>
              </AnimatedBorder>

              {/* Smart Integrations Card */}
              <AnimatedBorder borderRadius="24px" duration={6} lightColor="rgba(195, 196, 197, 0.8)">
                <div className="relative h-[110px] w-full overflow-hidden rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[20px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[119px] sm:w-[201px] sm:p-[25px]">
                <div className="absolute left-[24px] top-[24px] h-6 w-6 blur-[25px]" style={{ backgroundImage: "linear-gradient(135deg, rgba(255, 62, 122, 0.48) 0%, rgba(255, 123, 212, 0.6) 100%)" }} />
                <div className="relative mb-2 flex items-center gap-2">
                  <Fingerprint className="h-6 w-6 text-pink-400" />
                  </div>
                <p className="text-[12px] leading-[18px] text-white sm:text-[13px] sm:leading-[19.5px]" style={{ fontFamily: "Arial, sans-serif" }}>
                  Biometric Integration
                </p>
                <div className="absolute left-[94px] top-[calc(50%+15px)] h-[136px] w-[136px] -translate-y-1/2 opacity-20">
                  <Fingerprint className="h-full w-full text-pink-400" />
                </div>
              </div>
              </AnimatedBorder>
            </div>

            {/* Search Bar */}
            <div className="flex h-[64px] w-full items-center gap-4 rounded-[20px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] px-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[82px] sm:w-[552px] sm:self-end sm:px-[21px]">
              <div className="relative h-5 w-5 shrink-0">
                <Search className="h-5 w-5 text-[#62748e]" />
              </div>
              <input
                type="text"
                placeholder="Search employees, reports..."
                className="flex-1 bg-transparent text-[15px] text-[#62748e] placeholder:text-[#62748e] focus:outline-none"
                style={{ fontFamily: "Arial, sans-serif" }}
              />
              <div className="relative h-10 w-10 shrink-0 rounded-[14px] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)]" style={{ backgroundImage: "linear-gradient(135deg, rgba(246, 51, 154, 0.2) 0%, rgba(152, 16, 250, 0.2) 100%)" }}>
                <div className="flex h-full w-full items-center justify-center">
                  <Search className="h-5 w-5 text-white" />
                </div>
              </div>
            </div>
           
            {/* Middle Row - Total Active Employees and Real-Time Activity Feed Side by Side */}
            <div className="flex flex-col gap-4 lg:flex-row">
              {/* Total Active Employees Card with Graph - Hardcoded positions from Figma */}
              <AnimatedBorder borderRadius="24px" duration={5} lightColor="rgba(195, 196, 197, 0.8)">
                <div className="relative h-[300px] w-full rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[20px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden sm:h-[372px] sm:w-[546px] sm:p-[25px]">
                {/* Inner container matching Figma Group 1000004460 - width matches available space */}
                <div className="relative w-full h-full">
                  {/* Number "1,069" - positioned at x=25, y=27.5 (relative to inner group) */}
                  <p className="absolute left-0 top-0 text-[40px] font-bold leading-[44px] text-white sm:top-[2.5px] sm:text-[56px] sm:leading-[56px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    2,548
                  </p>
                  
                  {/* Title "Total Active Employees" - positioned at x=25, y=99.5 */}
                  
                  <p className="absolute left-0 top-[56px] text-[12px] font-medium tracking-[1px] text-[#c3c8d9] sm:top-[74.5px] sm:text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Employees Managed
                  </p>
                  
                  {/* Unified line chart to match design */}
                  <div className="absolute left-0 right-0 bottom-0 top-[96px] sm:top-[110px]">
                    <svg width="100%" height="100%" viewBox="0 0 520 230" preserveAspectRatio="none" className="block h-full w-full">
                      <defs>
                        <linearGradient id="landingBlueFill" x1="0%" y1="0%" x2="0%" y2="100%">
                          <stop offset="0%" stopColor="#2f8cff" stopOpacity="0.25" />
                          <stop offset="100%" stopColor="#2f8cff" stopOpacity="0.02" />
                        </linearGradient>
                        <linearGradient id="landingPurpleFill" x1="0%" y1="0%" x2="0%" y2="100%">
                          <stop offset="0%" stopColor="#b24cff" stopOpacity="0.25" />
                          <stop offset="100%" stopColor="#b24cff" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>

                      {/* Blue line + fill */}
                      <path
                        d="M 0 190 C 60 170, 120 150, 180 160 C 230 170, 270 200, 320 175 C 360 155, 400 130, 450 135 C 485 140, 505 150, 520 145"
                        fill="none"
                        stroke="#2f8cff"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M 0 190 C 60 170, 120 150, 180 160 C 230 170, 270 200, 320 175 C 360 155, 400 130, 450 135 C 485 140, 505 150, 520 145 L 520 230 L 0 230 Z"
                        fill="url(#landingBlueFill)"
                      />

                      {/* Purple line + fill */}
                      <path
                        d="M 0 210 C 70 170, 130 150, 200 140 C 250 135, 290 155, 330 150 C 370 145, 420 130, 470 110 C 495 100, 510 90, 520 85"
                        fill="none"
                        stroke="#b24cff"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M 0 210 C 70 170, 130 150, 200 140 C 250 135, 290 155, 330 150 C 370 145, 420 130, 470 110 C 495 100, 510 90, 520 85 L 520 230 L 0 230 Z"
                        fill="url(#landingPurpleFill)"
                      />

                      {/* Accent dots */}
                      <circle cx="520" cy="85" r="4" fill="#b24cff" />
                      <circle cx="200" cy="140" r="5" fill="#b24cff" stroke="#ffffff" strokeWidth="2" />
                      <circle cx="520" cy="145" r="3" fill="#2f8cff" />
                    </svg>
                  </div>
                  
                </div>
              </div>
              </AnimatedBorder>
         

              {/* Real-Time Activity Feed Card */}
              <AnimatedBorder borderRadius="24px" duration={7} lightColor="rgba(195, 196, 197, 0.8)">
                <div className="relative h-[300px] w-full rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[20px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[372px] sm:w-[201px] sm:p-[25px]">
                <p className="mb-4 text-[14px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Today's Workforce Activity
                </p>
                <div className="mb-4 flex flex-col gap-4">
                  <div className="relative h-14 w-14 rounded-full shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)]" style={{ backgroundImage: "linear-gradient(135deg, rgba(0, 211, 242, 1) 0%, rgba(81, 162, 255, 1) 50%, rgba(43, 127, 255, 1) 100%)" }}>
                    <p className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[24px] font-medium leading-[22.5px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      SD
                    </p>
                  </div>
                  <div>
                    <p className="text-[15px] font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Sarah Daniels
                    </p>
                    <p className="text-[13px] leading-[19.5px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      HR Operations Manager
                    </p>
                  </div>
                </div>
                <p className="mb-4 text-[12px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Checked In • 09:01 AM
                </p>
                <div className="mb-4 flex items-center gap-2">
                  <p className="text-[16px] font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Updates
                  </p>
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#fb2c36] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)]">
                    <span className="text-[13px] text-white" style={{ fontFamily: "Arial, sans-serif" }}>3</span>
                  </div>
                </div>
                <div className="flex flex-col gap-[3px] text-[12px] leading-[21px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  <p>Payroll Approved</p>
                  <p>2 Leave Requests</p>
                  <p>18 Employees Checked In</p>
                </div>
              </div>
              </AnimatedBorder>
            </div>

            {/* Employee Performance Heatmap */}
            <AnimatedBorder borderRadius="28px" duration={5} lightColor="rgba(195, 196, 197, 0.8)" className="w-full lg:self-end">
              <div className="relative h-auto w-full rounded-[28px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-5 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[363px] sm:w-[703px] sm:p-[29px]">
              <p className="mb-4 text-[13px] leading-[21px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Attendance & Productivity Overview
              </p>
              <div className="grid grid-cols-13 gap-1 sm:gap-2" style={{ gridTemplateColumns: "repeat(13, minmax(0, 1fr))" }}>
                {heatmapColors.map((row, rowIndex) =>
                  row.map((color, colIndex) => (
                    <div
                      key={`${rowIndex}-${colIndex}`}
                      className="h-[20px] rounded-[6px] sm:h-[46px] sm:rounded-[8px]"
                      style={{
                        backgroundColor: color,
                        boxShadow: color === "#2b7fff" 
                          ? "0px 4px 6px -1px rgba(43,127,255,0.5), 0px 2px 4px -2px rgba(43,127,255,0.5)"
                          : color === "#51a2ff"
                          ? "0px 1px 3px 0px rgba(81,162,255,0.5), 0px 1px 2px -1px rgba(81,162,255,0.5)"
                          : "none"
                      }}
                    />
                  ))
                )}
              </div>
            </div>
            </AnimatedBorder>
          </div>
        </div>
      </section>

      {/* How StaffSynth Helps You Section */}
      <section className="relative z-10 px-6 py-16 overflow-hidden sm:px-[120px] sm:py-20">
        {/* Decorative background elements */}
        {/* Center Sphere - Layer 1 - Decorative element */}
        <div className="absolute left-[1100px] top-1/2 -translate-x-1/2 -translate-y-1/2 opacity-20 w-[759.827px] h-[759.827px] pointer-events-none">
          <div className="w-full h-full rounded-full bg-gradient-to-br from-purple-500/20 to-pink-500/20 blur-3xl" />
        </div>
        {/* Center Sphere - Layer 2 - Decorative element */}
        <div className="absolute left-[1100px] top-1/2 -translate-x-1/2 -translate-y-1/2 opacity-20 w-[759.827px] h-[759.827px] pointer-events-none">
          <div className="w-full h-full rounded-full bg-gradient-to-br from-blue-500/20 to-cyan-500/20 blur-3xl" />
        </div>
        {/* Liquid Glass */}
        <div className="absolute left-[1100px] top-1/2 -translate-x-1/2 -translate-y-1/2 opacity-20 overflow-hidden rounded-full w-[1000px] h-[1000px] pointer-events-none" style={{
          boxShadow: "inset 1px 1px 4px 1px rgba(255,63,191,0.9), inset 1px 1px 16px 3px rgba(178,76,255,0.5), inset 46px 68px 100px 62px rgba(142,49,217,0.25)"
        }} />
        {/* Blue Sphere */}
        <div className="absolute left-[150px] top-[750px] -translate-y-1/2 opacity-10 rounded-full w-[400px] h-[400px] pointer-events-none" style={{
          boxShadow: "inset 0px 0px 0px 300px rgba(47,140,255,0.2), inset 0px 0px 0px 300px #2f8cff, inset 0px 0px 4px 1px rgba(225,250,255,0.4), inset 0px 0px 24px 1px rgba(195,228,255,0.65), inset 0px 0px 77px 0px rgba(225,225,255,0.94), inset 0px 0px 57px 20px rgba(28,94,214,0.35), inset 0px 0px 100px 23px rgba(28,94,214,0.2)"
        }} />
        {/* Liquid Glass Small */}
        <div className="absolute left-[30px] top-[750px] -translate-y-1/2 opacity-20 overflow-hidden rounded-full w-[619.544px] h-[619.544px] pointer-events-none" style={{
          boxShadow: "inset 1px 1px 4px 1px rgba(63, 92, 255, 0.9), inset 1px 1px 16px 3px rgba(76, 79, 255, 0.5), inset 46px 68px 100px 62px rgba(49, 74, 217, 0.25)"
        }} />
        
        <h2 className="mb-6 text-[36px] font-normal leading-[44px] text-white relative z-10 sm:text-[72px] sm:leading-[79.2px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          <span className="block">Everything You Need to</span>
          <span className="block">Manage Your Workforce</span>
        </h2>
        <p className="mb-10 w-full max-w-[961px] text-[16px] leading-[26px] text-[#90a1b9] whitespace-pre-wrap relative z-10 sm:mb-12 sm:text-[20px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          {`StaffSynth combines cloud HR management, biometric attendance, payroll, leave management, employee records, organizational structure, and reporting into one secure platform, helping businesses improve productivity while reducing manual work.`}
        </p>

        {/* Feature Cards Row 1 */}
        <div className="mb-5 flex flex-col gap-5 relative z-10 lg:flex-row">
          {/* Employee Scheduling */}
          <AnimatedBorder borderRadius="28px" duration={3} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative h-auto w-full rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[300px] sm:w-[591px] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="absolute left-8 top-8 h-20 w-20 rounded-full bg-[rgba(255,63,191,0.4)] blur-[25px]" />
            <div className="relative mb-6 ml-6 mt-4">
              <Calendar className="h-9 w-9 text-pink-400" />
            </div>
            <h3 className="mb-3 mt-12 text-[22px] leading-[33px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Employee & Company Structure
            </h3>
            <p className="text-[14px] leading-[22px] text-[#c3c8d9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Organize departments, teams, reporting hierarchy, designations, and employee records from one centralized cloud HR platform.
            </p>
            </div>
          </AnimatedBorder>

          {/* Real-Time Attendance */}
          <AnimatedBorder borderRadius="28px" duration={6} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative h-auto w-full rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[300px] sm:w-[333px] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="absolute left-8 top-8 h-20 w-20 rounded-full blur-[25px]" style={{ backgroundImage: "linear-gradient(135deg, rgba(5, 223, 114, 0.3) 0%, rgba(0, 212, 146, 0.3) 100%)" }} />
            <div className="relative mb-6 ml-6 mt-4">
              <Activity className="h-9 w-9 text-green-400" />
            </div>
            <h3 className="mb-3 mt-12 text-[22px] leading-[33px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Cloud Connectivity
            </h3>
            <p className="text-[14px] leading-[22px] text-[#c3c8d9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              No local installation required. Access StaffSynth securely from anywhere by connecting your biometric device using a Static IP.
            </p>
            </div>
          </AnimatedBorder>

          {/* Automated Payroll */}
          <AnimatedBorder borderRadius="28px" duration={4} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative h-auto w-full rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[300px] sm:w-[333px] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="absolute left-8 top-8 h-20 w-20 rounded-full bg-[rgba(118,180,255,0.3)] blur-[25px]" />
            <div className="relative mb-6 ml-6 mt-4">
              <DollarSign className="h-9 w-9 text-blue-400" />
            </div>
            <h3 className="mb-3 mt-12 text-[22px] leading-[33px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Smart Payroll
            </h3>
            <p className="text-[14px] leading-[22px] text-[#c3c8d9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Automatically calculate salaries, overtime, deductions, and allowances while generating accurate payroll and compliance-ready reports.
            </p>
                  </div>
          </AnimatedBorder>
                </div>

        {/* Feature Cards Row 2 */}
        <div className="flex flex-col gap-5 relative z-10 lg:flex-row">
          {/* Smart Integrations */}
          <AnimatedBorder borderRadius="28px" duration={7} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative h-auto w-full rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[300px] sm:w-[419px] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="absolute left-8 top-8 h-20 w-20 rounded-full bg-[rgba(255,63,191,0.4)] blur-[25px]" />
            <div className="relative mb-6 ml-6 mt-4">
              <Fingerprint className="h-9 w-9 text-pink-400" />
            </div>
            <h3 className="mb-3 mt-12 text-[22px] leading-[33px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Biometric Attendance
            </h3>
            <p className="mt-4 text-[14px] leading-[22px] text-[#c3c8d9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Sync biometric devices through a Static IP and monitor attendance, late arrivals, work hours, overtime, and shifts in real time.
            </p>
                  </div>
          </AnimatedBorder>

          {/* Secure & Reliable */}
          <AnimatedBorder borderRadius="28px" duration={5} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative h-auto w-full rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[300px] sm:w-[857px] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="absolute left-8 top-8 h-20 w-20 rounded-full blur-[25px]" style={{ backgroundImage: "linear-gradient(135deg, rgba(5, 223, 114, 0.3) 0%, rgba(0, 212, 146, 0.3) 100%)" }} />
            <div className="relative mb-6 ml-6 mt-4">
              <Shield className="h-9 w-9 text-green-400" />
            </div>
            <h3 className="mb-3 mt-12 text-[22px] leading-[33px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Enterprise Security
            </h3>
            <p className="text-[14px] leading-[22px] text-[#c3c8d9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Protect sensitive HR data with role-based access, encrypted cloud storage, activity logs, automatic backups, and secure authentication.
            </p>
            </div>
          </AnimatedBorder>
                  </div>
      </section>

      {/* Why Businesses Choose StaffSynth Section */}
      <section className="relative z-10 px-6 py-16 sm:px-[120px] sm:py-20">
        <h2 className="mb-6 text-[36px] font-normal leading-[44px] text-white sm:text-[72px] sm:leading-[79.2px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Why Businesses Trust StaffSynth?
        </h2>
        <p className="mb-10 mt-4 w-full max-w-[1000px] text-[16px] leading-[26px] text-[#90a1b9] whitespace-pre-wrap sm:mb-14 sm:pb-12 sm:text-[20px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        Built for startups, SMEs, enterprises, healthcare, education, logistics, retail, manufacturing, corporate offices, and multi-location organizations seeking a secure cloud HR management solution.
        </p>

        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 sm:gap-20">
          {/* Leave Management */}
          <div className="relative flex flex-col items-center gap-5">
            <p className="text-[22px] font-medium leading-[28px] text-[#ffc0d1] text-center sm:text-[30px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Smart Leave Management
            </p>
            <p className="text-[16px] leading-[26px] text-[#c3c8d9] text-center w-full max-w-[555.398px] whitespace-pre-wrap sm:text-[20px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Employees can request annual, sick, casual, and unpaid leave online while managers review, approve, and monitor balances from one centralized dashboard.
            </p>
            <div className="absolute left-[198px] top-[3px] h-[33px] w-[270px] rounded-full bg-[rgba(255,63,191,0.3)] blur-[25px]" />
                </div>

          {/* Instant setup */}
          <div className="relative flex flex-col items-center gap-5">
            <p className="text-[22px] font-medium leading-[28px] text-[#c4ffd0] text-center sm:text-[30px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              No Local Installation
            </p>
            <p className="text-[16px] leading-[26px] text-[#c3c8d9] text-center w-full max-w-[555.398px] whitespace-pre-wrap sm:text-[20px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Simply connect your biometric device using a Static IP and start managing attendance, payroll, and HR operations from anywhere.
            </p>
            <div className="absolute left-[245px] top-[3px] h-[33px] w-[180px] rounded-full blur-[25px]" style={{ backgroundImage: "linear-gradient(169.61114218453037deg, rgba(5, 223, 114, 0.3) 0%, rgba(0, 212, 146, 0.3) 100%)" }} />
            </div>

          {/* Real-time employee insights */}
          <div className="relative flex flex-col items-center gap-5">
            <p className="text-[22px] font-medium leading-[28px] text-[#76b4ff] text-center sm:text-[30px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Real-Time Workforce Insights
            </p>
            <p className="text-[16px] leading-[26px] text-[#c3c8d9] text-center w-full max-w-[555.398px] whitespace-pre-wrap sm:text-[20px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Track attendance, working hours, overtime, late arrivals, leave history, payroll data, and workforce performance with live dashboards.
            </p>
            <div className="absolute left-[140px] top-[3px] h-[33px] w-[387px] rounded-full bg-[rgba(118,180,255,0.3)] blur-[25px]" />
            </div>

          {/* Scale easily: */}
          <div className="relative flex flex-col items-center gap-5">
            <p className="text-[22px] font-medium leading-[28px] text-[#ffe7ae] text-center sm:text-[30px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Built to Scale
            </p>
            <p className="text-[16px] leading-[26px] text-[#c3c8d9] text-center w-full max-w-[555.398px] whitespace-pre-wrap sm:text-[20px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
               Start with a small team and expand effortlessly by adding employees, branches, departments, and user licenses as your business grows. 
            </p>
            <div className="absolute left-[254px] top-[3px] h-[33px] w-[180px] rounded-full bg-[rgba(255,184,76,0.1)] blur-[25px]" />
                  </div>
                </div>
      </section>

      {/* Subscription/Pricing Section */}
      <section className="relative z-10 px-6 py-16 sm:px-[120px] sm:py-20">
        <h2 className="mb-6 text-[36px] font-normal leading-[44px] text-white sm:text-[72px] sm:leading-[79.2px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          <span className="block">Time Tracking System</span>
          <span className="block">That Scales With Your Business</span>
        </h2>
        <p className="mb-10 mt-4 w-full max-w-[961px] text-[16px] leading-[26px] text-[#90a1b9] whitespace-pre-wrap sm:mb-14 sm:text-[20px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Choose a pricing plan to initiate Employee time tracking based on your budget and needs.
        </p>

        <div className="flex flex-col gap-6 sm:flex-row sm:gap-[30px] sm:justify-start">
          {/* Free Trial Card */}
          <AnimatedBorder borderRadius="16px" duration={4} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative flex flex-col h-auto w-full rounded-[16px] border border-[rgba(255,255,255,0.1)] bg-transparent p-6 sm:h-[510px] sm:w-[302px]">
              <div className="relative flex items-center justify-center h-12 w-12 rounded-full mb-4">
                <div className="relative shrink-0 size-6 z-10">
                  <Sparkles className="h-6 w-6 text-blue-400" />
                </div>
                <div className="absolute bg-[rgba(118,180,255,0.1)] blur-[25px] filter left-1/2 rounded-[20px] size-12 top-1/2 translate-x-[-50%] translate-y-[-50%]" />
              </div>
              <h3 className="font-bold leading-[27px] text-[18px] text-white mb-3" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Free Trial
              </h3>
              <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px] mb-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Perfect if you're just getting started with your podcast promotion.
              </p>
              <div className="flex items-baseline gap-2 mb-6">
                <p className="font-bold leading-[36px] text-[30px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  $0
                </p>
                <p className="font-normal leading-5 text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  /3 Days
                </p>
              </div>
              <div className="flex flex-col gap-3 mb-6 flex-1">
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Full access to all features
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Unlimited employees
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Priority onboarding support
                  </p>
                </div>
              </div>
              <PurpleLiquidButton className="w-full" height={40} borderRadius={10} onClick={handleGetStarted}>
                Start for Free
              </PurpleLiquidButton>
            </div>
          </AnimatedBorder>

          {/* Starter Card */}
          <AnimatedBorder borderRadius="16px" duration={4} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative flex flex-col h-auto w-full rounded-[16px] border border-[rgba(255,255,255,0.1)] bg-transparent p-6 sm:h-[510px] sm:w-[302px]">
              <div className="relative flex items-center justify-center h-12 w-12 rounded-full mb-4">
                <div className="relative shrink-0 size-6 z-10">
                  <Users className="h-6 w-6 text-purple-400" />
                </div>
                <div className="absolute bg-[rgba(204,142,255,0.1)] blur-[25px] filter left-1/2 rounded-[20px] size-12 top-1/2 translate-x-[-50%] translate-y-[-50%]" />
              </div>
              <h3 className="font-bold leading-[27px] text-[18px] text-[#f9faff] mb-3" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Starter
              </h3>
              <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px] mb-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Take your podcast promotion to the next level with more features.
              </p>
              <div className="flex items-baseline gap-2 mb-6">
                <p className="font-bold leading-[36px] text-[30px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  $9.99
                </p>
                <p className="font-normal leading-5 text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  /month
                </p>
              </div>
              <div className="flex flex-col gap-3 mb-6 flex-1">
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Up to 10 employees
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    1 Admin
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Time & attendance tracking
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Shift scheduling
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Basic reports
                  </p>
                </div>
              </div>
              <PurpleLiquidButton className="w-full" height={40} borderRadius={10} onClick={handleGetStarted}>
                Select Plan
              </PurpleLiquidButton>
            </div>
          </AnimatedBorder>

          {/* Growth Card - Most Popular */}
          <AnimatedBorder borderRadius="16px" duration={4} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative flex flex-col h-auto w-full rounded-[16px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,184,76,0.1)] p-6 sm:h-[510px] sm:w-[302px]">
              <div className="absolute h-7 left-1/2 rounded-full top-[-13px] translate-x-[-50%] w-[104.266px] z-10" style={{ backgroundImage: "linear-gradient(90deg, rgba(208, 135, 0, 0.2) 0%, rgba(253, 199, 0, 0.2) 100%), linear-gradient(90deg, rgba(8, 13, 31, 0.3) 0%, rgba(8, 13, 31, 0.3) 100%)" }}>
                <p className="absolute font-medium leading-4 left-4 not-italic text-[12px] text-white top-[6px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Most Popular
                </p>
              </div>
              <div className="relative flex items-center justify-center h-12 w-12 rounded-full mb-4">
                <div className="relative shrink-0 size-6 z-10">
                  <TrendingUp className="h-6 w-6 text-pink-400" />
                </div>
                <div className="absolute bg-[rgba(255,123,212,0.1)] blur-[25px] filter left-1/2 rounded-[20px] size-12 top-1/2 translate-x-[-50%] translate-y-[-50%]" />
              </div>
              <h3 className="font-bold leading-[27px] text-[18px] text-white mb-3" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Growth
              </h3>
              <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px] mb-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Completely automate the promotion of any podcast.
              </p>
              <div className="flex items-baseline gap-2 mb-6">
                <p className="font-bold leading-[36px] text-[30px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  $17.99
                </p>
                <p className="font-normal leading-5 text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  /month
                </p>
              </div>
              <div className="flex flex-col gap-3 mb-6 flex-1">
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Up to 25 employees
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    1 Admin
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Automated payroll
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Automated payroll
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Advanced reports
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Plus Everything in Starter
                  </p>
                </div>
              </div>
              <PurpleLiquidButton className="w-full" height={40} borderRadius={10} onClick={handleGetStarted}>
                Select Plan
              </PurpleLiquidButton>
            </div>
          </AnimatedBorder>

          {/* Scale Card */}
          <AnimatedBorder borderRadius="16px" duration={4} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative flex flex-col h-auto w-full rounded-[16px] border border-[rgba(255,255,255,0.1)] bg-transparent p-6 sm:h-[510px] sm:w-[302px]">
              <div className="relative flex items-center justify-center h-12 w-12 rounded-full mb-4">
                <div className="relative shrink-0 size-6 z-10">
                  <Zap className="h-6 w-6 text-yellow-400" />
                </div>
                <div className="absolute bg-[rgba(240,177,0,0.1)] blur-[25px] filter left-1/2 rounded-[20px] size-12 top-1/2 translate-x-[-50%] translate-y-[-50%]" />
              </div>
              <h3 className="font-bold leading-[27px] text-[18px] text-[#f9faff] mb-3" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Scale
              </h3>
              <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px] mb-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Enterprise-grade features for growing teams.
              </p>
              <div className="flex items-baseline gap-2 mb-6">
                <p className="font-bold leading-[36px] text-[30px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  $31.99
                </p>
                <p className="font-normal leading-5 text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  /month
                </p>
              </div>
              <div className="flex flex-col gap-3 mb-6 flex-1">
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Up to 50 employees
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    1 Admin
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Priority support
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Advanced integrations
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    <Check className="h-5 w-5 text-green-400" />
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Plus Everything in Growth
                  </p>
                </div>
              </div>
              <PurpleLiquidButton className="w-full" height={40} borderRadius={10} onClick={handleGetStarted}>
                Select Plan
              </PurpleLiquidButton>
            </div>
          </AnimatedBorder>
        </div>
      </section>

      {/* Testimonials Section */}
      <section className="relative z-10 px-6 py-16 sm:px-[120px] sm:py-20">
        <h2 className="mb-6 mt-20 text-[36px] font-normal leading-[44px] text-white sm:mt-60 sm:text-[72px] sm:leading-[79.2px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Testimonials
        </h2>
        <p className="mb-10 w-full max-w-[648px] text-[16px] leading-[26px] text-[#90a1b9] whitespace-pre-wrap sm:mb-12 sm:text-[20px] sm:leading-[32.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        Loved by Modern Teams.
        </p>

        <div className="flex justify-center sm:justify-end sm:-mt-80">
          <div className="flex w-full max-w-[727px] flex-col gap-6">
            {/* Ashley Parker Testimonial */}
            <div className="rounded-[28px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[33px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
              <div className="mb-6 flex items-start gap-4">
                <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-4 border-[rgba(0,211,242,0.4)] p-1" style={{ backgroundImage: "linear-gradient(135deg, rgba(0, 211, 242, 1) 0%, rgba(81, 162, 255, 1) 100%)" }}>
                  <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-blue-500 text-white text-xl font-semibold">
                    AP
                  </div>
                </div>
              <div>
                  <h3 className="text-[20px] leading-[30px] text-white" style={{ fontFamily: "Arial, sans-serif" }}>
                  Ashley Parker
                  </h3>
                  <p className="text-[14px] text-[#90a1b9]" style={{ fontFamily: "Arial, sans-serif" }}>
                  Operations Manager
                  </p>
                </div>
              </div>
              <p className="mb-6 text-[15px] leading-[24.375px] text-[#cad5e2]" style={{ fontFamily: "Arial, sans-serif" }}>
              Managing teams, tasks, and time is finally effortless. Everything we need is visible in real time.
              </p>
              <div className="flex gap-3">
                <button className="flex h-11 w-11 items-center justify-center rounded-[20px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                  <Twitter className="h-5 w-5 text-white/80" />
                </button>
                <button className="flex h-11 w-11 items-center justify-center rounded-[20px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                  <Hash className="h-5 w-5 text-white/80" />
                </button>
                  </div>
                </div>

            {/* Ethan Walker Testimonial */}
            <div className="rounded-[28px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[33px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
              <div className="mb-6 flex items-start gap-4">
                <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-4 border-[rgba(253,199,0,0.4)] p-1" style={{ backgroundImage: "linear-gradient(135deg, rgba(253, 199, 0, 1) 0%, rgba(255, 137, 4, 1) 100%)" }}>
                  <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-yellow-400 to-orange-500 text-white text-xl font-semibold">
                    EW
                  </div>
                </div>
                <div>
                  <h3 className="text-[20px] leading-[30px] text-white" style={{ fontFamily: "Arial, sans-serif" }}>
                  Ethan Walker
                  </h3>
                  <p className="text-[14px] text-[#90a1b9]" style={{ fontFamily: "Arial, sans-serif" }}>
                  Product Lead
                  </p>
                </div>
              </div>
              <p className="mb-6 text-[15px] leading-[24.375px] text-[#cad5e2]" style={{ fontFamily: "Arial, sans-serif" }}>
              From sprint planning to daily execution, this platform keeps our projects aligned and on track.
              </p>
              <div className="flex gap-3">
                <button className="flex h-11 w-11 items-center justify-center rounded-[34px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                  <Twitter className="h-5 w-5 text-white/80" />
                </button>
                <button className="flex h-11 w-11 items-center justify-center rounded-[34px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                  <Hash className="h-5 w-5 text-white/80" />
                </button>
                  </div>
                </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 border-t border-[rgba(255,255,255,0.1)] px-6 pb-16 pt-12 sm:px-[24px] sm:pb-[103.75px]">
        <div className="mb-5 flex items-center justify-center gap-3 px-0 sm:gap-4 sm:px-[96px]">
          <button className="flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(0,211,242,0.3)] bg-[rgba(0,184,219,0.1)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)] sm:h-16 sm:w-16">
            <Twitter className="h-6 w-6 text-cyan-400" />
          </button>
          <button className="flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(251,100,182,0.3)] bg-[rgba(246,51,154,0.1)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)] sm:h-16 sm:w-16">
            <Heart className="h-6 w-6 text-pink-400" />
          </button>
          <button className="flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(194,122,255,0.3)] bg-[rgba(173,70,255,0.1)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)] sm:h-16 sm:w-16">
            <Instagram className="h-6 w-6 text-purple-400" />
          </button>
          <button className="flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(255,255,255,0.05)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)] sm:h-16 sm:w-16">
            <Hash className="h-6 w-6 text-white/60" />
          </button>
        </div>
        <div className="relative flex flex-col items-center">
          <div className="absolute -top-5 left-1/2 h-[100px] w-[100px] -translate-x-1/2">
            <img 
              src={APP_LOGO} 
                alt="StaffSynth Logo" 
              className="h-full w-full object-contain drop-shadow-[0px_0px_16px_rgba(47,140,255,0.3)]"
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = "none";
              }}
              />
              </div>
          <div className="mt-20 flex flex-wrap items-center justify-center gap-8">
            <a href="#privacy" className="text-[14px] leading-[21px] text-[#90a1b9] hover:text-white transition-colors" style={{ fontFamily: "Arial, sans-serif" }}>
              Privacy Policy
            </a>
            <a href="#terms" className="text-[14px] leading-[21px] text-[#90a1b9] hover:text-white transition-colors" style={{ fontFamily: "Arial, sans-serif" }}>
              Terms of Service
            </a>
            <a href="#contact" className="text-[14px] leading-[21px] text-[#90a1b9] hover:text-white transition-colors" style={{ fontFamily: "Arial, sans-serif" }}>
              Contact
            </a>
            <a href="#support" className="text-[14px] leading-[21px] text-[#90a1b9] hover:text-white transition-colors" style={{ fontFamily: "Arial, sans-serif" }}>
              Support
            </a>
            </div>
          <p className="mt-4 text-[13px] leading-[19.5px] text-[#62748e]" style={{ fontFamily: "Arial, sans-serif" }}>
            © 2025 StaffSynth. All rights reserved.
          </p>
        </div>
      </footer>

      <AuthDialog
        open={authDialogOpen}
        onOpenChange={setAuthDialogOpen}
        defaultMode={authMode}
            invitationToken={invitationToken}
      />
    </div>
  );
}
