import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { AuthDialog } from "@/components/auth-dialog";
import { Search } from "lucide-react";
import { APP_LOGO } from "@/lib/constants";
const imgEmmaRodriguez = "https://www.figma.com/api/mcp/asset/822c7c2d-f41b-4613-83de-c194fefc0a86";
const imgMichaelChen = "https://www.figma.com/api/mcp/asset/59ccb360-b266-4833-b0c2-c326c10da7da";
const imgIconTwitter = "https://www.figma.com/api/mcp/asset/d1eb2137-9456-4527-a8db-49583f78d29a";
const imgIconHeart = "https://www.figma.com/api/mcp/asset/958aae83-c6bc-497a-8266-98446ba2e008";
const imgIconInstagram = "https://www.figma.com/api/mcp/asset/73911ff3-a47d-4113-b7e3-a42cef758215";
const imgIconHashtag = "https://www.figma.com/api/mcp/asset/1c9b796a-a29f-4dc4-a715-51248152aca2";
const imgIconSearch = "https://www.figma.com/api/mcp/asset/3a6f6b30-1401-43eb-ad14-5439f36d83c7";
const imgIconBell = "https://www.figma.com/api/mcp/asset/0c916342-1c88-4e5b-ba32-43ebedcd79bf";
const imgGraphLine1 = "https://www.figma.com/api/mcp/asset/86da55cf-6845-46d6-a748-95c0e64fea59";
const imgGraphLine2 = "https://www.figma.com/api/mcp/asset/e195912c-f141-4b3b-b4a6-80f83b8666e1";
const imgIconDoc = "https://www.figma.com/api/mcp/asset/733341e9-8a5d-4978-8307-dde238f37b08";
const imgIconFolder = "https://www.figma.com/api/mcp/asset/9af3c895-8918-463b-a495-6b786572b2ff";
const imgIconHR = "https://www.figma.com/api/mcp/asset/80650d4a-b2f9-4f3f-8580-d0cdd08f38a9";
const imgIconPlatform = "https://www.figma.com/api/mcp/asset/5fcf78df-7700-4181-a49a-531a0288110e";
const imgIconPayroll = "https://www.figma.com/api/mcp/asset/38204b1d-763e-4cfb-8c31-8d3fad7c3ad9";

export default function Landing() {
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [invitationToken, setInvitationToken] = useState<string | null>(null);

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

  const handleTrial = () => {
    setAuthMode("signup");
    setAuthDialogOpen(true);
  };

  // Hardcoded heatmap data (5 rows x 13 columns)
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
      <header className="relative z-10 flex flex-col items-center justify-between gap-4 px-4 pt-6 sm:flex-row sm:px-8 md:px-[107px] md:pt-10">
        <div className="h-16 w-16 sm:h-20 sm:w-20 md:h-[100px] md:w-[100px]">
          <img 
            src={APP_LOGO} 
            alt="StaffSynth Logo" 
            className="h-full w-full object-contain drop-shadow-[0px_0px_16px_rgba(47,140,255,0.3)]"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = "none";
            }}
          />
        </div>
        <nav className="hidden gap-6 sm:flex md:absolute md:left-1/2 md:top-[78.75px] md:-translate-x-1/2 md:gap-10" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          <a href="#features" className="text-sm md:text-[15px] leading-[22.5px] text-[#cad5e2] hover:text-white transition-colors">Features</a>
          <a href="#solutions" className="text-sm md:text-[15px] leading-[22.5px] text-[#cad5e2] hover:text-white transition-colors">Solutions</a>
          <a href="#pricing" className="text-sm md:text-[15px] leading-[22.5px] text-[#cad5e2] hover:text-white transition-colors">Pricing</a>
          <a href="#about" className="text-sm md:text-[15px] leading-[22.5px] text-[#cad5e2] hover:text-white transition-colors">About Us</a>
        </nav>
        <div className="relative">
          {/* Blur background layer */}
          <div className="absolute h-12 w-28 rounded-full bg-[rgba(28,94,214,0.4)] opacity-[0.857] blur-lg sm:h-[54px] sm:w-[137px]" />
          {/* Button */}
          <button
            onClick={handleGetStarted}
            className="border-sweep relative flex h-12 w-28 items-center justify-center rounded-[10px] bg-[rgba(8,13,31,0.6)] px-3 py-2 text-sm font-medium leading-5 text-[#c3c8d9] transition-opacity hover:opacity-90 sm:h-[54px] sm:w-[137px] sm:px-[15px] sm:py-[10px] sm:text-[18px] sm:leading-[20px]"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            Get Started
          </button>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative z-10 px-4 pt-12 pb-12 sm:px-8 sm:pt-20 md:px-[120px] md:pt-[140px] md:pb-20">
        <div className="flex flex-col items-start justify-between gap-8 lg:flex-row">
          {/* Left Content */}
          <div className="flex-1 space-y-4 sm:space-y-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            <h1 className="text-4xl font-normal leading-tight text-white sm:text-5xl md:text-6xl lg:text-[72px] lg:leading-[79.2px]">
              <span className="block">Unify Your Workforce.</span>
              <span className="block">Elevate Business.</span>
            </h1>
            <p className="w-full text-base leading-relaxed text-[#90a1b9] whitespace-pre-wrap sm:text-lg md:w-[479px] md:text-[20px] md:leading-[32.5px]">
              Intelligent CRM for the Modern Workforce. Seamlessly manage Staff & Office Operations.
            </p>
          </div>

          {/* Right Dashboard Cards */}
          <div className="flex w-full flex-col gap-4 lg:w-auto">
            {/* Top Row - Two Small Cards */}
            <div className="flex flex-col gap-4 sm:flex-row">
              {/* Auto-comment Card */}
              <div className="border-sweep flex h-[119px] w-full flex-col items-center justify-center rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-4 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:w-[154px] sm:p-[25px]">
                <p className="mb-2 whitespace-nowrap text-[12px] uppercase tracking-[0.3px] text-[#90a1b9]" style={{ fontFamily: "Arial, sans-serif" }}>Auto-comment</p>
                <p className="mb-2 text-[13px] text-white" style={{ fontFamily: "Arial, sans-serif" }}>AI-triggered tasks</p>
                <p className="text-[13px] text-[#90a1b9]" style={{ fontFamily: "Arial, sans-serif" }}>Q1 enterprise</p>
          </div>

              {/* Notification Center Card */}
              <div className="border-sweep h-[119px] w-full rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-4 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:w-[201px] sm:p-[25px]">
                <div className="mb-4 flex items-center gap-2">
                  <img src={imgIconBell} alt="" className="h-5 w-5" />
                  <p className="text-[13px] text-white" style={{ fontFamily: "Arial, sans-serif" }}>Notification Center</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#fb2c36] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)]">
                    <span className="text-[13px] text-white" style={{ fontFamily: "Arial, sans-serif" }}>3</span>
                  </div>
                  <p className="text-[13px] text-[#90a1b9]" style={{ fontFamily: "Arial, sans-serif" }}>Pending Requests</p>
                </div>
              </div>
            </div>

            {/* Search Bar */}
            <div className="border-sweep flex h-16 w-full items-center gap-3 rounded-[20px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] px-4 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[82px] sm:w-[552px] sm:gap-4 sm:px-[21px]">
              <img src={imgIconSearch} alt="" className="h-4 w-4 sm:h-5 sm:w-5" />
              <input
                type="text"
                placeholder="Search"
                className="flex-1 bg-transparent text-sm text-[#62748e] placeholder:text-[#62748e] focus:outline-none sm:text-[15px]"
              />
              <button className="h-8 w-8 rounded-[14px] bg-[rgba(255,255,255,0.1)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)] sm:h-10 sm:w-10">
                <Search className="mx-auto h-4 w-4 text-white sm:h-5 sm:w-5" />
              </button>
                  </div>

            {/* Total Active Employees Card with Graph and Real-Time Activity Feed - Side by Side */}
            <div className="flex flex-col gap-4 lg:flex-row">
              {/* Total Active Employees Card with Graph */}
              <div className="border-sweep flex h-auto w-full flex-col rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-4 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[372px] sm:p-[25px] lg:w-[546px]">
                <p className="mb-2 text-xs font-medium tracking-[1px] text-[#c3c8d9] sm:text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Total Active Employees</p>
                <p className="mb-4 text-4xl font-bold leading-tight text-white sm:mb-6 sm:text-5xl lg:text-[56px] lg:leading-[56px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>12,450</p>
                {/* Hardcoded Graph */}
                <div className="relative h-48 flex-1 w-full sm:h-64 lg:h-auto">
                  <img src={imgGraphLine2} alt="" className="absolute inset-0 h-full w-full object-contain" />
                  <img src={imgGraphLine1} alt="" className="absolute inset-0 h-full w-full object-contain" />
                </div>
              </div>

              {/* Real-Time Activity Feed Card */}
              <div className="border-sweep h-auto w-full rounded-[24px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-4 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[372px] sm:w-[201px] sm:p-[25px]">
                <p className="mb-4 text-xs text-white sm:text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Real-Time Activity Feed</p>
                <div className="mb-4 flex flex-col gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-500 sm:h-14 sm:w-14">
                    <span className="text-lg font-medium text-[#f9faff] sm:text-[24px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>SD</span>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#f9faff] sm:text-[15px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Sarah Daniels</p>
                    <p className="text-xs text-[#c3c8d9] sm:text-[13px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>tasks for three teams</p>
                  </div>
                </div>
                <p className="mb-4 text-xs text-[#8a90a3] sm:text-[12px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>10:00 AM - 07:00 PM</p>
                <div className="mb-4 flex items-center gap-2">
                  <p className="text-sm font-medium text-[#f9faff] sm:text-[16px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Tasks</p>
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#fb2c36]">
                    <span className="text-xs text-white sm:text-[13px]" style={{ fontFamily: "Arial, sans-serif" }}>3</span>
                  </div>
                </div>
                <div className="flex flex-col gap-1 text-xs text-[#8a90a3] sm:text-[12px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  <p>Task 1</p>
                  <p>Task 2</p>
                  <p>Task 3</p>
                </div>
              </div>
            </div>

            {/* Calendar-style Attendance Heatmap */}
            <div className="border-sweep h-auto w-full rounded-[28px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-4 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:h-[363px] sm:w-[703px] sm:p-[29px]">
              <p className="mb-4 text-xs font-medium tracking-[1px] text-[#c3c8d9] sm:mb-5 sm:text-[14px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Calendar-style Attendance Heatmap</p>
              <div className="grid grid-cols-13 gap-1 sm:gap-2" style={{ gridTemplateColumns: "repeat(13, minmax(0, 1fr))" }}>
                {heatmapColors.map((row, rowIndex) =>
                  row.map((color, colIndex) => (
                    <div
                      key={`${rowIndex}-${colIndex}`}
                      className="h-8 rounded-[8px] sm:h-[46px]"
                      style={{
                        backgroundColor: color,
                        boxShadow: color === "#2b7fff" 
                          ? "0px_4px_6px_-1px_rgba(43,127,255,0.5),0px_2px_4px_-2px_rgba(43,127,255,0.5)"
                          : color === "#51a2ff"
                          ? "0px_1px_3px_0px_rgba(81,162,255,0.5),0px_1px_2px_-1px_rgba(81,162,255,0.5)"
                          : "none"
                      }}
                    />
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section className="relative z-10 px-4 py-12 sm:px-8 sm:py-16 md:px-[120px] md:py-20" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        <h2 className="mb-4 text-3xl font-normal leading-tight text-white sm:mb-6 sm:text-4xl md:text-5xl lg:text-[72px] lg:leading-[79.2px]">
          <span className="block">Built to Do More,</span>
          <span className="block">So You Can Do Less</span>
        </h2>
        <p className="mb-8 w-full text-base leading-relaxed text-[#90a1b9] whitespace-pre-wrap sm:mb-12 sm:text-lg md:w-[648px] md:text-[20px] md:leading-[32.5px]">
          Our features automate the busywork and streamline your daily tasks. Focus on what matters most while the product quietly handles the rest.
        </p>

        {/* Feature Cards Grid */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {/* Seamless HR */}
          <div className="border-sweep h-auto min-h-[344px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="relative mb-6 sm:mb-8">
              <div className="absolute left-0 top-0 h-16 w-16 rounded-full bg-[rgba(255,63,191,0.4)] blur-[25px] sm:h-20 sm:w-20" />
              <img src={imgIconHR} alt="" className="relative left-4 top-4 h-7 w-7 sm:left-[22px] sm:top-[22px] sm:h-9 sm:w-9" />
            </div>
            <h3 className="mb-3 text-lg leading-tight text-white sm:text-xl lg:text-[22px] lg:leading-[33px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Seamless HR</h3>
            <p className="mb-6 text-sm leading-relaxed tracking-[1px] text-[#c3c8d9] sm:text-[15px] sm:leading-[24.375px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Adaptive workstyle functions and streamlined employee lifecycles
            </p>
            <div className="flex gap-3">
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconDoc} alt="" className="h-5 w-5" />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconFolder} alt="" className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Unified Platform */}
          <div className="border-sweep h-auto min-h-[344px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="relative mb-6 sm:mb-8">
              <div className="absolute left-0 top-0 h-16 w-16 rounded-full bg-green-500/30 blur-[25px] sm:h-20 sm:w-20" />
              <img src={imgIconPlatform} alt="" className="relative left-4 top-4 h-7 w-7 sm:left-[22px] sm:top-[22px] sm:h-9 sm:w-9" />
            </div>
            <h3 className="mb-3 text-lg leading-tight text-white sm:text-xl lg:text-[22px] lg:leading-[33px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Unified Platform</h3>
            <p className="mb-6 text-sm leading-relaxed tracking-[1px] text-[#c3c8d9] sm:text-[15px] sm:leading-[24.375px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Omniscient flow and management agility across structure
            </p>
            <div className="flex gap-3">
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconDoc} alt="" className="h-5 w-5" />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconFolder} alt="" className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Express Payroll */}
          <div className="border-sweep h-auto min-h-[344px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="relative mb-6 sm:mb-8">
              <div className="absolute left-0 top-0 h-16 w-16 rounded-full bg-[rgba(118,180,255,0.3)] blur-[25px] sm:h-20 sm:w-20" />
              <img src={imgIconPayroll} alt="" className="relative left-4 top-4 h-7 w-7 sm:left-[22px] sm:top-[22px] sm:h-9 sm:w-9" />
            </div>
            <h3 className="mb-3 text-lg leading-tight text-white sm:text-xl lg:text-[22px] lg:leading-[33px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Express Payroll</h3>
            <p className="mb-6 text-sm leading-relaxed tracking-[1px] text-[#c3c8d9] sm:text-[15px] sm:leading-[24.375px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Transparent hierarchy streamlined and minimal flowchart
            </p>
            <div className="flex gap-3">
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconDoc} alt="" className="h-5 w-5" />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconFolder} alt="" className="h-5 w-5" />
              </button>
                  </div>
                </div>

          {/* Feature Card 4 */}
          <div className="border-sweep h-auto min-h-[344px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="relative mb-6 sm:mb-8">
              <div className="absolute left-0 top-0 h-16 w-16 rounded-full bg-[rgba(255,165,0,0.4)] blur-[25px] sm:h-20 sm:w-20" />
              <img src={imgIconHR} alt="" className="relative left-4 top-4 h-7 w-7 sm:left-[22px] sm:top-[22px] sm:h-9 sm:w-9" />
            </div>
            <h3 className="mb-3 text-lg leading-tight text-white sm:text-xl lg:text-[22px] lg:leading-[33px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Smart Analytics</h3>
            <p className="mb-6 text-sm leading-relaxed tracking-[1px] text-[#c3c8d9] sm:text-[15px] sm:leading-[24.375px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Data-driven insights and comprehensive reporting tools
            </p>
            <div className="flex gap-3">
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconDoc} alt="" className="h-5 w-5" />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconFolder} alt="" className="h-5 w-5" />
              </button>
                  </div>
                </div>

          {/* Feature Card 5 */}
          <div className="border-sweep h-auto min-h-[344px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="relative mb-6 sm:mb-8">
              <div className="absolute left-0 top-0 h-16 w-16 rounded-full bg-[rgba(138,43,226,0.4)] blur-[25px] sm:h-20 sm:w-20" />
              <img src={imgIconPlatform} alt="" className="relative left-4 top-4 h-7 w-7 sm:left-[22px] sm:top-[22px] sm:h-9 sm:w-9" />
            </div>
            <h3 className="mb-3 text-lg leading-tight text-white sm:text-xl lg:text-[22px] lg:leading-[33px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Time Tracking</h3>
            <p className="mb-6 text-sm leading-relaxed tracking-[1px] text-[#c3c8d9] sm:text-[15px] sm:leading-[24.375px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Automated attendance and precise time management
            </p>
            <div className="flex gap-3">
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconDoc} alt="" className="h-5 w-5" />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconFolder} alt="" className="h-5 w-5" />
              </button>
                  </div>
                </div>

          {/* Feature Card 6 */}
          <div className="border-sweep h-auto min-h-[344px] rounded-[28px] border border-[rgba(255,255,255,0.05)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:p-8" style={{ backgroundImage: "linear-gradient(90deg, rgba(38, 52, 83, 0.3) 0%, rgba(38, 52, 83, 0.3) 100%), linear-gradient(90deg, rgba(14, 22, 42, 0.6) 0%, rgba(14, 22, 42, 0.6) 100%)" }}>
            <div className="relative mb-6 sm:mb-8">
              <div className="absolute left-0 top-0 h-16 w-16 rounded-full bg-[rgba(0,191,255,0.4)] blur-[25px] sm:h-20 sm:w-20" />
              <img src={imgIconPayroll} alt="" className="relative left-4 top-4 h-7 w-7 sm:left-[22px] sm:top-[22px] sm:h-9 sm:w-9" />
            </div>
            <h3 className="mb-3 text-lg leading-tight text-white sm:text-xl lg:text-[22px] lg:leading-[33px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee Portal</h3>
            <p className="mb-6 text-sm leading-relaxed tracking-[1px] text-[#c3c8d9] sm:text-[15px] sm:leading-[24.375px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Self-service portal for seamless employee experience
            </p>
            <div className="flex gap-3">
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconDoc} alt="" className="h-5 w-5" />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                <img src={imgIconFolder} alt="" className="h-5 w-5" />
              </button>
            </div>
                  </div>
                </div>
      </section>

      {/* Testimonials Section */}
      <section className="relative z-10 px-4 py-12 sm:px-8 sm:py-16 md:px-[120px] md:py-20" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        <h2 className="mb-4 text-3xl font-normal leading-tight text-white sm:mb-6 sm:text-4xl md:text-5xl lg:text-[72px] lg:leading-[79.2px]">Testimonials</h2>
        <p className="mb-8 w-full text-base leading-relaxed text-[#90a1b9] whitespace-pre-wrap sm:mb-12 sm:text-lg md:w-[648px] md:text-[20px] md:leading-[32.5px]">
          See what others has to say about us.
        </p>

        <div className="flex justify-center lg:justify-end">
          <div className="flex w-full flex-col gap-6 sm:w-auto lg:w-[727px]">
            {/* Emma Rodriguez Testimonial */}
            <div className="border-sweep rounded-[28px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:p-[33px]">
              <div className="mb-4 flex items-start gap-4 sm:mb-6">
                <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border-4 border-[rgba(0,211,242,0.4)] p-1 sm:h-20 sm:w-20">
                  <img src={imgEmmaRodriguez} alt="Emma Rodriguez" className="h-full w-full rounded-full object-cover" />
                </div>
              <div>
                  <h3 className="text-lg leading-tight text-white sm:text-[20px] sm:leading-[30px]" style={{ fontFamily: "Arial, sans-serif" }}>Emma Rodriguez</h3>
                  <p className="text-xs text-[#90a1b9] sm:text-[14px]" style={{ fontFamily: "Arial, sans-serif" }}>Employee Snapstats</p>
                </div>
              </div>
              <p className="mb-6 text-sm leading-relaxed text-[#cad5e2] sm:text-[15px] sm:leading-[24.375px]" style={{ fontFamily: "Arial, sans-serif" }}>
                Add entrepreneurial framework and executive time merits.
              </p>
              <div className="flex gap-3">
                <button className="flex h-11 w-11 items-center justify-center rounded-[20px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                  <img src={imgIconDoc} alt="" className="h-5 w-5" />
                </button>
                <button className="flex h-11 w-11 items-center justify-center rounded-[20px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                  <img src={imgIconFolder} alt="" className="h-5 w-5" />
                </button>
                  </div>
                </div>

            {/* Michael Chen Testimonial */}
            <div className="border-sweep rounded-[28px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] p-6 shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] sm:p-[33px]">
              <div className="mb-4 flex items-start gap-4 sm:mb-6">
                <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border-4 border-[rgba(253,199,0,0.4)] p-1 sm:h-20 sm:w-20">
                  <img src={imgMichaelChen} alt="Michael Chen" className="h-full w-full rounded-full object-cover" />
                </div>
                <div>
                  <h3 className="text-lg leading-tight text-white sm:text-[20px] sm:leading-[30px]" style={{ fontFamily: "Arial, sans-serif" }}>Michael Chen</h3>
                  <p className="text-xs text-[#90a1b9] sm:text-[14px]" style={{ fontFamily: "Arial, sans-serif" }}>Unified Platform</p>
                </div>
              </div>
              <p className="mb-6 text-sm leading-relaxed text-[#cad5e2] sm:text-[15px] sm:leading-[24.375px]" style={{ fontFamily: "Arial, sans-serif" }}>
                Streamlined responses and theme plans all there.
              </p>
              <div className="flex gap-3">
                <button className="flex h-11 w-11 items-center justify-center rounded-[34px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                  <img src={imgIconDoc} alt="" className="h-5 w-5" />
                </button>
                <button className="flex h-11 w-11 items-center justify-center rounded-[34px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)]">
                  <img src={imgIconFolder} alt="" className="h-5 w-5" />
                </button>
                  </div>
                </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 border-t border-[rgba(255,255,255,0.1)] px-4 pt-6 pb-4 sm:px-8 sm:pt-8 sm:pb-6 md:px-24 md:pt-12 md:pb-8">
        <div className="mb-5 flex items-center justify-center gap-3 sm:gap-4">
          <button className="flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(0,211,242,0.3)] bg-[rgba(0,184,219,0.1)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)] sm:h-16 sm:w-16">
            <img src={imgIconTwitter} alt="Twitter" className="h-5 w-5 sm:h-6 sm:w-6" />
          </button>
          <button className="flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(251,100,182,0.3)] bg-[rgba(246,51,154,0.1)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)] sm:h-16 sm:w-16">
            <img src={imgIconHeart} alt="Heart" className="h-5 w-5 sm:h-6 sm:w-6" />
          </button>
          <button className="flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(194,122,255,0.3)] bg-[rgba(173,70,255,0.1)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)] sm:h-16 sm:w-16">
            <img src={imgIconInstagram} alt="Instagram" className="h-5 w-5 sm:h-6 sm:w-6" />
          </button>
          <button className="flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(255,255,255,0.15)] bg-[rgba(255,255,255,0.05)] shadow-[0px_10px_15px_-3px_rgba(0,0,0,0.1),0px_4px_6px_-4px_rgba(0,0,0,0.1)] sm:h-16 sm:w-16">
            <img src={imgIconHashtag} alt="Hashtag" className="h-5 w-5 sm:h-6 sm:w-6" />
          </button>
        </div>
        <div className="relative flex flex-col items-center">
          <div className="absolute -top-4 left-1/2 h-16 w-16 -translate-x-1/2 sm:-top-5 sm:h-20 sm:w-20 md:h-[100px] md:w-[100px]">
            <img 
              src={APP_LOGO} 
              alt="StaffSynth Logo" 
              className="h-full w-full object-contain drop-shadow-[0px_0px_16px_rgba(47,140,255,0.3)]"
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = "none";
              }}
            />
          </div>
          <div className="mt-16 flex flex-wrap items-center justify-center gap-4 sm:mt-20 sm:gap-8">
            <a href="#privacy" className="text-xs leading-[21px] text-[#90a1b9] hover:text-white transition-colors sm:text-[14px]" style={{ fontFamily: "Arial, sans-serif" }}>Privacy Policy</a>
            <a href="#terms" className="text-xs leading-[21px] text-[#90a1b9] hover:text-white transition-colors sm:text-[14px]" style={{ fontFamily: "Arial, sans-serif" }}>Terms of Service</a>
            <a href="#contact" className="text-xs leading-[21px] text-[#90a1b9] hover:text-white transition-colors sm:text-[14px]" style={{ fontFamily: "Arial, sans-serif" }}>Contact</a>
            <a href="#support" className="text-xs leading-[21px] text-[#90a1b9] hover:text-white transition-colors sm:text-[14px]" style={{ fontFamily: "Arial, sans-serif" }}>Support</a>
            </div>
          <p className="mt-4 text-xs leading-[19.5px] text-[#62748e] sm:text-[13px]" style={{ fontFamily: "Arial, sans-serif" }}>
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
