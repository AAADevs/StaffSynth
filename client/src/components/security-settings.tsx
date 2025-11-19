import { useQuery, useMutation } from "@tanstack/react-query";
import { Shield, Monitor, Trash2, AlertCircle, Lock, Key, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { ConfirmDialog } from "./confirm-dialog";
import { useState } from "react";
import { formatDistanceToNow } from "date-fns";

interface SessionData {
  sid: string;
  expire: Date;
  lastActive: Date;
}

export function SecuritySettings() {
  const { toast } = useToast();
  const [sessionToDelete, setSessionToDelete] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordStrength, setPasswordStrength] = useState(0);

  const { data: sessions = [], isLoading } = useQuery<SessionData[]>({
    queryKey: ["/api/sessions"],
  });

  const deleteMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const response = await fetch(`/api/sessions/${sessionId}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Failed to terminate session");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
      toast({
        title: "Success",
        description: "Session terminated successfully",
      });
      setSessionToDelete(null);
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleDeleteSession = (sessionId: string) => {
    setSessionToDelete(sessionId);
  };

  const handleConfirmDelete = () => {
    if (sessionToDelete) {
      deleteMutation.mutate(sessionToDelete);
    }
  };

  const passwordResetMutation = useMutation({
    mutationFn: async (data: { currentPassword: string; newPassword: string }) => {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to change password");
      }
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Success",
        description: "Your password has been changed successfully",
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordStrength(0);
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const calculatePasswordStrength = (password: string): number => {
    let strength = 0;
    if (password.length >= 8) strength += 25;
    if (password.length >= 12) strength += 25;
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) strength += 25;
    if (/[0-9]/.test(password)) strength += 12.5;
    if (/[^A-Za-z0-9]/.test(password)) strength += 12.5;
    return Math.min(strength, 100);
  };

  const handleNewPasswordChange = (value: string) => {
    setNewPassword(value);
    setPasswordStrength(calculatePasswordStrength(value));
  };

  const handlePasswordReset = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast({
        title: "Error",
        description: "Please fill in all password fields",
        variant: "destructive",
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      toast({
        title: "Error",
        description: "New passwords do not match",
        variant: "destructive",
      });
      return;
    }

    if (newPassword.length < 8) {
      toast({
        title: "Error",
        description: "Password must be at least 8 characters long",
        variant: "destructive",
      });
      return;
    }

    passwordResetMutation.mutate({
      currentPassword,
      newPassword,
    });
  };

  const getStrengthColor = (strength: number) => {
    if (strength < 40) return "bg-red-500";
    if (strength < 70) return "bg-amber-500";
    return "bg-green-500";
  };

  const getStrengthText = (strength: number) => {
    if (strength < 40) return "Weak";
    if (strength < 70) return "Medium";
    return "Strong";
  };

  return (
    <>
      <Card className="shadow-md">
        <CardHeader className="border-b p-4 sm:p-6">
          <CardTitle className="flex items-center gap-2 text-lg sm:text-xl font-bold">
            <Lock className="w-4 h-4 sm:w-5 sm:h-5 text-primary flex-shrink-0" />
            Change Password
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Update your password to keep your account secure
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-6 pt-4 sm:pt-6">
          <form onSubmit={handlePasswordReset} className="space-y-4 sm:space-y-5">
            <div className="space-y-2">
              <Label htmlFor="current-password" className="text-xs sm:text-sm font-medium">
                Current Password
              </Label>
              <div className="relative">
                <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-muted-foreground" />
                <Input
                  id="current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  className="pl-9 sm:pl-10 text-sm sm:text-base"
                  data-testid="input-current-password"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="new-password" className="text-xs sm:text-sm font-medium">
                New Password
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-muted-foreground" />
                <Input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => handleNewPasswordChange(e.target.value)}
                  placeholder="Enter new password"
                  className="pl-9 sm:pl-10 text-sm sm:text-base"
                  data-testid="input-new-password"
                />
              </div>
              {newPassword && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Password strength:</span>
                    <span className={`font-medium ${
                      passwordStrength < 40 ? "text-red-600" :
                      passwordStrength < 70 ? "text-amber-600" :
                      "text-green-600"
                    }`}>
                      {getStrengthText(passwordStrength)}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-secondary rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${getStrengthColor(passwordStrength)}`}
                      style={{ width: `${passwordStrength}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirm-password" className="text-xs sm:text-sm font-medium">
                Confirm New Password
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-muted-foreground" />
                <Input
                  id="confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="pl-9 sm:pl-10 text-sm sm:text-base"
                  data-testid="input-confirm-password"
                />
              </div>
              {confirmPassword && (
                <div className="flex items-center gap-1.5 text-xs">
                  {newPassword === confirmPassword ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
                      <span className="text-green-600">Passwords match</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-3.5 h-3.5 text-red-600" />
                      <span className="text-red-600">Passwords do not match</span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="bg-muted/50 rounded-lg p-3 sm:p-4 space-y-1.5">
              <p className="text-xs font-medium text-foreground">Password Requirements:</p>
              <ul className="text-xs text-muted-foreground space-y-1">
                <li className="flex items-start gap-2">
                  <div className={`w-1.5 h-1.5 rounded-full mt-0.5 flex-shrink-0 ${newPassword.length >= 8 ? "bg-green-500" : "bg-muted-foreground"}`} />
                  <span>At least 8 characters long</span>
                </li>
                <li className="flex items-start gap-2">
                  <div className={`w-1.5 h-1.5 rounded-full mt-0.5 flex-shrink-0 ${/[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) ? "bg-green-500" : "bg-muted-foreground"}`} />
                  <span>Contains uppercase and lowercase letters</span>
                </li>
                <li className="flex items-start gap-2">
                  <div className={`w-1.5 h-1.5 rounded-full mt-0.5 flex-shrink-0 ${/[0-9]/.test(newPassword) ? "bg-green-500" : "bg-muted-foreground"}`} />
                  <span>Contains at least one number</span>
                </li>
                <li className="flex items-start gap-2">
                  <div className={`w-1.5 h-1.5 rounded-full mt-0.5 flex-shrink-0 ${/[^A-Za-z0-9]/.test(newPassword) ? "bg-green-500" : "bg-muted-foreground"}`} />
                  <span>Contains at least one special character</span>
                </li>
              </ul>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                disabled={passwordResetMutation.isPending}
                className="w-full sm:w-auto"
                data-testid="button-change-password"
              >
                <Shield className="w-4 h-4 mr-2" />
                {passwordResetMutation.isPending ? "Changing..." : "Change Password"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="shadow-md">
        <CardHeader className="border-b p-4 sm:p-6">
          <CardTitle className="flex items-center gap-2 text-lg sm:text-xl font-bold">
            <Monitor className="w-4 h-4 sm:w-5 sm:h-5 text-primary flex-shrink-0" />
            Active Sessions
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Manage your active sessions and devices
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-6 space-y-4 sm:space-y-6">
          <div>
            <h3 className="text-xs sm:text-sm font-medium mb-3">Active Sessions</h3>
            {isLoading ? (
              <p className="text-sm text-muted-foreground">Loading sessions...</p>
            ) : sessions.length === 0 ? (
              <div className="flex items-center gap-2 p-4 border rounded-md bg-muted/50">
                <AlertCircle className="w-4 h-4 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">No active sessions found</p>
              </div>
            ) : (
              <div className="space-y-3">
                {sessions.map((session) => (
                  <div
                    key={session.sid}
                    className="flex items-start sm:items-center justify-between gap-3 p-3 sm:p-4 border rounded-md hover-elevate"
                    data-testid={`session-${session.sid}`}
                  >
                    <div className="flex items-start sm:items-center gap-2 sm:gap-3 min-w-0 flex-1">
                      <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                        <Monitor className="w-4 h-4 sm:w-5 sm:h-5 text-primary" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-medium truncate" data-testid={`session-id-${session.sid}`}>
                          Session {session.sid.substring(0, 8)}...
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Last active {formatDistanceToNow(new Date(session.lastActive), { addSuffix: true })}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Expires {formatDistanceToNow(new Date(session.expire), { addSuffix: true })}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDeleteSession(session.sid)}
                      disabled={deleteMutation.isPending}
                      className="flex-shrink-0"
                      data-testid={`button-delete-session-${session.sid}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t">
            <h3 className="text-xs sm:text-sm font-medium mb-2">Security Information</h3>
            <div className="space-y-2 text-xs sm:text-sm text-muted-foreground">
              <p>• Authentication is managed through Crossway Consulting Auth</p>
              <p>• Sessions expire automatically after 24 hours of inactivity</p>
              <p>• You can terminate sessions from other devices using the controls above</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!sessionToDelete}
        onOpenChange={(open) => !open && setSessionToDelete(null)}
        onConfirm={handleConfirmDelete}
        title="Terminate Session"
        description="Are you sure you want to terminate this session? You will be logged out from that device."
        confirmText="Terminate"
        variant="destructive"
      />
    </>
  );
}
