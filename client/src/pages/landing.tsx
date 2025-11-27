import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Clock, Users, Calendar, TrendingUp, Shield, Zap, ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { AuthDialog } from "@/components/auth-dialog";
import logoImage from "@assets/Staffsynth logo_1761938842076.png";

// Staffsynth logo - used throughout the application

export default function Landing() {
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [invitationToken, setInvitationToken] = useState<string | null>(null);

  // Check for invitation token in URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get("invite");
    if (inviteToken) {
      setInvitationToken(inviteToken);
      setAuthMode("signup");
      setAuthDialogOpen(true);
      // Clean up URL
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

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-background to-secondary/20">
      {/* Hero Section */}
      <section className="relative flex-1 flex items-center justify-center px-6 py-24">
        <div className="absolute inset-0 bg-grid-slate-100 [mask-image:linear-gradient(0deg,white,rgba(255,255,255,0.6))] -z-10" />
        <div className="max-w-5xl mx-auto text-center space-y-10">
          <div className="flex justify-center">
            <img 
              src={`${logoImage}?v=3`} 
              alt="StaffSynth Logo" 
              className="w-64 h-64"
              style={{ imageRendering: 'crisp-edges' } as any}
              data-testid="img-logo"
            />
          </div>
          
          <div className="space-y-6">
            <p className="text-lg text-muted-foreground max-w-3xl mx-auto leading-relaxed" data-testid="text-hero-description">
              Modern time and attendance management with biometric integration, shift scheduling, and automated payroll calculation. Built for organizations that value efficiency and accuracy.
            </p>
            <p className="text-sm text-muted-foreground max-w-2xl mx-auto">
              Create your company workspace in seconds. Start with a 3-day free trial - no credit card required.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-4 justify-center items-center pt-4">
            <Button
              size="lg"
              onClick={handleGetStarted}
              className="shadow-lg hover:shadow-xl transition-shadow"
              data-testid="button-get-started"
            >
              Sign In
              <ArrowRight className="w-5 h-5 ml-2" />
            </Button>
            <Button
              size="lg"
              variant="outline"
              onClick={handleTrial}
              className="shadow-md hover:shadow-lg transition-shadow"
              data-testid="button-trial"
            >
              Sign Up
            </Button>
          </div>

          {/* Feature Cards */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 mt-20 max-w-6xl mx-auto">
            <Card data-testid="card-feature-attendance" className="hover-elevate border-2 shadow-lg relative overflow-hidden group">
              <div className="absolute inset-0 bg-gradient-to-br from-blue-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 shadow-lg">
                    <Clock className="w-6 h-6 text-white" />
                  </div>
                  <CardTitle className="text-lg font-bold">Real-Time Attendance</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription className="text-base leading-relaxed">
                  Track employee clock-ins and clock-outs with biometric device integration and live monitoring
                </CardDescription>
              </CardContent>
            </Card>

            <Card data-testid="card-feature-employees" className="hover-elevate border-2 shadow-lg relative overflow-hidden group">
              <div className="absolute inset-0 bg-gradient-to-br from-green-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-xl bg-gradient-to-br from-green-500 to-green-600 shadow-lg">
                    <Users className="w-6 h-6 text-white" />
                  </div>
                  <CardTitle className="text-lg font-bold">Employee Management</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription className="text-base leading-relaxed">
                  Manage employee records with department assignments and automatic Bitrix24 CRM synchronization
                </CardDescription>
              </CardContent>
            </Card>

            <Card data-testid="card-feature-shifts" className="hover-elevate border-2 shadow-lg relative overflow-hidden group">
              <div className="absolute inset-0 bg-gradient-to-br from-purple-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-xl bg-gradient-to-br from-purple-500 to-purple-600 shadow-lg">
                    <Calendar className="w-6 h-6 text-white" />
                  </div>
                  <CardTitle className="text-lg font-bold">Shift Scheduling</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription className="text-base leading-relaxed">
                  Create and manage work shifts with flexible schedules and intelligent employee assignments
                </CardDescription>
              </CardContent>
            </Card>

            <Card data-testid="card-feature-payroll" className="hover-elevate border-2 shadow-lg relative overflow-hidden group">
              <div className="absolute inset-0 bg-gradient-to-br from-amber-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-xl bg-gradient-to-br from-amber-500 to-amber-600 shadow-lg">
                    <TrendingUp className="w-6 h-6 text-white" />
                  </div>
                  <CardTitle className="text-lg font-bold">Automated Payroll</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription className="text-base leading-relaxed">
                  Calculate salaries based on hours worked with automatic overtime tracking and tax calculations
                </CardDescription>
              </CardContent>
            </Card>

            <Card data-testid="card-feature-integrations" className="hover-elevate border-2 shadow-lg relative overflow-hidden group">
              <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-xl bg-gradient-to-br from-primary to-primary/80 shadow-lg">
                    <Zap className="w-6 h-6 text-white" />
                  </div>
                  <CardTitle className="text-lg font-bold">Smart Integrations</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription className="text-base leading-relaxed">
                  Seamlessly integrate with Bitrix24 CRM and biometric devices for unified data
                </CardDescription>
              </CardContent>
            </Card>

            <Card data-testid="card-feature-security" className="hover-elevate border-2 shadow-lg relative overflow-hidden group">
              <div className="absolute inset-0 bg-gradient-to-br from-red-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-xl bg-gradient-to-br from-red-500 to-red-600 shadow-lg">
                    <Shield className="w-6 h-6 text-white" />
                  </div>
                  <CardTitle className="text-lg font-bold">Secure & Reliable</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription className="text-base leading-relaxed">
                  Enterprise-grade security with role-based access control, audit trails, and data encryption
                </CardDescription>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t bg-card/50 backdrop-blur-sm py-12 px-6">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-3">
              <img 
                src={`${logoImage}?v=3`} 
                alt="StaffSynth Logo" 
                className="w-12 h-12"
                style={{ imageRendering: 'crisp-edges' } as any}
              />
              <div>
                <p className="text-sm text-muted-foreground">Professional HR Solutions</p>
              </div>
            </div>
            <div className="text-center md:text-right">
              <p className="text-sm text-muted-foreground" data-testid="text-footer">
                © 2025 StaffSynth - Professional time and attendance tracking
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Built for modern organizations
              </p>
            </div>
          </div>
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
