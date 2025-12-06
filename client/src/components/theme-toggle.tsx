import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "./theme-provider";

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();

  return (
    <button
      onClick={() => setTheme(theme === "light" ? "dark" : "light")}
      data-testid="button-theme-toggle"
      className={className || ""}
    >
      {theme === "light" ? (
        <Moon className="h-4 w-4 text-[#c3c8d9]" />
      ) : (
        <Sun className="h-4 w-4 text-[#c3c8d9]" />
      )}
      <span className="sr-only">Toggle theme</span>
    </button>
  );
}
