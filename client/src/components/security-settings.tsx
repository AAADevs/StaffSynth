import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Shield, Lock, Key, CheckCircle2, XCircle, User, Upload, UserX, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useState, useEffect } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { EmployeePhotoUploader } from "@/components/employee-photo-uploader";
import { useAuth } from "@/hooks/useAuth";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { apiRequest } from "@/lib/queryClient";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

export function SecuritySettings({ isBasicUser = false }: { isBasicUser?: boolean }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordStrength, setPasswordStrength] = useState(0);
  const [profileImageUrl, setProfileImageUrl] = useState<string>(user?.profileImageUrl || "");
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false);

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

  const profileImageMutation = useMutation({
    mutationFn: async (imageUrl: string) => {
      const response = await fetch("/api/users/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileImageUrl: imageUrl }),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update profile image");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      toast({
        title: "Success",
        description: "Profile image updated successfully",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleProfileImageChange = (imageUrl: string) => {
    setProfileImageUrl(imageUrl);
    profileImageMutation.mutate(imageUrl);
  };

  return (
    <>
      {!isBasicUser && (
        <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 mb-6">
          <div className="flex items-center gap-2 mb-2">
            <User className="w-5 h-5 text-[#b24cff]" />
            <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
              Profile Photo
            </h3>
          </div>
          <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Update your profile photo displayed in the header and across the application
          </p>
          <div className="pt-4">
            <EmployeePhotoUploader
              value={profileImageUrl}
              onChange={handleProfileImageChange}
              fallbackLabel={`${user?.firstName?.[0]?.toUpperCase() || ""}${user?.lastName?.[0]?.toUpperCase() || ""}`}
            />
          </div>
        </div>
      )}

      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="flex items-center gap-2 mb-2">
          <Lock className="w-5 h-5 text-[#b24cff]" />
          <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Change Password
          </h3>
        </div>
        <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Update your password to keep your account secure
        </p>
        <div className="pt-4">
          <form onSubmit={handlePasswordReset} className="space-y-4 sm:space-y-5">
            <div className="space-y-2">
              <Label htmlFor="current-password" className="text-xs sm:text-sm font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Current Password
              </Label>
              <div className="relative">
                <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#c3c8d9] z-10 pointer-events-none" />
                <PasswordInput
                  id="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  className="pl-9 sm:pl-10 text-sm sm:text-base bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="input-current-password"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="new-password" className="text-xs sm:text-sm font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                New Password
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#c3c8d9] z-10 pointer-events-none" />
                <PasswordInput
                  id="new-password"
                  value={newPassword}
                  onChange={(e) => handleNewPasswordChange(e.target.value)}
                  placeholder="Enter new password"
                  className="pl-9 sm:pl-10 text-sm sm:text-base bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="input-new-password"
                />
              </div>
              {newPassword && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Password strength:</span>
                    <span className={`font-medium ${
                      passwordStrength < 40 ? "text-[#ff3e7a]" :
                      passwordStrength < 70 ? "text-[#f59e0b]" :
                      "text-[#10b981]"
                    }`} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {getStrengthText(passwordStrength)}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[rgba(8,13,31,0.6)] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${getStrengthColor(passwordStrength)}`}
                      style={{ width: `${passwordStrength}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirm-password" className="text-xs sm:text-sm font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Confirm New Password
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#c3c8d9] z-10 pointer-events-none" />
                <PasswordInput
                  id="confirm-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="pl-9 sm:pl-10 text-sm sm:text-base bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  data-testid="input-confirm-password"
                />
              </div>
              {confirmPassword && (
                <div className="flex items-center gap-1.5 text-xs">
                  {newPassword === confirmPassword ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#10b981]" />
                      <span className="text-[#10b981]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Passwords match</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-3.5 h-3.5 text-[#ff3e7a]" />
                      <span className="text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Passwords do not match</span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="bg-[rgba(8,13,31,0.3)] rounded-lg p-3 sm:p-4 space-y-1.5 border border-[rgba(38,52,83,0.5)]">
              <p className="text-xs font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Password Requirements:</p>
              <ul className="text-xs text-[#c3c8d9] space-y-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                <li className="flex items-start gap-2">
                  <div className={`w-1.5 h-1.5 rounded-full mt-0.5 flex-shrink-0 ${newPassword.length >= 8 ? "bg-[#10b981]" : "bg-[#c3c8d9]"}`} />
                  <span>At least 8 characters long</span>
                </li>
                <li className="flex items-start gap-2">
                  <div className={`w-1.5 h-1.5 rounded-full mt-0.5 flex-shrink-0 ${/[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) ? "bg-[#10b981]" : "bg-[#c3c8d9]"}`} />
                  <span>Contains uppercase and lowercase letters</span>
                </li>
                <li className="flex items-start gap-2">
                  <div className={`w-1.5 h-1.5 rounded-full mt-0.5 flex-shrink-0 ${/[0-9]/.test(newPassword) ? "bg-[#10b981]" : "bg-[#c3c8d9]"}`} />
                  <span>Contains at least one number</span>
                </li>
                <li className="flex items-start gap-2">
                  <div className={`w-1.5 h-1.5 rounded-full mt-0.5 flex-shrink-0 ${/[^A-Za-z0-9]/.test(newPassword) ? "bg-[#10b981]" : "bg-[#c3c8d9]"}`} />
                  <span>Contains at least one special character</span>
                </li>
              </ul>
            </div>

            <div className="flex justify-end pt-2">
              <PurpleLiquidButton
                type="submit"
                disabled={passwordResetMutation.isPending}
                className="w-full sm:w-auto"
                icon={Shield}
                iconSize={16}
                data-testid="button-change-password"
              >
                {passwordResetMutation.isPending ? "Changing..." : "Change Password"}
              </PurpleLiquidButton>
            </div>
          </form>
        </div>
      </div>

      {/* Delete Account Section (only if super admin is removed) */}
      <DeleteAccountSection />
    </>
  );
}

// Delete Account Section Component
function DeleteAccountSection() {
  const { toast } = useToast();
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false);

  const { data: canDeleteData, isLoading: loadingCanDelete } = useQuery<{ canDelete: boolean; reason: string }>({
    queryKey: ["/api/user/can-delete-account"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/user/can-delete-account");
      if (!res.ok) {
        return { canDelete: false, reason: "Unable to check account deletion status" };
      }
      return await res.json();
    },
    retry: false,
  });

  const deleteAccountMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("DELETE", "/api/user/delete-own-account");
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to delete account");
      }
      return await res.json();
    },
    onSuccess: (data) => {
      toast({
        title: "Account Deleted",
        description: data.message || "Your account has been deleted successfully.",
      });
      setShowDeleteAccountConfirm(false);
      // Redirect to home page after a short delay
      setTimeout(() => {
        window.location.href = "/";
      }, 2000);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete account",
        variant: "destructive",
      });
    },
  });

  const handleDeleteAccount = () => {
    deleteAccountMutation.mutate();
  };

  if (loadingCanDelete) {
    return (
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(255,62,122,0.3)] p-6 mt-6">
        <div className="flex items-center gap-2 mb-2">
          <UserX className="w-5 h-5 text-[#ff3e7a]" />
          <h3 className="text-[14px] leading-[20px] text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Delete My Account
          </h3>
        </div>
        <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Permanently delete your account and all associated data
        </p>
        <div className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Checking account status...</div>
      </div>
    );
  }

  if (!canDeleteData?.canDelete) {
    return (
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 mt-6">
        <div className="flex items-center gap-2 mb-2">
          <UserX className="w-5 h-5 text-[#c3c8d9]" />
          <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Delete My Account
          </h3>
        </div>
        <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Permanently delete your account and all associated data
        </p>
        <div className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          {canDeleteData?.reason || "Account deletion is not available at this time."}
        </div>
      </div>
    );
  }

  // Show delete button if canDelete is true (either company dissolved or super admin removed)
  const displayMessage = canDeleteData.reason || "You can delete your account.";

  return (
    <>
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(255,62,122,0.3)] p-6 mt-6">
        <div className="flex items-center gap-2 mb-2">
          <UserX className="w-5 h-5 text-[#ff3e7a]" />
          <h3 className="text-[14px] leading-[20px] text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Delete My Account
          </h3>
        </div>
        <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Permanently delete your account and all associated data
        </p>
        <div className="space-y-4 pt-4">
          <Alert variant="destructive" className="bg-[rgba(255,62,122,0.1)] border-[rgba(255,62,122,0.3)]">
            <AlertTriangle className="h-4 w-4 text-[#ff3e7a]" />
            <AlertDescription className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              <strong className="text-[#ff3e7a]">Warning:</strong> {displayMessage} Deleting your account will permanently remove your account, your employee record (if linked), attendance records, and all related data. This action cannot be undone. You will be logged out immediately after deletion.
            </AlertDescription>
          </Alert>
          <Button
            type="button"
            variant="destructive"
            onClick={() => setShowDeleteAccountConfirm(true)}
            disabled={deleteAccountMutation.isPending}
            className="w-full bg-[rgba(255,62,122,0.2)] hover:bg-[rgba(255,62,122,0.3)] text-[#ff3e7a] border border-[rgba(255,62,122,0.3)]"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            {deleteAccountMutation.isPending ? (
              <>
                <UserX className="w-4 h-4 mr-2 animate-spin" />
                Deleting Account...
              </>
            ) : (
              <>
                <UserX className="w-4 h-4 mr-2" />
                Delete My Account
              </>
            )}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={showDeleteAccountConfirm}
        onOpenChange={setShowDeleteAccountConfirm}
        onConfirm={handleDeleteAccount}
        title="Delete Your Account"
        description="Are you absolutely sure you want to delete your account? This will permanently delete your account, your employee record (if linked), attendance records, and all related data. You will be logged out immediately. This action cannot be undone."
        confirmText="Yes, Delete My Account"
        variant="destructive"
      />
    </>
  );
}
