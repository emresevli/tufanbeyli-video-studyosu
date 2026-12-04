"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, ChevronRight, Menu, Monitor } from "lucide-react";
import { useShellStatus } from "@/components/system-status-provider";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/theme-toggle";
import { UserBadge } from "@/components/current-user";
import { NotificationBell } from "@/components/notification-bell";

const SECTION_TITLES: Array<{ match: (path: string) => boolean; label: string }> = [
  { match: (p) => p === "/", label: "Ana sayfa" },
  { match: (p) => p === "/anlatici/yeni", label: "Yeni video" },
  { match: (p) => p.startsWith("/anlatici/sinema/"), label: "Sinema Anlatıcı" },
  { match: (p) => p.startsWith("/anlatici/"), label: "Video" },
  { match: (p) => p.startsWith("/anlatici"), label: "Videolar" },
  { match: (p) => p.startsWith("/ativeumit"), label: "AtiveÜmit Shorts Alanı" },
  { match: (p) => p.startsWith("/ses"), label: "Ses Stüdyosu" },
  { match: (p) => p.startsWith("/spor"), label: "Maç Grafikleri" },
  { match: (p) => p.startsWith("/hakkinda"), label: "Hakkında" },
  { match: (p) => p.startsWith("/settings/sosyal"), label: "Instagram · TikTok" },
  { match: (p) => p.startsWith("/settings/hesabim"), label: "Hesabım" },
  { match: (p) => p === "/zaman-yolcusu/yeni", label: "Yeni Yolculuk" },
  { match: (p) => p.startsWith("/zaman-yolcusu/"), label: "Yolculuk" },
  { match: (p) => p.startsWith("/zaman-yolcusu"), label: "Zaman Yolcusu" },
  { match: (p) => p.startsWith("/kanallar/") && p.endsWith("/kurulum"), label: "Kanal kurulumu" },
  { match: (p) => p.startsWith("/kanallar/"), label: "Kanal" },
  { match: (p) => p.startsWith("/kanallar"), label: "Kanallar" },
  { match: (p) => p.startsWith("/calibration"), label: "Flow Kalibrasyonu" },
  { match: (p) => p.startsWith("/setup"), label: "Kurulum" },
  { match: (p) => p.startsWith("/sistem"), label: "Sistem" },
  { match: (p) => p.startsWith("/settings"), label: "Ayarlar" },
  { match: (p) => p.startsWith("/rehber"), label: "Kullanım Rehberi" },
];

export function Topbar({ onMenu }: { onMenu?: () => void }) {
  const pathname = usePathname();
  const { status } = useShellStatus();
  const section = SECTION_TITLES.find((entry) => entry.match(pathname))?.label ?? "Panel";
  const inProject = pathname.startsWith("/anlatici/") && pathname !== "/anlatici/yeni";
  const inJourney = pathname.startsWith("/zaman-yolcusu/") && pathname !== "/zaman-yolcusu/yeni";
  const inChannel = pathname.startsWith("/kanallar/");

  const flowTone =
    !status || !status.browserOpen
      ? "idle"
      : status.flowSession.status === "ready"
        ? "ok"
        : "warn";

  return (
    <header className="topbar-glass sticky top-0 z-30 h-14 shrink-0">
      <div className="flex h-full items-center justify-between gap-2 px-3 sm:gap-4 sm:px-5 lg:px-8">
        <nav className="flex min-w-0 items-center gap-2 text-[13px]" aria-label="Konum">
          {/* .icon-tile katmansiz CSS oldugu icin gorunurluk sarmalayicida */}
          <span className="shrink-0 lg:hidden">
            <button
              type="button"
              onClick={onMenu}
              className="focus-ring flex h-9 w-9 items-center justify-center rounded-[8px] text-muted hover:bg-surface-3 hover:text-foreground"
              aria-label="Menüyü aç"
            >
              <Menu className="h-4 w-4" />
            </button>
          </span>
          {inProject && (
            <span className="hidden items-center gap-2 sm:flex">
              <Link href="/anlatici" className="focus-ring rounded-md font-medium text-muted hover:text-primary-strong">
                Videolar
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-2" />
            </span>
          )}
          {inChannel && (
            <span className="hidden items-center gap-2 sm:flex">
              <Link href="/kanallar" className="focus-ring rounded-md font-medium text-muted hover:text-primary-strong">
                Kanallar
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-2" />
            </span>
          )}
          {inJourney && (
            <span className="hidden items-center gap-2 sm:flex">
              <Link href="/zaman-yolcusu" className="focus-ring rounded-md font-medium text-muted hover:text-primary-strong">
                Zaman Yolcusu
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-2" />
            </span>
          )}
          <span className="truncate text-[14px] font-semibold text-foreground" aria-current="page">
            {section}
          </span>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {status && status.runningJobs > 0 && (
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-[12px] font-medium text-warning">
              <Activity className="h-3.5 w-3.5" />
              {status.runningJobs} iş çalışıyor
            </span>
          )}

          <StatusChip
            icon={<Monitor className="h-3.5 w-3.5" />}
            label={
              !status || !status.browserOpen
                ? "Flow kapalı"
                : status.flowSession.status === "ready"
                  ? "Flow hazır"
                  : "Flow: müdahale"
            }
            tone={flowTone}
          />
          <span className="mx-1 hidden h-6 w-px bg-border sm:block" />

          <NotificationBell />

          <ThemeToggle />

          <UserBadge />

        </div>
      </div>
    </header>
  );
}

function StatusChip({ icon, label, tone }: { icon: React.ReactNode; label: string; tone: "ok" | "warn" | "err" | "idle" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full border bg-surface px-2.5 py-1 text-[12px] font-medium",
        tone === "ok" && "border-success/25 text-success",
        tone === "warn" && "border-warning/25 text-warning",
        tone === "err" && "border-danger/25 text-danger",
        tone === "idle" && "border-border text-muted"
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          tone === "ok" && "bg-success",
          tone === "warn" && "bg-warning pulse-dot",
          tone === "err" && "bg-danger",
          tone === "idle" && "bg-muted-2"
        )}
      />
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </span>
  );
}
