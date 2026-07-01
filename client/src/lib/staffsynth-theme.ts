/** StaffSynth Figma palette — single source of truth for brand colors. */
export const staffsynthTheme = {
  primary: {
    400: "#76B4FF",
    500: "#2F8CFF",
    600: "#1C5ED6",
  },
  secondary: {
    400: "#D08CFF",
    500: "#B24CFF",
    600: "#8E31D9",
  },
  accent: {
    400: "#FF7BD4",
    500: "#FF3FBF",
  },
  success: { 200: "#C4FFD0", 500: "#5CFF71" },
  warning: { 200: "#FFE7AE", 500: "#FFC94A" },
  error: { 200: "#FFC0D1", 500: "#FF3E7A" },
  info: { 200: "#B9FFF2", 500: "#21E0C2" },
  bg: {
    900: "#050814",
    800: "#080D1F",
    700: "#0E162A",
  },
  border: {
    subtle: "#141B2B",
    strong: "#263453",
  },
  text: {
    primary: "#F9FAFF",
    secondary: "#C3C8D9",
    muted: "#8A90A3",
  },
} as const;
