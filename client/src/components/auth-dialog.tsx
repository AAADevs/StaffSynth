import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Mail, Lock, User, ArrowRight, Sparkles, Building2 } from "lucide-react";
import { SiGoogle } from "react-icons/si";
import { useToast } from "@/hooks/use-toast";
import { PasswordInput } from "@/components/ui/password-input";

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
      <DialogContent className="sm:max-w-md" data-testid="dialog-auth">
        <DialogHeader>
          <div className="flex items-center justify-center mb-2">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-primary to-primary/80 flex items-center justify-center">
              <Sparkles className="w-6 h-6 text-primary-foreground" />
            </div>
          </div>
          <DialogTitle className="text-center text-2xl" data-testid="text-dialog-title">
            {mode === "signin" && "Welcome Back"}
            {mode === "signup" && "Get Started"}
            {mode === "forgot" && "Reset Password"}
          </DialogTitle>
          <DialogDescription className="text-center" data-testid="text-dialog-description">
            {mode === "signin" && "Sign in to access your StaffSynth workspace"}
            {mode === "signup" && invitationToken 
              ? "You've been invited! Create your account to join the team."
              : "Create your company workspace and start your 3-day free trial. You'll be the admin."}
            {mode === "forgot" && "Enter your email to receive reset instructions"}
          </DialogDescription>
          {invitationToken && mode === "signup" && (
            <div className="bg-primary/10 border border-primary/20 rounded-md p-3 text-sm text-center">
              <p className="text-primary font-medium">You're joining via invitation</p>
              <p className="text-muted-foreground text-xs mt-1">Your account will be automatically linked to your employee profile</p>
            </div>
          )}
          {!invitationToken && mode === "signup" && (
            <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 rounded-md p-3 text-sm">
              <p className="text-blue-900 dark:text-blue-100 font-medium flex items-center gap-2">
                <Building2 className="w-4 h-4" />
                Creating Your Workspace
              </p>
              <p className="text-blue-700 dark:text-blue-300 text-xs mt-1">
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
                  <Label htmlFor="firstName" className="text-sm font-medium">
                    First Name
                  </Label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      id="firstName"
                      type="text"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="John"
                      className="pl-10"
                      disabled={!!invitationToken || isLoadingInvitation}
                      readOnly={!!invitationToken}
                      data-testid="input-firstname"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName" className="text-sm font-medium">
                    Last Name
                  </Label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      id="lastName"
                      type="text"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Doe"
                      className="pl-10"
                      disabled={!!invitationToken || isLoadingInvitation}
                      readOnly={!!invitationToken}
                      data-testid="input-lastname"
                    />
                  </div>
                </div>
              </div>
              {!invitationToken && (
                <div className="space-y-2">
                  <Label htmlFor="companyName" className="text-sm font-medium">
                    Company Name <span className="text-destructive">*</span>
                  </Label>
                  <div className="relative">
                    <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      id="companyName"
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Acme Corporation"
                      className="pl-10"
                      disabled={isLoading}
                      data-testid="input-company-name"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    This will be your workspace name. You'll be the admin.
                  </p>
                </div>
              )}
            </>
          )}

          <div className="space-y-2">
            <Label htmlFor="email" className="text-sm font-medium">
              Email
            </Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="pl-10"
                disabled={!!invitationToken || isLoadingInvitation}
                readOnly={!!invitationToken}
                data-testid="input-email"
              />
            </div>
          </div>

          {mode !== "forgot" && (
            <div className="space-y-2">
              <Label htmlFor="password" className="text-sm font-medium">
                Password
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground z-10 pointer-events-none" />
                <PasswordInput
                  id="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pl-10"
                  data-testid="input-password"
                />
              </div>
            </div>
          )}

          {mode === "signup" && (
            <div className="space-y-2">
              <Label htmlFor="confirmPassword" className="text-sm font-medium">
                Confirm Password
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground z-10 pointer-events-none" />
                <PasswordInput
                  id="confirmPassword"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pl-10"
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
                className="text-sm text-primary hover:underline"
                data-testid="link-forgot-password"
              >
                Forgot password?
              </button>
            </div>
          )}

          <Button
            type="submit"
            className="w-full"
            disabled={isLoading || isLoadingInvitation}
            data-testid="button-submit"
          >
            {isLoading || isLoadingInvitation ? (
              "Please wait..."
            ) : (
              <>
                {mode === "signin" && "Sign In"}
                {mode === "signup" && (invitationToken ? "Join Team" : "Create Account")}
                {mode === "forgot" && "Send Reset Link"}
                <ArrowRight className="w-4 h-4 ml-2" />
              </>
            )}
          </Button>

          {mode !== "forgot" && (
            <>
              <div className="relative">
                <Separator />
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="bg-background px-2 text-xs text-muted-foreground">
                    OR
                  </span>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full"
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
              <p className="text-muted-foreground">
                Don't have an account?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("signup")}
                  className="text-primary hover:underline font-medium"
                  data-testid="link-switch-signup"
                >
                  Sign up
                </button>
              </p>
            ) : mode === "signup" ? (
              <p className="text-muted-foreground">
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("signin")}
                  className="text-primary hover:underline font-medium"
                  data-testid="link-switch-signin"
                >
                  Sign in
                </button>
              </p>
            ) : (
              <p className="text-muted-foreground">
                Remember your password?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("signin")}
                  className="text-primary hover:underline font-medium"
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
