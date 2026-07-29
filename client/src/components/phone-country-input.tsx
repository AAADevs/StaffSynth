import { useEffect, useMemo, useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DEFAULT_PHONE_COUNTRY,
  PHONE_COUNTRIES,
  buildE164,
  getPhoneCountry,
  normalizeNationalDigits,
  parsePhoneValue,
  type PhoneCountryCode,
} from "@/lib/phone";
import { cn } from "@/lib/utils";

function CountryFlag({
  iso,
  name,
  className,
}: {
  iso: string;
  name: string;
  className?: string;
}) {
  return (
    <img
      src={`https://flagcdn.com/w40/${iso}.png`}
      srcSet={`https://flagcdn.com/w80/${iso}.png 2x`}
      alt={`${name} flag`}
      width={20}
      height={15}
      loading="lazy"
      className={cn("h-[15px] w-5 shrink-0 rounded-[2px] object-cover", className)}
    />
  );
}

type PhoneCountryInputProps = {
  value?: string | null;
  onChange: (value: string) => void;
  onBlur?: () => void;
  name?: string;
  className?: string;
  inputClassName?: string;
  "data-testid"?: string;
};

export function PhoneCountryInput({
  value,
  onChange,
  onBlur,
  name,
  className,
  inputClassName,
  "data-testid": dataTestId = "input-phone",
}: PhoneCountryInputProps) {
  const parsed = useMemo(() => parsePhoneValue(value), [value]);
  const [countryCode, setCountryCode] = useState<PhoneCountryCode>(
    parsed.country.code || DEFAULT_PHONE_COUNTRY,
  );
  const [nationalDigits, setNationalDigits] = useState(parsed.nationalDigits);
  const [open, setOpen] = useState(false);

  const country = getPhoneCountry(countryCode);
  const displayNational = country.formatNational(nationalDigits);

  useEffect(() => {
    const next = parsePhoneValue(value);
    setCountryCode(next.country.code);
    setNationalDigits(next.nationalDigits);
  }, [value]);

  const emit = (nextCountry: PhoneCountryCode, digits: string) => {
    const c = getPhoneCountry(nextCountry);
    const national = normalizeNationalDigits(digits, c);
    setCountryCode(nextCountry);
    setNationalDigits(national);
    onChange(buildE164(c, national));
  };

  return (
    <div
      className={cn(
        "flex h-[50px] overflow-hidden rounded-[10px] bg-[rgba(14,22,42,0.6)]",
        className,
      )}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex h-full shrink-0 items-center gap-1.5 border-r border-[rgba(38,52,83,0.5)] px-3 text-sm text-[#f9faff] hover:bg-[rgba(178,76,255,0.08)] transition-colors"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
            aria-label="Select country"
            data-testid="button-phone-country"
          >
            <CountryFlag iso={country.flagIso} name={country.name} />
            <span className="text-xs text-[#c3c8d9]">+{country.dialCode}</span>
            <ChevronsUpDown className="h-3.5 w-3.5 text-[#676d7f]" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[260px] border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.98)] p-1 text-[#f9faff]"
        >
          <div className="max-h-[240px] overflow-y-auto">
            {PHONE_COUNTRIES.map((item) => (
              <button
                key={item.code}
                type="button"
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-[rgba(178,76,255,0.12)]",
                  item.code === countryCode && "bg-[rgba(178,76,255,0.16)]",
                )}
                style={{ fontFamily: "'Aeonik', sans-serif" }}
                onClick={() => {
                  emit(item.code, nationalDigits);
                  setOpen(false);
                }}
              >
                <CountryFlag iso={item.flagIso} name={item.name} />
                <span className="flex-1 truncate text-[#f9faff]">{item.name}</span>
                <span className="text-xs text-[#c3c8d9]">+{item.dialCode}</span>
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>

      <Input
        name={name}
        onBlur={onBlur}
        value={displayNational}
        placeholder={country.placeholder}
        inputMode="tel"
        autoComplete="tel"
        data-testid={dataTestId}
        className={cn(
          "h-full flex-1 border-0 bg-transparent rounded-none text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]",
          inputClassName,
        )}
        style={{ fontFamily: "'Aeonik', sans-serif" }}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "");
          emit(countryCode, digits);
        }}
      />
    </div>
  );
}
