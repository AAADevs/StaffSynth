import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { AuthDialog } from "@/components/auth-dialog";
import { Search } from "lucide-react";
import { APP_LOGO } from "@/lib/constants";
import { AnimatedBorder } from "@/components/ui/animated-border";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

// Figma asset URLs
const imgImageStaffSynthLogo = "https://www.figma.com/api/mcp/asset/9995602f-f717-4b23-8bf0-721969df320b";
const imgImageEmmaRodriguez = "https://www.figma.com/api/mcp/asset/1e5cf207-473e-4061-95e9-0bb1544014f6";
const imgImageMichaelChen = "https://www.figma.com/api/mcp/asset/cbbbf0ce-b8fa-4e82-b11c-00acb99caeb0";
const imgIcon = "https://www.figma.com/api/mcp/asset/99597eaa-9055-4025-a65b-933adda2664e";
const imgIcon1 = "https://www.figma.com/api/mcp/asset/be61a01b-d1f0-4e40-b602-26284edda95d";
const imgIcon2 = "https://www.figma.com/api/mcp/asset/ce81a9d1-8328-4ff4-aa86-7bc9b2e5fddb";
const imgIcon3 = "https://www.figma.com/api/mcp/asset/f3aa5203-ebfd-4b0e-ae67-2eff25eea965";
const imgIcon4 = "https://www.figma.com/api/mcp/asset/6279f8d8-3e16-4dd2-92ae-526c74e0e51b";
const imgIcon5 = "https://www.figma.com/api/mcp/asset/7879bfa0-b2f0-480f-8353-b9719fa0c069";
const imgGravityUiFingerprint = "https://www.figma.com/api/mcp/asset/e748e1bc-8921-44ce-be0c-264a61e39f8a";
const imgBiFingerprint = "https://www.figma.com/api/mcp/asset/5453e344-486d-4310-8c7b-9fa45b1dd9e4";
const imgMdiTaskAuto = "https://www.figma.com/api/mcp/asset/890d4af1-5577-43f7-b283-23d1e5d7e481";
const imgGroup1000004461 = "https://www.figma.com/api/mcp/asset/7273088a-bc83-4e00-8e33-55317ecb45a7";
const imgGroup1000004464 = "https://www.figma.com/api/mcp/asset/52e3dcff-ea87-4902-906d-814ec32c1f2c";
const imgEllipse804 = "https://www.figma.com/api/mcp/asset/c9399086-5f6d-4442-bc15-e83919cd58c6";
const imgEllipse801 = "https://www.figma.com/api/mcp/asset/ae3091c8-aa27-4a1a-b2b3-3493b5d3614b";
const imgEllipse805 = "https://www.figma.com/api/mcp/asset/074d552d-4b68-4ed8-85ac-d18726891001";
const imgBlueSphere = "https://www.figma.com/api/mcp/asset/6720f4e2-db21-40b1-9f30-af2d21fb4b4e";
const imgLayer1 = "https://www.figma.com/api/mcp/asset/81272387-e6b3-43b4-9d91-d9ef3341d519";
const imgLayer2 = "https://www.figma.com/api/mcp/asset/5a9d3e7d-56fd-4370-b197-d3c78f417557";
const imgIcon6 = "https://www.figma.com/api/mcp/asset/d8ed1350-7f7c-429c-9738-8dd2c5795953";
const imgIcon7 = "https://www.figma.com/api/mcp/asset/4a811cee-a65b-4099-a6d6-e7bbcf9b9928";
const imgIcon8 = "https://www.figma.com/api/mcp/asset/78f71b53-e384-4444-a9ec-b96d01a82e61";
const imgGravityUiFingerprint1 = "https://www.figma.com/api/mcp/asset/a2856aef-413b-41bc-b922-b604e2b3d126";
const imgMynauiShield = "https://www.figma.com/api/mcp/asset/a84e7b33-d6d3-442e-add6-8869bd75554f";
const imgIcon9 = "https://www.figma.com/api/mcp/asset/d55897d4-e6cc-4c40-9014-3a3f169e9b77";
const imgIcon10 = "https://www.figma.com/api/mcp/asset/972963ae-2375-47ef-be7b-8abcfdeb36e3";
// Subscription section icons
const imgPricingIcon1 = "https://www.figma.com/api/mcp/asset/71181795-274b-41a2-8699-e261987cc95c";
const imgPricingIcon2 = "https://www.figma.com/api/mcp/asset/99af54e0-5a7b-472a-8d2f-8d115d3bb2f8";
const imgPricingIcon3 = "https://www.figma.com/api/mcp/asset/168a17df-737c-4f29-88ad-29b24e181f0d";
const imgPricingIcon4 = "https://www.figma.com/api/mcp/asset/ddfd5263-365d-4076-8b4c-61fde95e455d";
const imgCheckIcon = "https://www.figma.com/api/mcp/asset/ed7ec666-f051-477a-a1cd-88490a47ce2a";
// Decorative sphere elements for "How StaffSynth Helps You" section
const imgCenterSphereLayer1 = "https://www.figma.com/api/mcp/asset/12474b2d-0fdc-4ebd-9343-00c780e92300";
const imgCenterSphereLayer2 = "https://www.figma.com/api/mcp/asset/9a5ec9ca-2ff8-4894-bb16-c72dac38ff18";
const imgBlueSphereMask = "https://www.figma.com/api/mcp/asset/8a090d75-63a2-4de8-9cb5-daccb8689caa";

export default function Landing() {
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [invitationToken, setInvitationToken] = useState<string | null>(null);
  const [iconErrors, setIconErrors] = useState<Record<string, boolean>>({});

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
      <header className="relative z-10 flex items-center justify-between px-[107px] pt-10">
        <div className="h-[100px] w-[100px]">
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
              className="relative flex h-[54px] w-[137px] items-center justify-center rounded-[10px] bg-[rgba(8,13,31,0.6)] px-[15px] py-[10px] text-[18px] font-medium leading-[20px] text-[#c3c8d9] transition-opacity hover:opacity-90"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            Get Started
          </button>
        </div>
        </AnimatedBorder>
      </header>

      {/* Hero Section */}
      <section className="relative z-10 px-[120px] pt-[140px] pb-20">
        <div className="flex items-start justify-between gap-8">
          {/* Left Content */}
          <div className="flex-1 space-y-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            <h1 className="text-[72px] font-normal leading-[79.2px] text-white">
              <span className="block">Unify Your Workforce.</span>
              <span className="block">Simplify Operations.</span>
            </h1>
            <p className="w-[555px] text-[20px] leading-[32.5px] text-[#90a1b9] whitespace-pre-wrap">
              {`Stop Managing Timesheets. Start Managing Growth. Presenting our time & attendance solution to help you track time accurately, eliminate payroll errors, and manage attendance, all in one app. With Staff Synth, businesses can track employees’ time from Clock-In to Paycheck at their fingertips. `}
            </p>
          </div>

          {/* Right Dashboard Cards */}
          <div className="flex flex-col gap-4">
            {/* Top Row - Two Small Cards */}
            <div className="flex gap-4 self-end">
              {/* Real-Time Attendance Card */}
              <AnimatedBorder borderRadius="24px" duration={4} lightColor="rgba(195, 196, 197, 0.8)">
                <div className="relative h-[119px] w-[154px] overflow-hidden rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[25px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
                <div className="absolute left-[24px] top-[24px] h-6 w-6 blur-[25px]" style={{ backgroundImage: "linear-gradient(135deg, rgba(5, 223, 114, 0.6) 0%, rgba(0, 212, 146, 0.6) 100%)" }} />
                <div className="relative mb-2 flex items-center gap-2">
                  {!iconErrors["taskAuto"] ? (
                    <img 
                      src={imgMdiTaskAuto} 
                      alt="" 
                      className="h-6 w-6"
                      onError={() => setIconErrors((prev) => ({ ...prev, taskAuto: true }))}
                    />
                  ) : (
                    <div className="h-6 w-6 rounded bg-green-500/50" />
                  )}
                </div>
                <div className="h-[44px]">
                  <p className="text-[13px] leading-[23px] tracking-[0.3px] text-white whitespace-nowrap" style={{ fontFamily: "Arial, sans-serif" }}>
                    <span className="block">Real-Time</span>
                    <span className="block">Attendance</span>
                  </p>
          </div>
                </div>
              </AnimatedBorder>

              {/* Smart Integrations Card */}
              <AnimatedBorder borderRadius="24px" duration={6} lightColor="rgba(195, 196, 197, 0.8)">
                <div className="relative h-[119px] w-[201px] overflow-hidden rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[25px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
                <div className="absolute left-[24px] top-[24px] h-6 w-6 blur-[25px]" style={{ backgroundImage: "linear-gradient(135deg, rgba(255, 62, 122, 0.48) 0%, rgba(255, 123, 212, 0.6) 100%)" }} />
                <div className="relative mb-2 flex items-center gap-2">
                  {!iconErrors["fingerprint"] ? (
                    <img 
                      src={imgGravityUiFingerprint} 
                      alt="" 
                      className="h-6 w-6"
                      onError={() => setIconErrors((prev) => ({ ...prev, fingerprint: true }))}
                    />
                  ) : (
                    <div className="h-6 w-6 rounded bg-purple-500/50" />
                  )}
                  </div>
                <p className="text-[13px] leading-[19.5px] text-white" style={{ fontFamily: "Arial, sans-serif" }}>
                  Smart Integrations
                </p>
                <div className="absolute left-[94px] top-[calc(50%+15px)] h-[136px] w-[136px] -translate-y-1/2">
                  {!iconErrors["biFingerprint"] ? (
                    <img 
                      src={imgBiFingerprint} 
                      alt="" 
                      className="block h-full w-full"
                      onError={() => setIconErrors((prev) => ({ ...prev, biFingerprint: true }))}
                    />
                  ) : null}
                </div>
              </div>
              </AnimatedBorder>
            </div>

            {/* Search Bar */}
            <div className="flex h-[82px] w-[552px] items-center gap-4 self-end rounded-[20px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] px-[21px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
              <div className="relative h-5 w-5 shrink-0">
                {!iconErrors["search"] ? (
                  <img 
                    src={imgIcon4} 
                    alt="" 
                    className="block h-full w-full"
                    onError={() => setIconErrors((prev) => ({ ...prev, search: true }))}
                  />
                ) : (
                  <Search className="h-5 w-5 text-[#62748e]" />
                )}
              </div>
              <input
                type="text"
                placeholder="Search"
                className="flex-1 bg-transparent text-[15px] text-[#62748e] placeholder:text-[#62748e] focus:outline-none"
                style={{ fontFamily: "Arial, sans-serif" }}
              />
              <div className="relative h-10 w-10 shrink-0 rounded-[14px] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)]" style={{ backgroundImage: "linear-gradient(135deg, rgba(246, 51, 154, 0.2) 0%, rgba(152, 16, 250, 0.2) 100%)" }}>
                <div className="flex h-full w-full items-center justify-center">
                  {!iconErrors["searchBtn"] ? (
                    <img 
                      src={imgIcon5} 
                      alt="" 
                      className="block h-5 w-5"
                      onError={() => setIconErrors((prev) => ({ ...prev, searchBtn: true }))}
                    />
                  ) : (
                    <Search className="h-5 w-5 text-white" />
                  )}
                </div>
              </div>
            </div>
           
            {/* Middle Row - Total Active Employees and Real-Time Activity Feed Side by Side */}
            <div className="flex gap-4">
              {/* Total Active Employees Card with Graph - Hardcoded positions from Figma */}
              <AnimatedBorder borderRadius="24px" duration={5} lightColor="rgba(195, 196, 197, 0.8)">
                <div className="relative h-[372px] w-[546px] rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[25px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden">
                {/* Inner container matching Figma Group 1000004460 - width matches available space */}
                <div className="relative w-full h-[322px]">
                  {/* Number "1,069" - positioned at x=25, y=27.5 (relative to inner group) */}
                  <p className="absolute left-0 top-[2.5px] text-[56px] font-bold leading-[56px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    1,069
                  </p>
                  
                  {/* Title "Total Active Employees" - positioned at x=25, y=99.5 */}
                  
                  <p className="absolute left-0 top-[74.5px] text-[14px] font-medium tracking-[1px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Total Active Employees
                  </p>
                  
                  {/* Purple line graph - with equal spacing on left and right (matching left edge which is at 0) */}
                  <div className="absolute left-0 top-[2.36px] right-0 h-[320px] overflow-hidden flex items-center justify-center">
                    {!iconErrors["graph2"] ? (
                      <img 
                        src={imgGroup1000004464} 
                        alt="" 
                        className="block h-full w-full max-w-full"
                        style={{ objectFit: 'contain', objectPosition: 'center' }}
                        onError={() => setIconErrors((prev) => ({ ...prev, graph2: true }))}
                      />
                    ) : null}
                  </div>
                  
                  {/* Blue line graph - with equal spacing on left and right (matching left edge which is at 0) */}
                  <div className="absolute left-0 top-[70.27px] right-0 h-[252.088px] overflow-hidden flex items-center justify-center">
                    {!iconErrors["graph1"] ? (
                      <img 
                        src={imgGroup1000004461} 
                        alt="" 
                        className="block h-full w-full max-w-full"
                        style={{ objectFit: 'contain', objectPosition: 'center' }}
                        onError={() => setIconErrors((prev) => ({ ...prev, graph1: true }))}
                      />
                    ) : null}
                  </div>
                  
                  {/* Purple circle - positioned at x=269.42, y=162.23, size 13px x 13px */}
                  <div className="absolute left-[244.42px] top-[137.23px] h-[13px] w-[13px] z-10 flex items-center justify-center">
                    <div className="rotate-180 scale-y-[-1] h-[13px] w-[13px]">
                      {!iconErrors["ellipse804"] ? (
                        <img 
                          src={imgEllipse804} 
                          alt="" 
                          className="block h-[13px] w-[13px]"
                          onError={() => setIconErrors((prev) => ({ ...prev, ellipse804: true }))}
                        />
                      ) : null}
                    </div>
                  </div>
                  
                  {/* Blue dot - positioned at end of blue line (right edge of inner container) */}
                  <div className="absolute right-0 top-0 h-[5px] w-[5px] z-20">
                    {!iconErrors["ellipse801"] ? (
                      <img 
                        src={imgEllipse801} 
                        alt="" 
                        className="block h-full w-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, ellipse801: true }))}
                      />
                    ) : null}
                  </div>

                  {/* Purple dot - positioned at end of purple line (right edge of inner container) */}
                  <div className="absolute right-0 top-[165.5px] h-[5px] w-[5px] z-20">
                    {!iconErrors["ellipse805"] ? (
                      <img 
                        src={imgEllipse805} 
                        alt="" 
                        className="block h-full w-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, ellipse805: true }))}
                      />
                    ) : null}
                  </div>
                </div>
              </div>
              </AnimatedBorder>
         

              {/* Real-Time Activity Feed Card */}
              <AnimatedBorder borderRadius="24px" duration={7} lightColor="rgba(195, 196, 197, 0.8)">
                <div className="relative h-[372px] w-[201px] rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[25px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
                <p className="mb-4 text-[14px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Real-Time Activity Feed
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
                      tasks for three teams
                    </p>
                  </div>
                </div>
                <p className="mb-4 text-[12px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  10:00 AM - 07:00 PM
                </p>
                <div className="mb-4 flex items-center gap-2">
                  <p className="text-[16px] font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Tasks
                  </p>
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#fb2c36] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)]">
                    <span className="text-[13px] text-white" style={{ fontFamily: "Arial, sans-serif" }}>3</span>
                  </div>
                </div>
                <div className="flex flex-col gap-[5px] text-[12px] leading-[21px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  <p>UI Design Updates</p>
                  <p>Daily Scrum Meeting</p>
                  <p>DevOps Fixes</p>
                </div>
              </div>
              </AnimatedBorder>
            </div>

            {/* Employee Performance Heatmap */}
            <AnimatedBorder borderRadius="28px" duration={5} lightColor="rgba(195, 196, 197, 0.8)" className="self-end">
              <div className="relative h-[363px] w-[703px] rounded-[28px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[29px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
              <p className="mb-4 text-[13px] leading-[21px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Employee Performance Heatmap
              </p>
              <div className="grid grid-cols-13 gap-2" style={{ gridTemplateColumns: "repeat(13, minmax(0, 1fr))" }}>
                {heatmapColors.map((row, rowIndex) =>
                  row.map((color, colIndex) => (
                    <div
                      key={`${rowIndex}-${colIndex}`}
                      className="h-[46px] rounded-[8px]"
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
      <section className="relative z-10 px-[120px] py-20 overflow-hidden">
        {/* Decorative background elements */}
        {/* Center Sphere - Layer 1 */}
        <div className="absolute left-[1100px] top-1/2 -translate-x-1/2 -translate-y-1/2 opacity-20 w-[759.827px] h-[759.827px] pointer-events-none">
          {!iconErrors["centerSphereLayer1"] ? (
            <img 
              src={imgCenterSphereLayer1} 
              alt="" 
              className="block w-full h-full"
              onError={() => setIconErrors((prev) => ({ ...prev, centerSphereLayer1: true }))}
            />
          ) : null}
        </div>
        {/* Center Sphere - Layer 2 */}
        <div className="absolute left-[1100px] top-1/2 -translate-x-1/2 -translate-y-1/2 opacity-20 w-[759.827px] h-[759.827px] pointer-events-none">
          {!iconErrors["centerSphereLayer2"] ? (
            <img 
              src={imgCenterSphereLayer2} 
              alt="" 
              className="block w-full h-full"
              onError={() => setIconErrors((prev) => ({ ...prev, centerSphereLayer2: true }))}
            />
          ) : null}
        </div>
        {/* Liquid Glass */}
        <div className="absolute left-[1100px] top-1/2 -translate-x-1/2 -translate-y-1/2 opacity-20 overflow-hidden rounded-full w-[1000px] h-[1000px] pointer-events-none" style={{
          boxShadow: "inset 1px 1px 4px 1px rgba(255,63,191,0.9), inset 1px 1px 16px 3px rgba(178,76,255,0.5), inset 46px 68px 100px 62px rgba(142,49,217,0.25)"
        }} />
        {/* Blue Sphere */}
        <div className="absolute left-[150px] top-[750px] -translate-y-1/2 opacity-10 rounded-full w-[400px] h-[400px] pointer-events-none" style={{
          maskImage: `url('${imgBlueSphereMask}')`,
          maskSize: "400px 400px",
          WebkitMaskImage: `url('${imgBlueSphereMask}')`,
          WebkitMaskSize: "400px 400px",
          boxShadow: "inset 0px 0px 0px 300px rgba(47,140,255,0.2), inset 0px 0px 0px 300px #2f8cff, inset 0px 0px 4px 1px rgba(225,250,255,0.4), inset 0px 0px 24px 1px rgba(195,228,255,0.65), inset 0px 0px 77px 0px rgba(225,225,255,0.94), inset 0px 0px 57px 20px rgba(28,94,214,0.35), inset 0px 0px 100px 23px rgba(28,94,214,0.2)"
        }} />
        {/* Liquid Glass Small */}
        <div className="absolute left-[30px] top-[750px] -translate-y-1/2 opacity-20 overflow-hidden rounded-full w-[619.544px] h-[619.544px] pointer-events-none" style={{
          boxShadow: "inset 1px 1px 4px 1px rgba(63, 92, 255, 0.9), inset 1px 1px 16px 3px rgba(76, 79, 255, 0.5), inset 46px 68px 100px 62px rgba(49, 74, 217, 0.25)"
        }} />
        
        <h2 className="mb-6 text-[72px] font-normal leading-[79.2px] text-white relative z-10" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          <span className="block">How StaffSynth Helps You</span>
          <span className="block">Run Your Workforce Smoothly</span>
        </h2>
        <p className="mb-12 w-[961px] text-[20px] leading-[32.5px] text-[#90a1b9] whitespace-pre-wrap relative z-10" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          {`In a fast-moving business world, every minute counts, whether it's your employees or yours. StaffSynth handles the complexity of full-time attendance management so you can focus on what matters`}
        </p>

        {/* Feature Cards Row 1 */}
        <div className="mb-5 flex gap-5 relative z-10">
          {/* Employee Scheduling */}
          <AnimatedBorder borderRadius="28px" duration={3} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative h-[300px] w-[591px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-8 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="absolute left-8 top-8 h-20 w-20 rounded-full bg-[rgba(255,63,191,0.4)] blur-[25px]" />
            <div className="relative mb-6 ml-6 mt-4">
              {!iconErrors["icon6"] ? (
                <img 
                  src={imgIcon6} 
                  alt="" 
                  className="h-9 w-9"
                  onError={() => setIconErrors((prev) => ({ ...prev, icon6: true }))}
                />
              ) : (
                <div className="h-9 w-9 rounded bg-pink-500/50" />
              )}
            </div>
            <h3 className="mb-3 mt-12 text-[22px] leading-[33px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Employee Scheduling
            </h3>
            <p className="text-[14px] leading-[22px] text-[#c3c8d9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Create, adjust, and publish shift schedules instantly. Employees can view schedules and request changes with self-service features.
            </p>
            </div>
          </AnimatedBorder>

          {/* Real-Time Attendance */}
          <AnimatedBorder borderRadius="28px" duration={6} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative h-[300px] w-[333px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-8 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="absolute left-8 top-8 h-20 w-20 rounded-full blur-[25px]" style={{ backgroundImage: "linear-gradient(135deg, rgba(5, 223, 114, 0.3) 0%, rgba(0, 212, 146, 0.3) 100%)" }} />
            <div className="relative mb-6 ml-6 mt-4">
              {!iconErrors["icon7"] ? (
                <img 
                  src={imgIcon7} 
                  alt="" 
                  className="h-9 w-9"
                  onError={() => setIconErrors((prev) => ({ ...prev, icon7: true }))}
                />
              ) : (
                <div className="h-9 w-9 rounded bg-green-500/50" />
              )}
            </div>
            <h3 className="mb-3 mt-12 text-[22px] leading-[33px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Real-Time Attendance
            </h3>
            <p className="text-[14px] leading-[22px] text-[#c3c8d9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              With mobile and biometric syncing, track important stats like employee work hours, absences, late clock-ins, PTO, and all the important time sheet data in real-time.
            </p>
            </div>
          </AnimatedBorder>

          {/* Automated Payroll */}
          <AnimatedBorder borderRadius="28px" duration={4} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative h-[300px] w-[333px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-8 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="absolute left-8 top-8 h-20 w-20 rounded-full bg-[rgba(118,180,255,0.3)] blur-[25px]" />
            <div className="relative mb-6 ml-6 mt-4">
              {!iconErrors["icon8"] ? (
                <img 
                  src={imgIcon8} 
                  alt="" 
                  className="h-9 w-9"
                  onError={() => setIconErrors((prev) => ({ ...prev, icon8: true }))}
                />
              ) : (
                <div className="h-9 w-9 rounded bg-blue-500/50" />
              )}
            </div>
            <h3 className="mb-3 mt-12 text-[22px] leading-[33px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Automated Payroll
            </h3>
            <p className="text-[14px] leading-[22px] text-[#c3c8d9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Generate error-free payrolls based on actual hours worked and overtime. Our tax-ready reports help you finish payroll in minutes, not hours.
            </p>
                  </div>
          </AnimatedBorder>
                </div>

        {/* Feature Cards Row 2 */}
        <div className="flex gap-5 relative z-10">
          {/* Smart Integrations */}
          <AnimatedBorder borderRadius="28px" duration={7} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative h-[300px] w-[419px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-8 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="absolute left-8 top-8 h-20 w-20 rounded-full bg-[rgba(255,63,191,0.4)] blur-[25px]" />
            <div className="relative mb-6 ml-6 mt-4">
              {!iconErrors["fingerprint1"] ? (
                <img 
                  src={imgGravityUiFingerprint1} 
                  alt="" 
                  className="h-9 w-9"
                  onError={() => setIconErrors((prev) => ({ ...prev, fingerprint1: true }))}
                />
              ) : (
                <div className="h-9 w-9 rounded bg-purple-500/50" />
              )}
            </div>
            <h3 className="mb-3 mt-12 text-[22px] leading-[33px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Smart Integrations
            </h3>
            <p className="mt-4 text-[14px] leading-[22px] text-[#c3c8d9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Connect StaffSynth with your CRM and payroll data to access unified data and set up seamless workflows without on and off manual syncing.
            </p>
                  </div>
          </AnimatedBorder>

          {/* Secure & Reliable */}
          <AnimatedBorder borderRadius="28px" duration={5} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative h-[300px] w-[857px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-8 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="absolute left-8 top-8 h-20 w-20 rounded-full blur-[25px]" style={{ backgroundImage: "linear-gradient(135deg, rgba(5, 223, 114, 0.3) 0%, rgba(0, 212, 146, 0.3) 100%)" }} />
            <div className="relative mb-6 ml-6 mt-4">
              {!iconErrors["shield"] ? (
                <img 
                  src={imgMynauiShield} 
                  alt="" 
                  className="h-9 w-9"
                  onError={() => setIconErrors((prev) => ({ ...prev, shield: true }))}
                />
              ) : (
                <div className="h-9 w-9 rounded bg-green-500/50" />
              )}
            </div>
            <h3 className="mb-3 mt-12 text-[22px] leading-[33px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Secure & Reliable
            </h3>
            <p className="text-[14px] leading-[22px] text-[#c3c8d9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Our app is integrated with enterprise-grade security features like role-based access, encrypted records, detailed audit trails, and dependable cloud backups to protect your workforce data from breaches.
            </p>
            </div>
          </AnimatedBorder>
                  </div>
      </section>

      {/* Why Businesses Choose StaffSynth Section */}
      <section className="relative z-10 px-[120px] py-20">
        <h2 className="mb-6 text-[72px] font-normal leading-[79.2px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Why Businesses Choose StaffSynth?
        </h2>
        <p className="mb-14 mt-4 pb-12 w-[1000px] text-[20px] leading-[32.5px] text-[#90a1b9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        Perfect for IT firms, corporate offices, media companies, healthcare, retail, manufacturing, and growing SMEs.
        </p>

        <div className="grid grid-cols-2 gap-20">
          {/* Leave Management */}
          <div className="relative flex flex-col items-center gap-5">
            <p className="text-[30px] font-medium leading-[32.5px] text-[#ffc0d1] text-center" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Leave Management
            </p>
            <p className="text-[20px] leading-[32.5px] text-[#c3c8d9] text-center w-[555.398px] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Employees can easily request PTO, FMLA, holidays, and sick time, while managers can review and approve requests.
            </p>
            <div className="absolute left-[198px] top-[3px] h-[33px] w-[270px] rounded-full bg-[rgba(255,63,191,0.3)] blur-[25px]" />
                </div>

          {/* Instant setup */}
          <div className="relative flex flex-col items-center gap-5">
            <p className="text-[30px] font-medium leading-[32.5px] text-[#c4ffd0] text-center" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Instant setup
            </p>
            <p className="text-[20px] leading-[32.5px] text-[#c3c8d9] text-center w-[555.398px] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Get your company & staff registered with a click and start tracking immediately.
            </p>
            <div className="absolute left-[245px] top-[3px] h-[33px] w-[180px] rounded-full blur-[25px]" style={{ backgroundImage: "linear-gradient(169.61114218453037deg, rgba(5, 223, 114, 0.3) 0%, rgba(0, 212, 146, 0.3) 100%)" }} />
            </div>

          {/* Real-time employee insights */}
          <div className="relative flex flex-col items-center gap-5">
            <p className="text-[30px] font-medium leading-[32.5px] text-[#76b4ff] text-center" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Real-time employee insights
            </p>
            <p className="text-[20px] leading-[32.5px] text-[#c3c8d9] text-center w-[555.398px] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Leverage crucial data like number of hours worked, overtime, pay rates, leave requests, and accruals to optimize workforce management.
            </p>
            <div className="absolute left-[140px] top-[3px] h-[33px] w-[387px] rounded-full bg-[rgba(118,180,255,0.3)] blur-[25px]" />
            </div>

          {/* Scale easily: */}
          <div className="relative flex flex-col items-center gap-5">
            <p className="text-[30px] font-medium leading-[32.5px] text-[#ffe7ae] text-center" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Scale easily
            </p>
            <p className="text-[20px] leading-[32.5px] text-[#c3c8d9] text-center w-[555.398px] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
               Our software is designed to grow with you, so you can keep adding new employees without extra hassle. 
            </p>
            <div className="absolute left-[254px] top-[3px] h-[33px] w-[180px] rounded-full bg-[rgba(255,184,76,0.1)] blur-[25px]" />
                  </div>
                </div>
      </section>

      {/* Subscription/Pricing Section */}
      <section className="relative z-10 px-[120px] py-20">
        <h2 className="mb-6 text-[72px] font-normal leading-[79.2px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          <span className="block">Time Tracking System</span>
          <span className="block">That Scales With Your Business</span>
        </h2>
        <p className="mb-14 mt-4 w-[961px] text-[20px] leading-[32.5px] text-[#90a1b9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Choose a pricing plan to initiate Employee time tracking based on your budget and needs.
        </p>

        <div className="flex gap-[30px] justify-start">
          {/* Free Trial Card */}
          <AnimatedBorder borderRadius="16px" duration={4} lightColor="rgba(195, 196, 197, 0.8)">
            <div className="relative flex flex-col h-[510px] w-[302px] rounded-[16px] border border-[rgba(255,255,255,0.1)] bg-transparent p-6">
              <div className="relative flex items-center justify-center h-12 w-12 rounded-full mb-4">
                <div className="relative shrink-0 size-6 z-10">
                  {!iconErrors["pricingIcon1"] ? (
                    <img 
                      src={imgPricingIcon1} 
                      alt="" 
                      className="block max-w-none size-full"
                      onError={() => setIconErrors((prev) => ({ ...prev, pricingIcon1: true }))}
                    />
                  ) : (
                    <div className="h-6 w-6 rounded bg-blue-500/50" />
                  )}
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
                    {!iconErrors["checkIcon1"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon1: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Full access to all features
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon2"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon2: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Unlimited employees
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon3"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon3: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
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
            <div className="relative flex flex-col h-[510px] w-[302px] rounded-[16px] border border-[rgba(255,255,255,0.1)] bg-transparent p-6">
              <div className="relative flex items-center justify-center h-12 w-12 rounded-full mb-4">
                <div className="relative shrink-0 size-6 z-10">
                  {!iconErrors["pricingIcon2"] ? (
                    <img 
                      src={imgPricingIcon2} 
                      alt="" 
                      className="block max-w-none size-full"
                      onError={() => setIconErrors((prev) => ({ ...prev, pricingIcon2: true }))}
                    />
                  ) : (
                    <div className="h-6 w-6 rounded bg-purple-500/50" />
                  )}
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
                    {!iconErrors["checkIcon4"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon4: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Up to 10 employees
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon5"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon5: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    1 Admin
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon6"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon6: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Time & attendance tracking
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon7"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon7: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Shift scheduling
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon8"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon8: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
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
            <div className="relative flex flex-col h-[510px] w-[302px] rounded-[16px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,184,76,0.1)] p-6">
              <div className="absolute h-7 left-1/2 rounded-full top-[-13px] translate-x-[-50%] w-[104.266px] z-10" style={{ backgroundImage: "linear-gradient(90deg, rgba(208, 135, 0, 0.2) 0%, rgba(253, 199, 0, 0.2) 100%), linear-gradient(90deg, rgba(8, 13, 31, 0.3) 0%, rgba(8, 13, 31, 0.3) 100%)" }}>
                <p className="absolute font-medium leading-4 left-4 not-italic text-[12px] text-white top-[6px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Most Popular
                </p>
              </div>
              <div className="relative flex items-center justify-center h-12 w-12 rounded-full mb-4">
                <div className="relative shrink-0 size-6 z-10">
                  {!iconErrors["pricingIcon3"] ? (
                    <img 
                      src={imgPricingIcon3} 
                      alt="" 
                      className="block max-w-none size-full"
                      onError={() => setIconErrors((prev) => ({ ...prev, pricingIcon3: true }))}
                    />
                  ) : (
                    <div className="h-6 w-6 rounded bg-pink-500/50" />
                  )}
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
                    {!iconErrors["checkIcon9"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon9: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Up to 25 employees
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon10"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon10: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    1 Admin
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon11"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon11: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Automated payroll
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon12"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon12: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Advanced reports
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon13"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon13: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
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
            <div className="relative flex flex-col h-[510px] w-[302px] rounded-[16px] border border-[rgba(255,255,255,0.1)] bg-transparent p-6">
              <div className="relative flex items-center justify-center h-12 w-12 rounded-full mb-4">
                <div className="relative shrink-0 size-6 z-10">
                  {!iconErrors["pricingIcon4"] ? (
                    <img 
                      src={imgPricingIcon4} 
                      alt="" 
                      className="block max-w-none size-full"
                      onError={() => setIconErrors((prev) => ({ ...prev, pricingIcon4: true }))}
                    />
                  ) : (
                    <div className="h-6 w-6 rounded bg-yellow-500/50" />
                  )}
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
                    {!iconErrors["checkIcon14"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon14: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Up to 50 employees
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon15"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon15: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    1 Admin
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon16"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon16: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Priority support
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon17"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon17: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
                  </div>
                  <p className="font-normal leading-[22.75px] text-[#c3c8d9] text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Advanced integrations
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <div className="shrink-0 size-5 mt-0.5">
                    {!iconErrors["checkIcon18"] ? (
                      <img 
                        src={imgCheckIcon} 
                        alt="" 
                        className="block max-w-none size-full"
                        onError={() => setIconErrors((prev) => ({ ...prev, checkIcon18: true }))}
                      />
                    ) : (
                      <div className="h-5 w-5 rounded bg-green-500/50" />
                    )}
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
      <section className="relative z-10 px-[120px] py-20">
        <h2 className="mb-6 mt-60 text-[72px] font-normal leading-[79.2px] text-white" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Testimonials
        </h2>
        <p className="mb-12 w-[648px] text-[20px] leading-[32.5px] text-[#90a1b9] whitespace-pre-wrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        Loved by Modern Teams.
        </p>

        <div className="flex justify-end -mt-80">
          <div className="flex w-[727px] flex-col gap-6">
            {/* Ashley Parker Testimonial */}
            <div className="rounded-[28px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[33px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
              <div className="mb-6 flex items-start gap-4">
                <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-4 border-[rgba(0,211,242,0.4)] p-1" style={{ backgroundImage: "linear-gradient(135deg, rgba(0, 211, 242, 1) 0%, rgba(81, 162, 255, 1) 100%)" }}>
                  {!iconErrors["ashley"] ? (
                    <img 
                      src={imgImageEmmaRodriguez} 
                      alt="Ashley Parker" 
                      className="h-full w-full rounded-full object-cover"
                      onError={() => setIconErrors((prev) => ({ ...prev, ashley: true }))}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-blue-500 text-white text-xl font-semibold">
                      ER
                    </div>
                  )}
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
                  {!iconErrors["icon9"] ? (
                    <img 
                      src={imgIcon9} 
                      alt="" 
                      className="h-5 w-5"
                      onError={() => setIconErrors((prev) => ({ ...prev, icon9: true }))}
                    />
                  ) : (
                    <div className="h-5 w-5 rounded bg-white/20" />
                  )}
                </button>
                <button className="flex h-11 w-11 items-center justify-center rounded-[20px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                  {!iconErrors["icon10"] ? (
                    <img 
                      src={imgIcon10} 
                      alt="" 
                      className="h-5 w-5"
                      onError={() => setIconErrors((prev) => ({ ...prev, icon10: true }))}
                    />
                  ) : (
                    <div className="h-5 w-5 rounded bg-white/20" />
                  )}
                </button>
                  </div>
                </div>

            {/* Ethan Walker Testimonial */}
            <div className="rounded-[28px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-[33px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]">
              <div className="mb-6 flex items-start gap-4">
                <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-4 border-[rgba(253,199,0,0.4)] p-1" style={{ backgroundImage: "linear-gradient(135deg, rgba(253, 199, 0, 1) 0%, rgba(255, 137, 4, 1) 100%)" }}>
                  {!iconErrors["ethan"] ? (
                    <img 
                      src={imgImageMichaelChen} 
                      alt="Ethan Walker" 
                      className="h-full w-full rounded-full object-cover"
                      onError={() => setIconErrors((prev) => ({ ...prev, ethan: true }))}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-yellow-400 to-orange-500 text-white text-xl font-semibold">
                      MC
                    </div>
                  )}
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
                  {!iconErrors["icon9_2"] ? (
                    <img 
                      src={imgIcon9} 
                      alt="" 
                      className="h-5 w-5"
                      onError={() => setIconErrors((prev) => ({ ...prev, icon9_2: true }))}
                    />
                  ) : (
                    <div className="h-5 w-5 rounded bg-white/20" />
                  )}
                </button>
                <button className="flex h-11 w-11 items-center justify-center rounded-[34px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                  {!iconErrors["icon10_2"] ? (
                    <img 
                      src={imgIcon10} 
                      alt="" 
                      className="h-5 w-5"
                      onError={() => setIconErrors((prev) => ({ ...prev, icon10_2: true }))}
                    />
                  ) : (
                    <div className="h-5 w-5 rounded bg-white/20" />
                  )}
                </button>
                  </div>
                </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 border-t border-[rgba(255,255,255,0.1)] px-[24px] pb-[103.75px] pt-12">
        <div className="mb-5 flex items-center justify-center gap-4 px-[96px]">
          <button className="flex h-16 w-16 items-center justify-center rounded-full border border-[rgba(0,211,242,0.3)] bg-[rgba(0,184,219,0.1)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)]">
            {!iconErrors["social1"] ? (
              <img 
                src={imgIcon} 
                alt="Twitter" 
                className="h-6 w-6"
                onError={() => setIconErrors((prev) => ({ ...prev, social1: true }))}
              />
            ) : (
              <div className="h-6 w-6 rounded bg-white/20" />
            )}
          </button>
          <button className="flex h-16 w-16 items-center justify-center rounded-full border border-[rgba(251,100,182,0.3)] bg-[rgba(246,51,154,0.1)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)]">
            {!iconErrors["social2"] ? (
              <img 
                src={imgIcon1} 
                alt="Heart" 
                className="h-6 w-6"
                onError={() => setIconErrors((prev) => ({ ...prev, social2: true }))}
              />
            ) : (
              <div className="h-6 w-6 rounded bg-white/20" />
            )}
          </button>
          <button className="flex h-16 w-16 items-center justify-center rounded-full border border-[rgba(194,122,255,0.3)] bg-[rgba(173,70,255,0.1)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)]">
            {!iconErrors["social3"] ? (
              <img 
                src={imgIcon2} 
                alt="Instagram" 
                className="h-6 w-6"
                onError={() => setIconErrors((prev) => ({ ...prev, social3: true }))}
              />
            ) : (
              <div className="h-6 w-6 rounded bg-white/20" />
            )}
          </button>
          <button className="flex h-16 w-16 items-center justify-center rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(255,255,255,0.05)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)]">
            {!iconErrors["social4"] ? (
              <img 
                src={imgIcon3} 
                alt="Hashtag" 
                className="h-6 w-6"
                onError={() => setIconErrors((prev) => ({ ...prev, social4: true }))}
              />
            ) : (
              <div className="h-6 w-6 rounded bg-white/20" />
            )}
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
