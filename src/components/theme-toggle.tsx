"use client";

import * as React from "react";
import { Moon, Sun } from "lucide-react";
import { Toaster } from "sonner";

export type PanelTheme = "light" | "dark";

const STORAGE_KEY = "tufanbeyli-theme";

/**
 * Ilk boyamadan once <head> icinde calisir: kayitli tema yoksa sistem temasi.
 * Boylece sayfa acilirken beyaz parlama olmaz.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem("${STORAGE_KEY}");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.setAttribute("data-theme",t)}catch(e){document.documentElement.setAttribute("data-theme","light")}})();`;

function readTheme(): PanelTheme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

function usePanelTheme(): PanelTheme {
  const [theme, setTheme] = React.useState<PanelTheme>("light");
  React.useEffect(() => {
    setTheme(readTheme());
    const observer = new MutationObserver(() => setTheme(readTheme()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

export function ThemeToggle() {
  const theme = usePanelTheme();
  const next: PanelTheme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => {
        document.documentElement.setAttribute("data-theme", next);
        try {
          localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // gizli pencere: tema yalnizca bu oturumda kalir
        }
      }}
      className="focus-ring icon-tile icon-tile-neutral h-9 w-9 rounded-[11px] hover:text-primary-strong"
      title={theme === "dark" ? "Açık moda geç" : "Karanlık moda geç"}
      aria-label={theme === "dark" ? "Açık moda geç" : "Karanlık moda geç"}
    >
      {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}

/** Bildirimler de panel temasini izlesin. */
export function ThemedToaster(props: React.ComponentProps<typeof Toaster>) {
  const theme = usePanelTheme();
  return <Toaster {...props} theme={theme} />;
}
