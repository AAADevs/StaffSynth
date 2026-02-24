import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Mail, Lock, User, ArrowRight, Building2 } from "lucide-react";
import { SiGoogle } from "react-icons/si";
import { useToast } from "@/hooks/use-toast";
import { PasswordInput } from "@/components/ui/password-input";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { APP_LOGO } from "@/lib/constants";

interface AuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultMode?: "signin" | "signup";
  invitationToken?: string | null;
}

export function AuthDialog({ open, onOpenChange, defaultMode = "signin", invitationToken }: AuthDialogProps) {
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(defaultMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingInvitation, setIsLoadingInvitation] = useState(false);
  const { toast } = useToast();

  // Fetch invitation details when token is provided
  useEffect(() => {
    if (invitationToken && open && mode === "signup") {
      setIsLoadingInvitation(true);
      fetch(`/api/invitations/${invitationToken}`)
        .then(async (res) => {
          if (res.ok) {
            const data = await res.json();
            setEmail(data.email || "");
            setFirstName(data.firstName || "");
            setLastName(data.lastName || "");
          } else {
            const error = await res.json();
            toast({
              title: "Invalid Invitation",
              description: error.error || "This invitation link is invalid or has expired.",
              variant: "destructive",
            });
            onOpenChange(false);
          }
        })
        .catch((error) => {
          console.error("Error fetching invitation:", error);
          toast({
            title: "Error",
            description: "Failed to load invitation details.",
            variant: "destructive",
          });
        })
        .finally(() => {
          setIsLoadingInvitation(false);
        });
    }
  }, [invitationToken, open, mode, toast, onOpenChange]);

  // Sync mode with defaultMode prop when dialog opens
  useEffect(() => {
    if (open) {
      setMode(defaultMode);
      // Reset form when dialog opens (unless we have an invitation token)
      if (!invitationToken) {
      resetForm();
      }
    }
  }, [open, defaultMode, invitationToken]);

  const handleGoogleSignIn = () => {
    // Redirect to Google OAuth with mode parameter
    const modeParam = mode === "signup" ? "signup" : "signin";
    window.location.href = `/api/auth/google?mode=${modeParam}`;
  };

  const handleEmailPasswordAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      if (mode === "signup") {
        // Validation for signup
        if (!firstName || !lastName || !email || !password || !confirmPassword) {
          toast({
            title: "Missing fields",
            description: "Please fill in all required fields",
            variant: "destructive",
          });
          setIsLoading(false);
          return;
        }

        // Company name is required for new signups (not invitations)
        if (!invitationToken && !companyName) {
          toast({
            title: "Company name required",
            description: "Please enter your company name to create your workspace",
            variant: "destructive",
          });
          setIsLoading(false);
          return;
        }

        if (password !== confirmPassword) {
          toast({
            title: "Passwords don't match",
            description: "Please make sure both passwords are identical",
            variant: "destructive",
          });
          setIsLoading(false);
          return;
        }

        if (password.length < 8) {
          toast({
            title: "Password too short",
            description: "Password must be at least 8 characters long",
            variant: "destructive",
          });
          setIsLoading(false);
          return;
        }

        // Call signup API (include companyName for new signups, invitationToken for invitations)
        const response = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ 
            email, 
            password, 
            firstName, 
            lastName,
            companyName: invitationToken ? undefined : companyName, // Only include companyName for new signups
            invitationToken: invitationToken || undefined,
          }),
        });

        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.message || "Failed to create account");
        }

        const responseData = await response.json();
        toast({
          title: invitationToken ? "Welcome to the team!" : "Company created!",
          description: invitationToken 
            ? "Your account has been created and linked to your employee profile. Signing you in..."
            : responseData.company 
              ? `Welcome! Your company "${responseData.company.name}" has been created. You're the admin. Signing you in...`
              : "Your account and company workspace have been created. Signing you in...",
        });

        // Auto sign-in after signup
        setTimeout(() => {
          window.location.href = "/";
        }, 1000);

      } else if (mode === "signin") {
        // Sign in
        if (!email || !password) {
          toast({
            title: "Missing credentials",
            description: "Please enter your email and password",
            variant: "destructive",
          });
          setIsLoading(false);
          return;
        }

        const response = await fetch("/api/auth/signin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });

        if (!response.ok) {
          let errorMessage = "Invalid email or password";
          let subscriptionExpired = false;
          
          try {
            const contentType = response.headers.get("content-type");
            if (contentType && contentType.includes("application/json")) {
              const error = await response.json();
              errorMessage = error.message || error.error || errorMessage;
              subscriptionExpired = error.subscriptionExpired || false;
            } else {
              const text = await response.text();
              // Try to extract meaningful error from HTML or plain text
              if (text.includes("<!DOCTYPE") || text.includes("<html")) {
                errorMessage = "Server error occurred. Please try again later.";
              } else if (text) {
                errorMessage = text.length > 100 ? text.substring(0, 100) + "..." : text;
              } else {
                errorMessage = `${response.status} ${response.statusText}`;
              }
            }
          } catch (parseError) {
            console.error("Error parsing response:", parseError);
            errorMessage = `Server error (${response.status}). Please try again.`;
          }
          
          // Check if subscription has expired
          if (subscriptionExpired) {
            toast({
              title: "Trial Expired",
              description: errorMessage || "Your trial has expired. Please subscribe to continue.",
              variant: "destructive",
              duration: 8000,
            });
            setIsLoading(false);
            return;
          }
          
          throw new Error(errorMessage);
        }

        toast({
          title: "Welcome back!",
          description: "Signing you in...",
        });

        setTimeout(() => {
          window.location.href = "/";
        }, 1000);

      } else if (mode === "forgot") {
        // Password reset request
        if (!email) {
          toast({
            title: "Email required",
            description: "Please enter your email address",
            variant: "destructive",
          });
          setIsLoading(false);
          return;
        }

        const response = await fetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });

        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.message || "Failed to send reset email");
        }

        toast({
          title: "Reset email sent!",
          description: "Check your inbox for password reset instructions",
        });

        // Return to signin after 2 seconds
        setTimeout(() => {
          setMode("signin");
          setEmail("");
        }, 2000);
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const resetForm = () => {
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setFirstName("");
    setLastName("");
    setCompanyName("");
  };

  const switchMode = (newMode: "signin" | "signup" | "forgot") => {
    setMode(newMode);
    resetForm();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]" data-testid="dialog-auth">
        <DialogHeader>
          <div className="flex items-center justify-center mb-2">
            <div className="w-16 h-16 flex items-center justify-center">
              <img 
                src={APP_LOGO}
                alt="StaffSynth Logo" 
                className="w-full h-full object-contain drop-shadow-[0px_0px_16px_rgba(47,140,255,0.3)]" 
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = "none";
                }}
              />
            </div>
          </div>
          <DialogTitle className="text-center text-2xl text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }} data-testid="text-dialog-title">
            {mode === "signin" && "Welcome Back"}
            {mode === "signup" && "Get Started"}
            {mode === "forgot" && "Reset Password"}
          </DialogTitle>
          <DialogDescription className="text-center text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }} data-testid="text-dialog-description">
            {mode === "signin" && "Sign in to access your StaffSynth workspace"}
            {mode === "signup" && invitationToken 
              ? "You've been invited! Create your account to join the team."
              : "Create your company workspace and start your 3-day free trial. You'll be the admin."}
            {mode === "forgot" && "Enter your email to receive reset instructions"}
          </DialogDescription>
          {invitationToken && mode === "signup" && (
            <div className="bg-[rgba(178,76,255,0.1)] border border-[rgba(178,76,255,0.2)] rounded-md p-3 text-sm text-center">
              <p className="text-[#b24cff] font-medium" style={{ fontFamily: "'Aeonik', sans-serif" }}>You're joining via invitation</p>
              <p className="text-[#c3c8d9] text-xs mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>Your account will be automatically linked to your employee profile</p>
            </div>
          )}
          {!invitationToken && mode === "signup" && (
            <div className="bg-[rgba(14,22,42,0.6)] border border-[rgba(38,52,83,0.5)] rounded-md p-3 text-sm">
              <p className="text-[#76b4ff] font-medium flex items-center gap-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                <Building2 className="w-4 h-4" />
                Creating Your Workspace
              </p>
              <p className="text-[#c3c8d9] text-xs mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                You'll become the admin of your company workspace with full access to all features.
              </p>
            </div>
          )}
        </DialogHeader>

        <form onSubmit={handleEmailPasswordAuth} className="space-y-4 mt-4">
          {mode === "signup" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="firstName" className="text-sm font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    First Name <span className="text-[#ff3e7a]">*</span>
                  </Label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#c3c8d9]" />
                    <Input
                      id="firstName"
                      type="text"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="John"
                      className="pl-10 bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      disabled={!!invitationToken || isLoadingInvitation}
                      readOnly={!!invitationToken}
                      data-testid="input-firstname"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName" className="text-sm font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Last Name <span className="text-[#ff3e7a]">*</span>
                  </Label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#c3c8d9]" />
                    <Input
                      id="lastName"
                      type="text"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Doe"
                      className="pl-10 bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      disabled={!!invitationToken || isLoadingInvitation}
                      readOnly={!!invitationToken}
                      data-testid="input-lastname"
                    />
                  </div>
                </div>
              </div>
              {!invitationToken && (
                <div className="space-y-2">
                  <Label htmlFor="companyName" className="text-sm font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Company Name <span className="text-[#ff3e7a]">*</span>
                  </Label>
                  <div className="relative">
                    <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#c3c8d9]" />
                    <Input
                      id="companyName"
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Acme Corporation"
                      className="pl-10 bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      disabled={isLoading}
                      data-testid="input-company-name"
                    />
                  </div>
                  <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    This will be your workspace name. You'll be the admin.
                  </p>
                </div>
              )}
            </>
          )}

          <div className="space-y-2">
            <Label htmlFor="email" className="text-sm font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Email <span className="text-[#ff3e7a]">*</span>
            </Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#c3c8d9]" />
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="pl-10 bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
                disabled={!!invitationToken || isLoadingInvitation}
                readOnly={!!invitationToken}
                data-testid="input-email"
              />
            </div>
          </div>

          {mode !== "forgot" && (
            <div className="space-y-2">
              <Label htmlFor="password" className="text-sm font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Password <span className="text-[#ff3e7a]">*</span>
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#c3c8d9] z-10 pointer-events-none" />
                <PasswordInput
                  id="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pl-10 bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="input-password"
                />
              </div>
            </div>
          )}

          {mode === "signup" && (
            <div className="space-y-2">
              <Label htmlFor="confirmPassword" className="text-sm font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Confirm Password <span className="text-[#ff3e7a]">*</span>
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#c3c8d9] z-10 pointer-events-none" />
                <PasswordInput
                  id="confirmPassword"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pl-10 bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="input-confirm-password"
                />
              </div>
            </div>
          )}

          {mode === "signin" && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => switchMode("forgot")}
                className="text-sm text-[#b24cff] hover:text-[#d08cff] hover:underline"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
                data-testid="link-forgot-password"
              >
                Forgot password?
              </button>
            </div>
          )}

          <PurpleLiquidButton
            type="submit"
            className="w-full"
            disabled={isLoading || isLoadingInvitation}
            data-testid="button-submit"
          >
            <span className="flex items-center justify-center gap-2 whitespace-nowrap">
              {isLoading || isLoadingInvitation ? (
                "Please wait..."
              ) : (
                <>
                  {mode === "signin" && "Sign In"}
                  {mode === "signup" && (invitationToken ? "Join Team" : "Create Account")}
                  {mode === "forgot" && "Send Reset Link"}
                  <ArrowRight className="w-4 h-4 flex-shrink-0" />
                </>
              )}
            </span>
          </PurpleLiquidButton>

          {mode !== "forgot" && (
            <>
              <div className="relative">
                <Separator className="bg-[rgba(38,52,83,0.5)]" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="bg-[rgba(8,13,31,0.95)] px-2 text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    OR
                  </span>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
                onClick={handleGoogleSignIn}
                data-testid="button-google-signin"
              >
                <SiGoogle className="w-4 h-4 mr-2" />
                Continue with Google
              </Button>
            </>
          )}

          <div className="text-center text-sm">
            {mode === "signin" ? (
              <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Don't have an account?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("signup")}
                  className="text-[#b24cff] hover:text-[#d08cff] hover:underline font-medium"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="link-switch-signup"
                >
                  Sign up
                </button>
              </p>
            ) : mode === "signup" ? (
              <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("signin")}
                  className="text-[#b24cff] hover:text-[#d08cff] hover:underline font-medium"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="link-switch-signin"
                >
                  Sign in
                </button>
              </p>
            ) : (
              <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Remember your password?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("signin")}
                  className="text-[#b24cff] hover:text-[#d08cff] hover:underline font-medium"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="link-back-signin"
                >
                  Sign in
                </button>
              </p>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
