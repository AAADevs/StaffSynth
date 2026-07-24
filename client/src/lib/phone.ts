/** Country-aware phone helpers. Stored value is E.164-ish: +{country}{nationalDigits}. */

export type PhoneCountryCode = "PK" | "US" | "AE" | "GB" | "SA" | "IN";

export type PhoneCountry = {
  code: PhoneCountryCode;
  name: string;
  /** ISO 3166-1 alpha-2 lowercase — used for flag images (Windows has no emoji flags). */
  flagIso: string;
  dialCode: string;
  /** Max national digits (without country code). */
  nationalMaxDigits: number;
  /** Min national digits for a valid number when provided. */
  nationalMinDigits: number;
  placeholder: string;
  formatNational: (digits: string) => string;
};

export const PHONE_COUNTRIES: PhoneCountry[] = [
  {
    code: "PK",
    name: "Pakistan",
    flagIso: "pk",
    dialCode: "92",
    nationalMaxDigits: 10,
    nationalMinDigits: 10,
    placeholder: "",
    formatNational: (digits) => {
      const d = digits.slice(0, 10);
      if (d.length <= 3) return d;
      return `${d.slice(0, 3)} ${d.slice(3)}`;
    },
  },
  {
    code: "US",
    name: "United States",
    flagIso: "us",
    dialCode: "1",
    nationalMaxDigits: 10,
    nationalMinDigits: 10,
    placeholder: "",
    formatNational: (digits) => {
      const d = digits.slice(0, 10);
      if (d.length === 0) return "";
      if (d.length < 4) return `(${d}`;
      if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
      return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
    },
  },
  {
    code: "AE",
    name: "United Arab Emirates",
    flagIso: "ae",
    dialCode: "971",
    nationalMaxDigits: 9,
    nationalMinDigits: 9,
    placeholder: "",
    formatNational: (digits) => {
      const d = digits.slice(0, 9);
      if (d.length <= 2) return d;
      if (d.length <= 5) return `${d.slice(0, 2)} ${d.slice(2)}`;
      return `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5)}`;
    },
  },
  {
    code: "GB",
    name: "United Kingdom",
    flagIso: "gb",
    dialCode: "44",
    nationalMaxDigits: 10,
    nationalMinDigits: 10,
    placeholder: "",
    formatNational: (digits) => {
      const d = digits.slice(0, 10);
      if (d.length <= 4) return d;
      return `${d.slice(0, 4)} ${d.slice(4)}`;
    },
  },
  {
    code: "SA",
    name: "Saudi Arabia",
    flagIso: "sa",
    dialCode: "966",
    nationalMaxDigits: 9,
    nationalMinDigits: 9,
    placeholder: "",
    formatNational: (digits) => {
      const d = digits.slice(0, 9);
      if (d.length <= 2) return d;
      if (d.length <= 5) return `${d.slice(0, 2)} ${d.slice(2)}`;
      return `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5)}`;
    },
  },
  {
    code: "IN",
    name: "India",
    flagIso: "in",
    dialCode: "91",
    nationalMaxDigits: 10,
    nationalMinDigits: 10,
    placeholder: "",
    formatNational: (digits) => {
      const d = digits.slice(0, 10);
      if (d.length <= 5) return d;
      return `${d.slice(0, 5)} ${d.slice(5)}`;
    },
  },
];

export const DEFAULT_PHONE_COUNTRY: PhoneCountryCode = "PK";

export function getPhoneCountry(code: PhoneCountryCode | string | undefined): PhoneCountry {
  return PHONE_COUNTRIES.find((c) => c.code === code) ?? PHONE_COUNTRIES[0];
}

export function countPhoneDigits(value: string): number {
  return value.replace(/\D/g, "").length;
}

/** Strip leading 0 from national numbers (e.g. PK 0300… → 300…). */
export function normalizeNationalDigits(digits: string, country: PhoneCountry): string {
  let d = digits.replace(/\D/g, "");
  // If user typed full E.164 digits starting with dial code, drop dial code
  if (d.startsWith(country.dialCode) && d.length > country.nationalMaxDigits) {
    d = d.slice(country.dialCode.length);
  }
  // Drop trunk prefix 0
  if (d.startsWith("0")) {
    d = d.slice(1);
  }
  return d.slice(0, country.nationalMaxDigits);
}

export function buildE164(country: PhoneCountry, nationalDigits: string): string {
  const national = normalizeNationalDigits(nationalDigits, country);
  if (!national) return "";
  return `+${country.dialCode}${national}`;
}

export function parsePhoneValue(value: string | undefined | null): {
  country: PhoneCountry;
  nationalDigits: string;
  displayNational: string;
} {
  const trimmed = (value ?? "").trim();
  if (!trimmed) {
    const country = getPhoneCountry(DEFAULT_PHONE_COUNTRY);
    return { country, nationalDigits: "", displayNational: "" };
  }

  const digits = trimmed.replace(/\D/g, "");

  // Longest dial-code match first
  const sorted = [...PHONE_COUNTRIES].sort((a, b) => b.dialCode.length - a.dialCode.length);
  let matched = getPhoneCountry(DEFAULT_PHONE_COUNTRY);
  let national = digits;

  if (trimmed.startsWith("+") || digits.length > 10) {
    for (const country of sorted) {
      if (digits.startsWith(country.dialCode)) {
        matched = country;
        national = digits.slice(country.dialCode.length);
        break;
      }
    }
  } else {
    // Bare national — assume PK default (or keep as national under default country)
    matched = getPhoneCountry(DEFAULT_PHONE_COUNTRY);
    national = digits;
  }

  national = normalizeNationalDigits(national, matched);
  return {
    country: matched,
    nationalDigits: national,
    displayNational: matched.formatNational(national),
  };
}

export function isValidPhoneNumber(value: string | undefined | null): boolean {
  if (value == null || !value.trim()) return true;

  const { country, nationalDigits } = parsePhoneValue(value);
  return (
    nationalDigits.length >= country.nationalMinDigits &&
    nationalDigits.length <= country.nationalMaxDigits
  );
}

export const PHONE_VALIDATION_MESSAGE =
  "Enter a valid phone number for the selected country";

/** @deprecated use country-aware formatting via PhoneCountryInput */
export const PHONE_INPUT_MAX_LENGTH = 20;

/** @deprecated use PhoneCountryInput sanitize */
export function sanitizePhoneInput(value: string): string {
  return value.replace(/[^\d\s+().-]/g, "").slice(0, PHONE_INPUT_MAX_LENGTH);
}
