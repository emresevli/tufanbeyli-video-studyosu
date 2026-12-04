import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { writeFileAtomic } from "@/server/lib/atomic-file";

/**
 * Panel bildirimleri (Emre, 24.10.2026: "nereye ne gönderi attı, TikTok'a taslak attım yayınla gibi kısayollu"). Her gönderim
 * (YouTube Shorts, Instagram Reels/hikâye, TikTok) ve hata buraya düşer; üst çubuktaki zil (`notification-bell.tsx`) gösterir,
 * masaüstü uygulamasında Windows bildirimi de çıkar. Kayıt data/bildirimler.json, son 300.
 */

export type NotificationPlatform = "youtube" | "instagram" | "tiktok" | "panel";
export interface NotificationAction {
  label: string;
  /** Yeni sekmede açılacak adres */
  href?: string;
  /** Panoya kopyalanacak metin */
  copy?: string;
}
export interface PanelNotification {
  id: string;
  at: string;
  platform: NotificationPlatform;
  level: "info" | "action" | "error";
  title: string;
  detail?: string;
  projectId?: string;
  actions?: NotificationAction[];
  read: boolean;
}

const file = () => process.env.TUFANBEYLI_BILDIRIM || path.join(process.cwd(), "data", "bildirimler.json");
const MAX = 300;

function read(): PanelNotification[] {
  try {
    return JSON.parse(fs.readFileSync(file(), "utf8")) as PanelNotification[];
  } catch {
    return [];
  }
}

function write(list: PanelNotification[]): void {
  writeFileAtomic(file(), JSON.stringify(list.slice(0, MAX), null, 1));
}

/** Yeni bildirim (en üste). Hata vermez: bildirim yazılamasa da gönderim akışı bozulmaz. */
export function notify(n: Omit<PanelNotification, "id" | "at" | "read">): PanelNotification | null {
  try {
    const item: PanelNotification = { ...n, id: crypto.randomBytes(6).toString("hex"), at: new Date().toISOString(), read: false };
    write([item, ...read()]);
    return item;
  } catch {
    return null;
  }
}

export function listNotifications(limit = 50): { items: PanelNotification[]; unread: number } {
  const all = read();
  return { items: all.slice(0, limit), unread: all.filter((n) => !n.read).length };
}

/** ids verilmezse hepsi okundu. */
export function markNotificationsRead(ids?: string[]): void {
  const set = ids ? new Set(ids) : null;
  write(read().map((n) => (!set || set.has(n.id) ? { ...n, read: true } : n)));
}
