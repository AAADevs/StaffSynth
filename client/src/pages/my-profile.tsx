import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { User, Mail, Phone, Building2, CalendarDays, Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { EssPageShell, ESS_CARD_CLASS } from "@/components/ess/ess-page-shell";

interface MyProfileData {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  loginEmail: string;
  phone: string;
  photoUrl: string;
  position: string;
  status: string;
  hireDate: string | null;
  department?: { id: string; name: string };
  shift?: { id: string; name: string; startTime: string; endTime: string };
}

const fieldClassName =
  "h-11 rounded-xl border border-[rgba(91,112,151,0.18)] bg-[rgba(7,11,26,0.72)] px-4 text-sm text-[#f9faff] shadow-none placeholder:text-[#6f7890] focus:border-[rgba(143,196,255,0.55)] focus-visible:ring-0 focus-visible:ring-offset-0";
const employeeProfileUrl = "/api/employee/profile";

export default function MyProfile() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    photoUrl: "",
  });

  const { data: profile, isLoading, error } = useQuery<MyProfileData>({
    queryKey: [employeeProfileUrl],
  });

  useEffect(() => {
    if (!profile) return;
    setForm({
      firstName: profile.firstName ?? "",
      lastName: profile.lastName ?? "",
      email: profile.email ?? "",
      phone: profile.phone ?? "",
      photoUrl: profile.photoUrl ?? "",
    });
  }, [profile]);

  const updateProfile = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", employeeProfileUrl, form);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [employeeProfileUrl] });
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      toast({ title: "Profile updated" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to update profile", description: err.message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <EssPageShell>
        <div className="py-12 text-center text-[#c3c8d9]">Loading profile...</div>
      </EssPageShell>
    );
  }

  if (error || !profile) {
    return (
      <EssPageShell>
        <div className="py-12 text-center text-[#ff6b9c]">Unable to load your profile.</div>
      </EssPageShell>
    );
  }

  const initials = `${profile.firstName?.[0] ?? ""}${profile.lastName?.[0] ?? ""}`.toUpperCase() || "ME";

  return (
    <EssPageShell className="flex min-h-[calc(100vh-152px)] w-full flex-col gap-5">
      <section className="flex w-full flex-col gap-4 rounded-2xl border border-[rgba(91,112,151,0.16)] bg-[rgba(8,13,31,0.42)] px-5 py-4 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar className="h-14 w-14 border border-[rgba(143,196,255,0.2)] bg-[rgba(47,140,255,0.1)]">
                <AvatarImage src={profile.photoUrl || undefined} alt={profile.fullName} />
            <AvatarFallback className="bg-[rgba(47,140,255,0.16)] text-base font-medium text-[#f9faff]">
                  {initials}
                </AvatarFallback>
              </Avatar>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold leading-6 text-[#f9faff]">{profile.fullName}</h2>
            <p className="mt-1 text-sm text-[#aeb6cc]">
                  {profile.position || "Employee"} · {profile.employeeId}
                </p>
              </div>
            </div>
      </section>

      <div className="grid w-full flex-1 items-stretch gap-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(360px,0.9fr)]">
        <Card className="flex min-h-[520px] min-w-0 flex-col rounded-2xl border border-[rgba(91,112,151,0.16)] bg-[rgba(8,13,31,0.42)] shadow-none">
          <CardHeader className="flex flex-row items-center justify-between gap-4 px-5 pb-2 pt-5">
            <CardTitle className="flex items-center gap-2 text-base font-semibold text-[#f9faff]">
              <User className="h-4 w-4 text-[#8fc4ff]" />
              Editable Details
            </CardTitle>
            <Button
              onClick={() => updateProfile.mutate()}
              disabled={updateProfile.isPending}
              className="h-10 rounded-xl border border-[rgba(47,140,255,0.35)] bg-[rgba(47,140,255,0.14)] px-4 text-sm font-medium text-[#f9faff] shadow-[inset_0_0_10px_rgba(255,255,255,0.05)] transition-colors hover:bg-[rgba(47,140,255,0.24)] disabled:cursor-not-allowed disabled:opacity-55"
            >
              <Save className="mr-2 h-4 w-4 text-[#8fc4ff]" />
              {updateProfile.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </CardHeader>
          <CardContent className="grid content-start gap-4 px-5 pb-5 md:grid-cols-2">
            <div>
              <Label className="mb-2 block text-xs font-medium text-[#aeb6cc]">First Name</Label>
              <Input className={fieldClassName} value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
            </div>
            <div>
              <Label className="mb-2 block text-xs font-medium text-[#aeb6cc]">Last Name</Label>
              <Input className={fieldClassName} value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
            </div>
            <div>
              <Label className="mb-2 block text-xs font-medium text-[#aeb6cc]">Contact Email</Label>
              <Input className={fieldClassName} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <Label className="mb-2 block text-xs font-medium text-[#aeb6cc]">Phone</Label>
              <Input className={fieldClassName} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div className="md:col-span-2">
              <Label className="mb-2 block text-xs font-medium text-[#aeb6cc]">Photo URL</Label>
              <Input className={fieldClassName} value={form.photoUrl} onChange={(e) => setForm({ ...form, photoUrl: e.target.value })} />
            </div>
          </CardContent>
        </Card>

        <Card className="flex min-h-[520px] min-w-0 flex-col rounded-2xl border border-[rgba(91,112,151,0.16)] bg-[rgba(8,13,31,0.42)] shadow-none">
          <CardHeader className="px-5 pb-2 pt-5">
            <CardTitle className="text-base font-semibold text-[#f9faff]">Employment Details</CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-5 text-sm">
            <InfoRow icon={Mail} label="Login Email" value={profile.loginEmail || "-"} />
            <InfoRow icon={Phone} label="Phone" value={profile.phone || "-"} />
            <InfoRow icon={Building2} label="Department" value={profile.department?.name || "-"} />
            <InfoRow icon={CalendarDays} label="Hire Date" value={profile.hireDate ? new Date(profile.hireDate).toLocaleDateString() : "-"} />
            <InfoRow icon={CalendarDays} label="Shift" value={profile.shift ? `${profile.shift.name} (${profile.shift.startTime} - ${profile.shift.endTime})` : "-"} />
          </CardContent>
        </Card>
      </div>
    </EssPageShell>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon: typeof Mail; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 border-b border-[rgba(91,112,151,0.12)] py-3 last:border-b-0">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#8fc4ff]" />
      <div className="min-w-0">
        <p className="text-xs text-[#7f89a3]">{label}</p>
        <p className="mt-0.5 break-words text-sm text-[#f9faff]">{value}</p>
      </div>
    </div>
  );
}
