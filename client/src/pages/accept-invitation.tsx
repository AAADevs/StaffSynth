import { useMemo, useState } from "react";
import { useLocation, useRoute } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
  AlertCircle,
  CheckCircle,
  Clock,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { PasswordInput } from "@/components/ui/password-input";

export default function AcceptInvitation() {
  const [, setLocation] = useLocation();
  const [, params] = useRoute("/accept-invitation");
  const { toast } = useToast();
  
  const token = new URLSearchParams(window.location.search).get("token") || (params as any)?.token;
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirmPassword?: string }>({});
  const passwordChecks = useMemo(
    () => [
      { label: "At least 8 characters", met: password.length >= 8 },
      { label: "One uppercase letter", met: /[A-Z]/.test(password) },
      { label: "One lowercase letter", met: /[a-z]/.test(password) },
      { label: "One number", met: /[0-9]/.test(password) },
      { label: "One special character", met: /[^A-Za-z0-9]/.test(password) },
      { label: "Passwords match", met: !!confirmPassword && password === confirmPassword },
    ],
    [confirmPassword, password],
  );

  // Fetch invitation details
  const { data: invitation, isLoading, error } = useQuery({
    queryKey: ["/api/invitations", token],
    queryFn: async () => {
      if (!token) throw new Error("No invitation token provided");
      const res = await apiRequest("GET", `/api/invitations/${token}`);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to fetch invitation");
      }
      return await res.json();
    },
    enabled: !!token,
    retry: false,
  });

  // Accept invitation mutation
  const acceptMutation = useMutation({
    mutationFn: async (password: string) => {
      if (!token) throw new Error("No invitation token provided");
      if (!invitation) throw new Error("Invitation details are not loaded");

      const res = await apiRequest("POST", "/api/auth/register", {
        email: invitation.email,
        firstName: invitation.firstName,
        lastName: invitation.lastName,
        password,
        invitationToken: token,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to accept invitation");
      }
      return await res.json();
    },
    onSuccess: () => {
      toast({
        title: "Welcome to StaffSynth!",
        description: "Your account has been created. Redirecting to your dashboard...",
      });
      // Redirect to dashboard after successful account creation
      setTimeout(() => {
        window.location.href = "/";
      }, 1500);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to accept invitation",
        variant: "destructive",
      });
    },
  });

  // Decline invitation mutation
  const declineMutation = useMutation({
    mutationFn: async () => {
      return { success: true };
    },
    onSuccess: () => {
      toast({
        title: "Invitation Declined",
        description: "You have declined this invitation. Redirecting...",
      });
      // Redirect to home page after declining
      setTimeout(() => {
        window.location.href = "/";
      }, 1500);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to decline invitation",
        variant: "destructive",
      });
    },
  });

  const validateForm = (): boolean => {
    const newErrors: { password?: string; confirmPassword?: string } = {};
    
    if (!password) {
      newErrors.password = "Password is required";
    } else if (password.length < 8) {
      newErrors.password = "Password must be at least 8 characters";
    } else if (!/[A-Z]/.test(password)) {
      newErrors.password = "Password must include at least one uppercase letter";
    } else if (!/[a-z]/.test(password)) {
      newErrors.password = "Password must include at least one lowercase letter";
    } else if (!/[0-9]/.test(password)) {
      newErrors.password = "Password must include at least one number";
    } else if (!/[^A-Za-z0-9]/.test(password)) {
      newErrors.password = "Password must include at least one special character";
    }
    
    if (!confirmPassword) {
      newErrors.confirmPassword = "Please confirm your password";
    } else if (password !== confirmPassword) {
      newErrors.confirmPassword = "Passwords do not match";
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (validateForm()) {
      acceptMutation.mutate(password);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#080d1f] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(178,76,255,0.22),transparent_34%),radial-gradient(circle_at_bottom_right,rgba(47,140,255,0.18),transparent_32%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.035)_1px,transparent_1px)] bg-[size:48px_48px] opacity-20" />
      <div className="absolute left-[-120px] top-24 h-72 w-72 rounded-full bg-[#b24cff]/20 blur-[90px]" />
      <div className="absolute right-[-120px] bottom-10 h-80 w-80 rounded-full bg-[#2f8cff]/20 blur-[100px]" />

      <div className="relative z-10 flex min-h-screen flex-col">
        <header className="px-6 py-6">
          <div className="mx-auto flex max-w-6xl items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#b24cff] to-[#2f8cff] shadow-[0_0_30px_rgba(178,76,255,0.25)]">
                <span className="text-sm font-bold text-white">SS</span>
              </div>
              <div>
                <div className="text-sm font-semibold text-white">StaffSynth</div>
                <div className="text-xs text-[#8f98b3]">Workspace invitation</div>
              </div>
            </div>
            <div className="hidden items-center gap-2 rounded-full border border-[rgba(38,52,83,0.65)] bg-[rgba(14,22,42,0.55)] px-3 py-1.5 text-xs text-[#c3c8d9] sm:flex">
              <ShieldCheck className="h-3.5 w-3.5 text-[#22c55e]" />
              Secure setup
            </div>
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center px-6 py-10">
          <div className="grid w-full max-w-6xl items-center gap-8 lg:grid-cols-[1fr_460px]">
            <section className="hidden lg:block">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[rgba(178,76,255,0.28)] bg-[rgba(178,76,255,0.08)] px-3 py-1.5 text-xs font-medium text-[#d8b4fe]">
                <Sparkles className="h-3.5 w-3.5" />
                Your workspace is ready
              </div>
              <h1 className="max-w-2xl text-5xl font-semibold tracking-[-0.04em] text-white">
                Join your team on a smarter workforce platform.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-[#c3c8d9]">
                Set your password once, then access attendance, approvals, payroll, reports, and employee tools based on your assigned role.
              </p>
              <div className="mt-8 grid max-w-xl grid-cols-2 gap-3">
                {["Role-based access", "Secure invite link", "Employee profile sync", "Modern dashboard"].map((item) => (
                  <div key={item} className="rounded-2xl border border-[rgba(38,52,83,0.55)] bg-[rgba(14,22,42,0.45)] p-4 text-sm text-[#f9faff]">
                    <CheckCircle className="mb-3 h-4 w-4 text-[#22c55e]" />
                    {item}
                  </div>
                ))}
              </div>
            </section>

            <section className="mx-auto w-full max-w-[460px]">
              <div className="rounded-[28px] border border-[rgba(38,52,83,0.75)] bg-[rgba(14,22,42,0.78)] p-1 shadow-[0_30px_100px_rgba(0,0,0,0.38)] backdrop-blur-2xl">
                <div className="rounded-[24px] border border-[rgba(255,255,255,0.05)] bg-[linear-gradient(180deg,rgba(255,255,255,0.045),rgba(255,255,255,0.015))] p-6 sm:p-7">
                  {isLoading ? (
                    <div className="flex min-h-[360px] flex-col items-center justify-center text-center">
                      <Loader2 className="mb-4 h-7 w-7 animate-spin text-[#b24cff]" />
                      <h2 className="text-lg font-semibold text-white">Loading invitation</h2>
                      <p className="mt-2 text-sm text-[#8f98b3]">Checking your secure invite link...</p>
                    </div>
                  ) : error || !invitation ? (
                    <div className="flex min-h-[360px] flex-col items-center justify-center text-center">
                      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[rgba(255,62,122,0.14)] text-[#ff3e7a]">
                        <AlertCircle className="h-6 w-6" />
                      </div>
                      <h2 className="text-xl font-semibold text-white">Invalid invitation</h2>
                      <p className="mt-2 text-sm leading-6 text-[#c3c8d9]">
                        {error instanceof Error ? error.message : "This invitation link is invalid or has expired."}
                      </p>
                      <Button
                        onClick={() => setLocation("/")}
                        className="mt-6 w-full rounded-xl bg-[#7c3aed] text-white hover:bg-[#6d28d9]"
                      >
                        Go to Home
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="mb-6">
                        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[rgba(178,76,255,0.14)] text-[#d8b4fe]">
                          <UserRound className="h-6 w-6" />
                        </div>
                        <h2 className="text-2xl font-semibold tracking-[-0.02em] text-white">Accept your invite</h2>
                        <p className="mt-2 text-sm leading-6 text-[#c3c8d9]">
                          Welcome, <span className="font-semibold text-white">{invitation.firstName} {invitation.lastName}</span>. Create your password to join your StaffSynth workspace.
                        </p>
                      </div>

                      <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="email" className="text-sm text-[#c3c8d9]">Work email</Label>
                          <div className="relative">
                            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8f98b3]" />
                            <Input
                              id="email"
                              type="email"
                              value={invitation.email}
                              disabled
                              className="h-12 rounded-xl border-[rgba(38,52,83,0.65)] bg-[rgba(8,13,31,0.65)] pl-10 text-[#f9faff] disabled:cursor-default disabled:opacity-100"
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="password" className="text-sm text-[#c3c8d9]">Password</Label>
                          <PasswordInput
                            id="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Create a secure password"
                            className={`h-12 rounded-xl bg-[rgba(8,13,31,0.65)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.45)] ${errors.password ? "border-[#ff3e7a]" : "border-[rgba(38,52,83,0.65)]"}`}
                          />
                          {errors.password && <p className="text-xs text-[#ff3e7a]">{errors.password}</p>}
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="confirmPassword" className="text-sm text-[#c3c8d9]">Confirm password</Label>
                          <PasswordInput
                            id="confirmPassword"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Repeat your password"
                            className={`h-12 rounded-xl bg-[rgba(8,13,31,0.65)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.45)] ${errors.confirmPassword ? "border-[#ff3e7a]" : "border-[rgba(38,52,83,0.65)]"}`}
                          />
                          {errors.confirmPassword && <p className="text-xs text-[#ff3e7a]">{errors.confirmPassword}</p>}
                        </div>

                        <div className="grid gap-2 rounded-2xl border border-[rgba(38,52,83,0.55)] bg-[rgba(8,13,31,0.45)] p-3">
                          {passwordChecks.map((check) => (
                            <div key={check.label} className="flex items-center gap-2 text-xs text-[#c3c8d9]">
                              <CheckCircle className={`h-3.5 w-3.5 ${check.met ? "text-[#22c55e]" : "text-[#4b5563]"}`} />
                              {check.label}
                            </div>
                          ))}
                        </div>

                        {invitation.expiresAt && (
                          <div className="flex items-start gap-2 rounded-2xl border border-[rgba(178,76,255,0.22)] bg-[rgba(178,76,255,0.08)] p-3 text-xs leading-5 text-[#d8b4fe]">
                            <Clock className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                            This invitation expires on {new Date(invitation.expiresAt).toLocaleDateString()}.
                          </div>
                        )}

                        <Button
                          type="submit"
                          className="h-12 w-full rounded-xl bg-gradient-to-r from-[#b24cff] to-[#7c3aed] font-semibold text-white shadow-[0_16px_40px_rgba(124,58,237,0.28)] hover:from-[#a855f7] hover:to-[#6d28d9]"
                          disabled={acceptMutation.isPending || declineMutation.isPending}
                        >
                          {acceptMutation.isPending ? (
                            <>
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                              Setting up account...
                            </>
                          ) : (
                            <>
                              <Lock className="mr-2 h-4 w-4" />
                              Accept & Continue
                            </>
                          )}
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 w-full rounded-xl border-[rgba(38,52,83,0.75)] bg-transparent text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.9)] hover:text-white"
                          onClick={() => declineMutation.mutate()}
                          disabled={acceptMutation.isPending || declineMutation.isPending}
                        >
                          {declineMutation.isPending ? (
                            <>
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                              Declining...
                            </>
                          ) : (
                            "Decline invitation"
                          )}
                        </Button>
                      </form>
                    </>
                  )}
                </div>
              </div>

              <p className="mt-5 text-center text-xs leading-5 text-[#8f98b3]">
                By continuing, you agree to StaffSynth workspace access policies.
              </p>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
