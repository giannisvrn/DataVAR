"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/cn";

/** Switches between the dark and light Floodlight themes. Icons and labels swap
 *  through CSS, so the server render matches the theme applied before paint. */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={() => setTheme(resolvedTheme === "light" ? "dark" : "light")}
      className={cn(
        "flex h-10 cursor-pointer items-center gap-2.5 rounded text-sm text-side-ink transition-colors duration-150 hover:bg-side-hover hover:text-white",
        compact ? "w-10 justify-center" : "w-full px-2.5",
      )}
    >
      <Sun aria-hidden className="size-4 light:hidden" strokeWidth={1.8} />
      <Moon aria-hidden className="hidden size-4 light:block" strokeWidth={1.8} />
      <span className={cn("light:hidden", compact && "sr-only")}>Light theme</span>
      <span className={cn("hidden light:inline", compact && "sr-only")}>Dark theme</span>
    </button>
  );
}
