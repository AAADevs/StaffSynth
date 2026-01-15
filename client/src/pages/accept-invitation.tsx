import { useState, useEffect } from "react";
import { useLocation, useRoute } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { CheckCircle, AlertCircle, Loader2 } from "lucide-react";
import { PasswordInput } from "@/components/ui/password-input";

export default function AcceptInvitation() {
  const [, setLocation] = useLocation();
  const [, params] = useRoute("/accept-invitation");
  const { toast } = useToast();
  
  const token = new URLSearchParams(window.location.search).get("token") || (params as any)?.token;
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirmPassword?: string }>({});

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
      const res = await apiRequest("POST", `/api/invitations/${token}/accept`, {
        password,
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
      if (!token) throw new Error("No invitation token provided");
      const res = await apiRequest("POST", `/api/invitations/${token}/decline`);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to decline invitation");
      }
      return await res.json();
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

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <header className="w-full py-6 px-6 border-b border-border">
          <div className="max-w-7xl mx-auto flex items-center justify-center">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary to-primary/80 flex items-center justify-center">
                <span className="text-white font-bold text-sm">SS</span>
              </div>
              <span className="text-xl font-semibold text-foreground">StaffSynth</span>
            </div>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center">
          <Card className="w-full max-w-md">
            <CardContent className="pt-6">
              <div className="flex items-center justify-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-primary" />
                <p className="text-sm text-muted-foreground">Loading invitation...</p>
              </div>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  if (error || !invitation) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <header className="w-full py-6 px-6 border-b border-border">
          <div className="max-w-7xl mx-auto flex items-center justify-center">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary to-primary/80 flex items-center justify-center">
                <span className="text-white font-bold text-sm">SS</span>
              </div>
              <span className="text-xl font-semibold text-foreground">StaffSynth</span>
            </div>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <Card className="w-full max-w-md">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-destructive">
                <AlertCircle className="w-5 h-5" />
                Invalid Invitation
              </CardTitle>
              <CardDescription>
                {error instanceof Error ? error.message : "This invitation link is invalid or has expired."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button onClick={() => setLocation("/")} className="w-full">
                Go to Home
              </Button>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header with logo */}
      <header className="w-full py-6 px-6 border-b border-border">
        <div className="max-w-7xl mx-auto flex items-center justify-center">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary to-primary/80 flex items-center justify-center">
              <span className="text-white font-bold text-sm">SS</span>
            </div>
            <span className="text-xl font-semibold text-foreground">StaffSynth</span>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-8">
          {/* Welcome message */}
          <div className="text-center space-y-2">
            <h1 className="text-3xl font-bold text-foreground">
              See what <span className="text-primary">StaffSynth</span> is up to
            </h1>
            <p className="text-muted-foreground">
              StaffSynth is where workforce management happens for companies of all sizes.
            </p>
          </div>

          {/* Join card */}
          <Card className="border-2">
            <CardHeader className="text-center pb-4">
              <CardTitle className="text-xl">You've been invited!</CardTitle>
              <CardDescription>
                Welcome, <strong>{invitation.firstName} {invitation.lastName}</strong>! 
                Set up your password to join your team.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={invitation.email}
                    disabled
                    className="bg-muted"
                  />
                  <p className="text-xs text-muted-foreground">
                    We suggest using the email account you use for work.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password">Password *</Label>
                  <PasswordInput
                    id="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className={errors.password ? "border-destructive" : ""}
                  />
                  {errors.password && (
                    <p className="text-sm text-destructive">{errors.password}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Must be at least 8 characters long
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="confirmPassword">Confirm Password *</Label>
                  <PasswordInput
                    id="confirmPassword"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm your password"
                    className={errors.confirmPassword ? "border-destructive" : ""}
                  />
                  {errors.confirmPassword && (
                    <p className="text-sm text-destructive">{errors.confirmPassword}</p>
                  )}
                </div>

                {invitation.expiresAt && (
                  <Alert>
                    <AlertDescription className="text-xs">
                      This invitation expires on {new Date(invitation.expiresAt).toLocaleDateString()}
                    </AlertDescription>
                  </Alert>
                )}

                <div className="space-y-3">
                  <Button
                    type="submit"
                    className="w-full"
                    size="lg"
                    disabled={acceptMutation.isPending || declineMutation.isPending}
                  >
                    {acceptMutation.isPending ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Creating your account...
                      </>
                    ) : (
                      "Create Account & Join"
                    )}
                  </Button>
                  
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    size="lg"
                    onClick={() => declineMutation.mutate()}
                    disabled={acceptMutation.isPending || declineMutation.isPending}
                  >
                    {declineMutation.isPending ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Declining...
                      </>
                    ) : (
                      "Decline Invitation"
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Footer info */}
          <div className="text-center text-sm text-muted-foreground">
            <p>By continuing, you're agreeing to StaffSynth's Terms of Service and Privacy Policy.</p>
          </div>
        </div>
      </main>
    </div>
  );
}

