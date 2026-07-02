import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Repeat } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EssPageShell, ESS_CARD_CLASS } from "@/components/ess/ess-page-shell";

interface Holiday {
  id: string;
  name: string;
  startDate: string;
  endDate: string | null;
  isRecurring: boolean;
}

export default function HolidayCalendar() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);

  const { data: holidays = [], isLoading, error } = useQuery<Holiday[]>({
    queryKey: ["/api/my/holidays", { year }],
    queryFn: async () => {
      const res = await fetch(`/api/my/holidays?year=${year}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load holidays");
      return res.json();
    },
  });

  return (
    <EssPageShell className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[#c3c8d9]">Company holidays are read-only and maintained by HR.</p>
        <Select value={String(year)} onValueChange={(value) => setYear(Number(value))}>
          <SelectTrigger className="h-[42px] w-[140px] rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] text-[#f9faff] focus:ring-0 focus:ring-offset-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[#0b1020] text-[#f9faff]">
            {[-1, 0, 1].map((offset) => (
              <SelectItem key={currentYear + offset} value={String(currentYear + offset)}>
                {currentYear + offset}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card className={`rounded-[16px] ${ESS_CARD_CLASS}`}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-[#f9faff]">
            <CalendarDays className="h-5 w-5 text-[#8fc4ff]" />
            Holiday Calendar
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="py-10 text-center text-[#c3c8d9]">Loading holidays...</p>
          ) : error ? (
            <p className="py-10 text-center text-[#ff6b9c]">Unable to load holidays.</p>
          ) : holidays.length === 0 ? (
            <p className="py-10 text-center text-[#c3c8d9]">No holidays configured for {year}.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {holidays.map((holiday) => {
                const start = new Date(holiday.startDate);
                const end = holiday.endDate ? new Date(holiday.endDate) : null;
                return (
                  <div key={holiday.id} className="rounded-[14px] border border-[rgba(91,112,151,0.22)] bg-[rgba(38,52,83,0.22)] p-4">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <h3 className="text-base font-medium text-[#f9faff]">{holiday.name}</h3>
                      {holiday.isRecurring && (
                        <Badge className="border border-[rgba(178,76,255,0.35)] bg-[rgba(178,76,255,0.18)] text-[#d7b0ff]">
                          <Repeat className="mr-1 h-3 w-3" />
                          Annual
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm text-[#c3c8d9]">
                      {start.toLocaleDateString()}
                      {end ? ` - ${end.toLocaleDateString()}` : ""}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </EssPageShell>
  );
}
