"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BookMarked,
  ChevronDown,
  Crosshair,
  Film,
  FlaskConical,
  FolderOpen,
  Home,
  Laugh,
  BarChart3,
  Mic,
  PawPrint,
  Plus,
  Settings,
  Settings2,
  Share2,
  Trophy,
  UserRound,
  Wand2,
  X,
} from "lucide-react";
import { LogoMark } from "@/components/logo-mark";
import { useShellStatus } from "@/components/system-status-provider";
import { useChannels } from "@/components/channels-provider";
import { useExtraFeatures } from "@/components/extra-features-provider";
import { isNarratorSectionPath } from "@/lib/templates";
import { cn } from "@/lib/utils";
import { api } from "@/lib/client-api";

/**
 * Kenar çubuğu (tema v5, 24.10.2026): tek satırlık kısa bağlantılar. Üstte günlük işler, ortada kanallar,
 * altta Ayarlar/Sistem ve katlanan "Daha fazla" (az kullanılanlar). Eski iki satırlı, ipuçlu sürüm:
 * _yedek/tema-v4-20261024/sidebar.tsx. Zaman Yolcusu ve diğer kullanılmayan hatlar menüde yok.
 */
type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string }>; legacy?: boolean };

const MAIN: NavItem[] = [
  { href: "/", label: "Ana sayfa", icon: Home },
  { href: "/anlatici", label: "Videolar", icon: Film },
  { href: "/kutuphane", label: "Video Kütüphanesi", icon: FolderOpen }, { href: "/yerel-kanal", label: "Yerel Kanal", icon: FlaskConical },
  { href: "/ativeumit", label: "AtiveÜmit Shorts", icon: Laugh },
  { href: "/takip", label: "Takip", icon: BarChart3 },
  { href: "/ses", label: "Ses Stüdyosu", icon: Mic },
  { href: "/spor", label: "Maç Grafikleri", icon: Trophy, legacy: true },
];

const BOTTOM: NavItem[] = [
  { href: "/settings", label: "Ayarlar", icon: Settings },
  { href: "/sistem", label: "Sistem", icon: Activity },
];

const MORE: NavItem[] = [
  { href: "/rehber", label: "Kullanım Rehberi", icon: BookMarked },
  { href: "/settings/sosyal", label: "Instagram · TikTok", icon: Share2 },
  { href: "/settings/hesabim", label: "Hesabım", icon: UserRound },
  { href: "/setup", label: "Kurulum", icon: Wand2 },
  { href: "/calibration", label: "Flow Kalibrasyonu", icon: Crosshair, legacy: true },
  { href: "/hakkinda", label: "Hakkında", icon: PawPrint },
];

const MORE_KEY = "tufanbeyli-menu-daha-fazla";

function isNavActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/anlatici") return isNarratorSectionPath(pathname) && pathname !== "/anlatici/yeni";
  if (href === "/kanallar") return pathname === "/kanallar";
  if (href === "/settings") return pathname === "/settings" || pathname === "/settings/youtube" || pathname === "/settings/kullanicilar";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = isNavActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "focus-ring flex h-9 items-center gap-2.5 rounded-[8px] px-2.5 text-[13.5px] rail-item",
        active ? "rail-item-active font-semibold" : "font-medium"
      )}
    >
      <Icon className={cn("h-4 w-4 shrink-0", active ? "text-primary dark:text-primary-strong" : "")} />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

export function Sidebar({ open = false, onClose }: { open?: boolean; onClose?: () => void }) {
  const pathname = usePathname();
  const { status } = useShellStatus();
  const { channels } = useChannels();
  const onNewProject = pathname === "/anlatici/yeni";
  // 04.11: eski araç menüleri Ayarlar > Ek özellikler > "Eski araç menüleri" açılmadıkça gizli
  const { features } = useExtraFeatures();
  const shown = (item: NavItem) => !item.legacy || features.legacyTools;

  // "Daha fazla" açık/kapalı tarayıcıda hatırlanır; içindeki bir sayfadaysan açık gelir.
  const inMore = MORE.some((m) => isNavActive(pathname, m.href));
  const [moreOpen, setMoreOpen] = React.useState(false);
  React.useEffect(() => {
    try {
      if (localStorage.getItem(MORE_KEY) === "1") setMoreOpen(true);
    } catch {}
  }, []);
  const toggleMore = () => {
    setMoreOpen((v) => {
      try {
        localStorage.setItem(MORE_KEY, v ? "0" : "1");
      } catch {}
      return !v;
    });
  };

  // Kurulum özeti (yalnız zorunlu adımlar). İlk açılışta ve kurulum sayfasından çıkınca okunur.
  const [setup, setSetup] = React.useState<{ ready: boolean; doneRequired: number; totalRequired: number } | null>(null);
  const onSetup = pathname === "/setup" || pathname.endsWith("/kurulum");
  React.useEffect(() => {
    if (onSetup) return;
    api<{ ready: boolean; doneRequired: number; totalRequired: number }>("/api/setup/wizard?quick=1", { silent: true })
      .then(setSetup)
      .catch(() => {});
  }, [onSetup]);

  const health: { tone: "success" | "warning" | "danger"; label: string; href: string } = !status
    ? { tone: "warning", label: "Kontrol ediliyor…", href: "/sistem" }
    : status.runningJobs > 0
      ? { tone: "warning", label: `${status.runningJobs} iş çalışıyor`, href: "/sistem" }
      : setup && !setup.ready
        ? { tone: "danger", label: `Kurulum: ${setup.totalRequired - setup.doneRequired} adım kaldı`, href: "/setup" }
        : { tone: "success", label: status.flowSession.status === "ready" ? "Hazır · Flow açık" : "Hazır", href: "/sistem" };

  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="Menüyü kapat"
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={onClose}
        />
      )}
      <aside
        className={cn(
          "rail-surface flex h-screen w-[232px] shrink-0 flex-col overflow-y-auto",
          // Geniş ekranda sabit kenar çubuğu; dar ekranda soldan açılan çekmece
          "fixed inset-y-0 left-0 z-50 transition-transform duration-200 lg:sticky lg:top-0 lg:bottom-auto lg:z-20 lg:translate-x-0",
          open ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        )}
      >
        <div className="flex h-14 items-center gap-2.5 px-4">
          <Link href="/" className="focus-ring flex min-w-0 flex-1 items-center gap-2.5 rounded-[8px]" aria-label="Tufanbeyli Video Stüdyosu — ana sayfa">
            <LogoMark className="h-8 w-8 shrink-0" />
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[14px] font-semibold text-foreground">Tufanbeyli</span>
              <span className="block truncate text-[11px] text-muted-2">Video Stüdyosu</span>
            </span>
          </Link>
          <span className="lg:hidden">
            <button
              type="button"
              aria-label="Menüyü kapat"
              onClick={onClose}
              className="focus-ring flex h-8 w-8 items-center justify-center rounded-[8px] text-muted hover:bg-surface-3"
            >
              <X className="h-4 w-4" />
            </button>
          </span>
        </div>

        <div className="px-3 pb-2 pt-1">
          <Link
            href="/anlatici/yeni"
            aria-current={onNewProject ? "page" : undefined}
            className="focus-ring brand-cta flex h-9 items-center justify-center gap-2 rounded-[8px] text-[13.5px] font-semibold"
          >
            <Plus className="h-4 w-4" />
            Yeni video
          </Link>
        </div>

        <nav className="flex-1 px-3 py-2">
          <div className="space-y-0.5">
            {MAIN.filter(shown).map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} />
            ))}
          </div>

          <div className="mt-5">
            <div className="flex items-center justify-between px-2.5 pb-1">
              <span className="section-label">Kanallar</span>
              <Link
                href="/kanallar"
                title="Kanalları yönet"
                aria-label="Kanalları yönet"
                className="focus-ring flex h-6 w-6 items-center justify-center rounded-[6px] text-muted-2 hover:bg-surface-3 hover:text-foreground"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="space-y-0.5">
              {(channels ?? []).map((c) => {
                const href = `/kanallar/${c.id}`;
                const active = isNavActive(pathname, href);
                return (
                  <Link
                    key={c.id}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "focus-ring flex h-8 items-center gap-2.5 rounded-[8px] px-2.5 text-[13px] rail-item",
                      active ? "rail-item-active font-semibold" : "font-medium"
                    )}
                  >
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                      <span className={cn("h-1.5 w-1.5 rounded-full", active ? "bg-primary" : "bg-muted-2")} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    <span className="text-[11px] tabular-nums text-muted-2">{c.projectCount}</span>
                  </Link>
                );
              })}
              {channels && channels.length === 0 && (
                <Link href="/kanallar" className="focus-ring flex h-8 items-center gap-2.5 rounded-[8px] px-2.5 text-[13px] rail-item">
                  <Plus className="h-4 w-4" />
                  Kanal ekle
                </Link>
              )}
            </div>
          </div>
        </nav>

        <div className="border-t rail-divider px-3 py-2">
          <div className="space-y-0.5">
            {BOTTOM.map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} />
            ))}
            <button
              type="button"
              onClick={toggleMore}
              aria-expanded={moreOpen || inMore}
              className="focus-ring flex h-9 w-full items-center gap-2.5 rounded-[8px] px-2.5 text-[13.5px] font-medium rail-item"
            >
              <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", !(moreOpen || inMore) && "-rotate-90")} />
              Daha fazla
            </button>
            {(moreOpen || inMore) && (
              <div className="space-y-0.5 pl-3">
                {MORE.filter(shown).map((item) => (
                  <NavLink key={item.href} item={item} pathname={pathname} />
                ))}
              </div>
            )}
          </div>
          <Link
            href={health.href}
            className="focus-ring mt-2 flex items-center gap-2 rounded-[8px] px-2.5 py-2 text-[12px] text-muted hover:bg-surface-3"
          >
            <span
              className={cn(
                "h-2 w-2 shrink-0 rounded-full",
                health.tone === "success" && "bg-success",
                health.tone === "warning" && "bg-warning pulse-dot",
                health.tone === "danger" && "bg-danger"
              )}
            />
            <span className="truncate">{health.label}</span>
          </Link>
        </div>
      </aside>
    </>
  );
}
