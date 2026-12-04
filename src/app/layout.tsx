import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import { PanelAtmosphere } from "@/components/panel-atmosphere";
import { AppShell } from "@/components/app-shell";
import { THEME_BOOT_SCRIPT, ThemedToaster } from "@/components/theme-toggle";
import "./globals.css";

const inter = Inter({
  subsets: ["latin", "latin-ext"],
  variable: "--font-inter",
});

const ibmMono = IBM_Plex_Mono({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500"],
  variable: "--font-ibm-plex-mono",
});

export const metadata: Metadata = {
  title: "Tufanbeyli Video Stüdyosu",
  description: "Senaryo, ses, görsel, montaj ve YouTube yayını için yerel video stüdyosu.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className={`${inter.variable} ${ibmMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <a
          href="#content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[10px] focus:bg-surface focus:px-4 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-primary focus:elevated"
        >
          Icerige gec
        </a>
        <PanelAtmosphere />
        <AppShell>{children}</AppShell>
        <ThemedToaster
          position="bottom-right"
          toastOptions={{
            style: {
              background: "var(--color-surface)",
              border: "1px solid var(--color-border)",
              color: "var(--color-foreground)",
              boxShadow: "0 12px 32px -16px rgba(24, 24, 27, 0.3)",
              borderRadius: "10px",
              fontFamily: "var(--font-sans)",
            },
          }}
        />
      </body>
    </html>
  );
}
