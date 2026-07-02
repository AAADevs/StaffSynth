import { useQuery } from "@tanstack/react-query";
import { Megaphone } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EssPageShell, ESS_CARD_CLASS } from "@/components/ess/ess-page-shell";

interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: string;
  publishedAt: string;
  expiresAt: string | null;
}

export default function Announcements() {
  const { data: announcements = [], isLoading, error } = useQuery<Announcement[]>({
    queryKey: ["/api/my/announcements"],
    queryFn: async () => {
      const res = await fetch("/api/my/announcements", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load announcements");
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <EssPageShell>
        <div className="py-12 text-center text-[#c3c8d9]">Loading announcements...</div>
      </EssPageShell>
    );
  }

  if (error) {
    return (
      <EssPageShell>
        <div className="py-12 text-center text-[#ff6b9c]">Unable to load announcements.</div>
      </EssPageShell>
    );
  }

  return (
    <EssPageShell className="space-y-4">
      {announcements.length === 0 ? (
        <Card className={`rounded-[16px] ${ESS_CARD_CLASS}`}>
          <CardContent className="p-10 text-center">
            <Megaphone className="mx-auto mb-3 h-9 w-9 text-[#8fc4ff]" />
            <p className="text-[#c3c8d9]">No active announcements right now.</p>
          </CardContent>
        </Card>
      ) : (
        announcements.map((announcement) => (
          <Card key={announcement.id} className={`rounded-[16px] ${ESS_CARD_CLASS}`}>
            <CardContent className="p-6">
              <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="rounded-[12px] bg-[rgba(47,140,255,0.16)] p-2">
                    <Megaphone className="h-5 w-5 text-[#8fc4ff]" />
                  </div>
                  <div>
                    <h2 className="text-xl font-semibold text-[#f9faff]">{announcement.title}</h2>
                    <p className="text-xs text-[#8a90a3]">
                      Published {new Date(announcement.publishedAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                <Badge className="w-fit border border-[rgba(47,140,255,0.25)] bg-[rgba(47,140,255,0.16)] text-[#8fc4ff]">
                  {announcement.audience}
                </Badge>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-6 text-[#c3c8d9]">{announcement.body}</p>
              {announcement.expiresAt && (
                <p className="mt-4 text-xs text-[#8a90a3]">
                  Expires {new Date(announcement.expiresAt).toLocaleDateString()}
                </p>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </EssPageShell>
  );
}
