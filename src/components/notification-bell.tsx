"use client";

import * as React from "react";
import { toast } from "sonner";
import { Bell, CheckCheck, Copy, ExternalLink } from "lucide-react";
import { api, postJson } from "@/lib/client-api";
import { cn } from "@/lib/utils";

interface Bildirim {
  id: string;
  at: string;
  platform: "youtube" | "instagram" | "tiktok" | "panel";
  level: "info" | "action" | "error";
  title: string;
  detail?: string;
  actions?: Array<{ label: string; href?: string; copy?: string }>;
  read: boolean;
}

const RENK: Record<Bildirim["platform"], string> = { youtube: "bg-red-500", instagram: "bg-pink-500", tiktok: "bg-cyan-500", panel: "bg-teal-600" };
const AD: Record<Bildirim["platform"], string> = { youtube: "YouTube", instagram: "Instagram", tiktok: "TikTok", panel: "Panel" };

/**
 * Üst çubuk zili (24.10.2026): gönderim bildirimleri (`/api/notifications`), 30 sn'de bir yoklar. Yapılacak iş isteyenler (TikTok
 * taslağı) ve hatalar vurgulu; kısayollar (aç / açıklamayı kopyala). Yeni bildirim masaüstü uygulamasında Windows bildirimi olarak da çıkar.
 */
export function NotificationBell() {
  const [items, setItems] = React.useState<Bildirim[]>([]);
  const [unread, setUnread] = React.useState(0);
  const [open, setOpen] = React.useState(false);
  const seen = React.useRef<Set<string> | null>(null);
  const box = React.useRef<HTMLDivElement>(null);

  const load = React.useCallback(async () => {
    const r = await api<{ items: Bildirim[]; unread: number }>("/api/notifications?limit=40", { silent: true }).catch(() => null);
    if (!r) return;
    // İlk yüklemeden sonra gelen okunmamışlar için sistem bildirimi
    if (seen.current && typeof Notification !== "undefined") {
      for (const n of r.items.filter((x) => !x.read && !seen.current!.has(x.id)).slice(0, 3)) {
        try {
          if (Notification.permission === "granted") new Notification(`${AD[n.platform]} · ${n.title}`, { body: n.detail ?? "" });
          else if (Notification.permission === "default") void Notification.requestPermission();
        } catch {
          /* tarayıcı izin vermiyorsa sessiz */
        }
      }
    }
    seen.current = new Set(r.items.map((x) => x.id));
    setItems(r.items);
    setUnread(r.unread);
  }, []);

  React.useEffect(() => {
    void load();
    // 04.11 hız: 2 dk'da bir, yalnız sekme görünürken
    const t = setInterval(() => {
      if (document.visibilityState !== "hidden") void load();
    }, 120_000);
    return () => clearInterval(t);
  }, [load]);

  React.useEffect(() => {
    if (!open) return;
    const kapat = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", kapat);
    return () => document.removeEventListener("mousedown", kapat);
  }, [open]);

  async function okundu(ids?: string[]) {
    const r = await postJson<{ items: Bildirim[]; unread: number }>("/api/notifications", ids ? { ids } : {}, { silent: true }).catch(() => null);
    if (r) {
      setItems(r.items);
      setUnread(r.unread);
    }
  }

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="focus-ring icon-tile icon-tile-neutral relative h-9 w-9 rounded-[11px] hover:text-primary-strong"
        title="Bildirimler"
        aria-label={`Bildirimler${unread ? ` (${unread} okunmamış)` : ""}`}
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-danger px-1 text-center text-[10.5px] font-bold leading-[18px] text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-50 w-[min(92vw,400px)] overflow-hidden rounded-[14px] border border-border bg-surface shadow-xl">
          <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
            <span className="text-[13px] font-semibold">Bildirimler</span>
            {unread > 0 && (
              <button type="button" className="inline-flex items-center gap-1 text-[11.5px] text-primary-strong hover:underline" onClick={() => void okundu()}>
                <CheckCheck className="h-3.5 w-3.5" /> Tümü okundu
              </button>
            )}
          </div>
          <div className="max-h-[70vh] overflow-y-auto">
            {items.length === 0 && <p className="px-3.5 py-6 text-center text-[12px] text-muted">Henüz bildirim yok.</p>}
            {items.map((n) => (
              <div
                key={n.id}
                className={cn(
                  "border-b border-border px-3.5 py-2.5 last:border-0",
                  !n.read && "bg-primary-soft/40",
                  n.level === "action" && !n.read && "bg-warning-soft",
                  n.level === "error" && "bg-danger/5"
                )}
                onMouseEnter={() => !n.read && void okundu([n.id])}
              >
                <div className="flex items-start gap-2">
                  <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", RENK[n.platform])} title={AD[n.platform]} />
                  <div className="min-w-0 flex-1">
                    <div className={cn("text-[12.5px] font-semibold leading-snug", n.level === "error" && "text-danger")}>{n.title}</div>
                    {n.detail && <div className="mt-0.5 text-[11.5px] leading-snug text-muted">{n.detail}</div>}
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="text-[10.5px] text-muted-2">
                        {AD[n.platform]} · {new Date(n.at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}
                      </span>
                      {n.actions?.map((a) =>
                        a.href ? (
                          <a key={a.label} href={a.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11.5px] font-medium text-primary-strong hover:underline">
                            <ExternalLink className="h-3 w-3" /> {a.label}
                          </a>
                        ) : a.copy ? (
                          <button
                            key={a.label}
                            type="button"
                            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-primary-strong hover:underline"
                            onClick={() => void navigator.clipboard.writeText(a.copy!).then(() => toast.success("Kopyalandı"), () => toast.error("Kopyalanamadı"))}
                          >
                            <Copy className="h-3 w-3" /> {a.label}
                          </button>
                        ) : null
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
