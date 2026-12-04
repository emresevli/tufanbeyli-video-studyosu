/**
 * Takip sayfası saf kuralları (28.10.2026): kanal/hesap anlık görüntüleri, günlük kayıt birleştirme, gün farkları.
 * Ağ ve dosya işi yok; sunucu tarafı `src/server/services/tracking.ts`.
 */

export interface TrackedVideo {
  id: string;
  title: string;
  publishedAt: string | null;
  views: number;
  privacy: string | null;
  isShort: boolean;
}

export interface TrackedPost {
  id: string;
  caption: string;
  type: string;
  timestamp: string | null;
  likes: number;
  comments: number;
  permalink: string | null;
  views?: number;
}

export interface YoutubeTrack {
  title: string;
  handle?: string;
  subscribers: number;
  views: number;
  videos: number;
  recent: TrackedVideo[];
  error?: string;
}

export interface InstagramTrack {
  username: string;
  followers: number;
  mediaCount: number;
  recent: TrackedPost[];
  error?: string;
}

export interface ChannelTrack {
  channelId: string;
  name: string;
  youtube?: YoutubeTrack;
  instagram?: InstagramTrack;
}

/** Bir günün sayıları (kanal kimliği → ölçümler). */
export interface DaySnapshot {
  day: string;
  channels: Record<string, { yt?: { subs: number; views: number; videos: number }; ig?: { followers: number; media: number } }>;
}

export const HISTORY_KEEP_DAYS = 400;
export const SHORT_MAX_SECONDS = 180;

/** Europe/Istanbul takvim günü "YYYY-MM-DD". */
export function istanbulDay(ms: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function dayNumber(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
}

export function addDays(day: string, n: number): string {
  return new Date((dayNumber(day) + n) * 86_400_000).toISOString().slice(0, 10);
}

/** ISO 8601 süre (PT1M5S) → saniye; okunamazsa null. */
export function parseIsoDuration(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return null;
  const [, d, h, mi, s] = m;
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(mi ?? 0) * 60 + Number(s ?? 0);
}

export function isShortDuration(iso: string | null | undefined): boolean {
  const s = parseIsoDuration(iso);
  return s !== null && s <= SHORT_MAX_SECONDS;
}

/** Günlük kaydı birleştirir: aynı gün varsa kanal alanları üzerine yazılır, 400 günden eskiler atılır, gün sırasıyla döner. */
export function mergeDaySnapshot(history: DaySnapshot[], today: DaySnapshot): DaySnapshot[] {
  const oldest = addDays(today.day, -HISTORY_KEEP_DAYS);
  const out: DaySnapshot[] = [];
  let merged = false;
  for (const h of history) {
    if (h.day < oldest) continue;
    if (h.day === today.day) {
      out.push({ day: h.day, channels: { ...h.channels, ...today.channels } });
      merged = true;
    } else out.push(h);
  }
  if (!merged) out.push(today);
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/** Anlık görüntüden o günün kaydı; hatalı (error) hesaplar yazılmaz. */
export function snapshotFromChannels(day: string, channels: ChannelTrack[]): DaySnapshot {
  const rec: DaySnapshot["channels"] = {};
  for (const c of channels) {
    const e: DaySnapshot["channels"][string] = {};
    if (c.youtube && !c.youtube.error) e.yt = { subs: c.youtube.subscribers, views: c.youtube.views, videos: c.youtube.videos };
    if (c.instagram && !c.instagram.error) e.ig = { followers: c.instagram.followers, media: c.instagram.mediaCount };
    if (e.yt || e.ig) rec[c.channelId] = e;
  }
  return { day, channels: rec };
}

export const DELTA_SPANS = [1, 7, 28] as const;
export type DeltaSpan = (typeof DELTA_SPANS)[number];
export type DeltaSet = Record<DeltaSpan, number | null>;

/** `day - span` gününe en yakın ESKİ (o gün dahil) kayıt; yoksa null. */
export function baselineFor(history: DaySnapshot[], day: string, span: number): DaySnapshot | null {
  const target = addDays(day, -span);
  let best: DaySnapshot | null = null;
  for (const h of history) {
    if (h.day <= target && (!best || h.day > best.day)) best = h;
  }
  return best;
}

export function computeDeltas(
  history: DaySnapshot[],
  day: string,
  current: number | null | undefined,
  pick: (s: DaySnapshot) => number | undefined
): DeltaSet {
  const out: DeltaSet = { 1: null, 7: null, 28: null };
  if (typeof current !== "number") return out;
  for (const span of DELTA_SPANS) {
    const base = baselineFor(history, day, span);
    const v = base ? pick(base) : undefined;
    out[span] = typeof v === "number" ? current - v : null;
  }
  return out;
}

export interface ChannelDeltas {
  ytSubs: DeltaSet;
  ytViews: DeltaSet;
  ytVideos: DeltaSet;
  igFollowers: DeltaSet;
  igMedia: DeltaSet;
}

export function channelDeltas(history: DaySnapshot[], day: string, c: ChannelTrack): ChannelDeltas {
  const id = c.channelId;
  const yt = c.youtube && !c.youtube.error ? c.youtube : undefined;
  const ig = c.instagram && !c.instagram.error ? c.instagram : undefined;
  return {
    ytSubs: computeDeltas(history, day, yt?.subscribers, (s) => s.channels[id]?.yt?.subs),
    ytViews: computeDeltas(history, day, yt?.views, (s) => s.channels[id]?.yt?.views),
    ytVideos: computeDeltas(history, day, yt?.videos, (s) => s.channels[id]?.yt?.videos),
    igFollowers: computeDeltas(history, day, ig?.followers, (s) => s.channels[id]?.ig?.followers),
    igMedia: computeDeltas(history, day, ig?.mediaCount, (s) => s.channels[id]?.ig?.media),
  };
}

/** Kanalın abone çizgisi için son `days` gün: kayıt olan günler. */
export function subscriberSeries(history: DaySnapshot[], channelId: string, days = 28): Array<{ day: string; value: number }> {
  const last = history.length ? history[history.length - 1].day : null;
  if (!last) return [];
  const from = addDays(last, -days);
  const out: Array<{ day: string; value: number }> = [];
  for (const h of history) {
    const v = h.channels[channelId]?.yt?.subs;
    if (h.day >= from && typeof v === "number") out.push({ day: h.day, value: v });
  }
  return out;
}

/** Hesap toplamları ve toplam 7 günlük farklar (özet). Hiçbir kanalda fark yoksa null; olanlar toplanır. */
export function summarize(channels: ChannelTrack[], deltas: Record<string, ChannelDeltas>) {
  let ytSubs = 0;
  let igFollowers = 0;
  const sum = (pick: (d: ChannelDeltas) => number | null) => {
    let total = 0;
    let any = false;
    for (const c of channels) {
      const d = deltas[c.channelId];
      const v = d ? pick(d) : null;
      if (v !== null) {
        total += v;
        any = true;
      }
    }
    return any ? total : null;
  };
  for (const c of channels) {
    if (c.youtube && !c.youtube.error) ytSubs += c.youtube.subscribers;
    if (c.instagram && !c.instagram.error) igFollowers += c.instagram.followers;
  }
  return {
    ytSubs,
    igFollowers,
    ytSubs7: sum((d) => d.ytSubs[7]),
    ytViews7: sum((d) => d.ytViews[7]),
    igFollowers7: sum((d) => d.igFollowers[7]),
  };
}

/** Gösterim yardımcıları (Takip sayfası v2). */
const trNumber = new Intl.NumberFormat("tr-TR", { useGrouping: "always" });
export function formatCount(n: number): string {
  return trNumber.format(n);
}

/** Fark metni: "+3", "−2", sıfır "0", bilinmiyorsa "—". tone: up/down/flat/none. */
export function formatDelta(v: number | null | undefined): { text: string; tone: "up" | "down" | "flat" | "none" } {
  if (v === null || v === undefined) return { text: "—", tone: "none" };
  if (v === 0) return { text: "0", tone: "flat" };
  return { text: `${v > 0 ? "+" : "−"}${formatCount(Math.abs(v))}`, tone: v > 0 ? "up" : "down" };
}

/** "Emre Tufanbeyli EN" → { base: "Emre Tufanbeyli", lang: "EN" }; son ek dil değilse lang boş. */
export function splitChannelName(name: string): { base: string; lang: string | null } {
  const m = /^(.*\S)\s+(EN|TR)$/.exec(name.trim());
  return m ? { base: m[1], lang: m[2] } : { base: name.trim(), lang: null };
}

/** Ham (çoğu İngilizce) hata metnini sade Türkçe uyarıya çevirir. */
export function friendlyTrackError(platform: "youtube" | "instagram", raw: string | undefined): string {
  const r = (raw ?? "").toLowerCase();
  const expired = /token|expired|session|oauth|permission|invalid|unauthor|401|403|190/.test(r);
  if (platform === "instagram") return expired ? "Instagram bağlantısı koptu — Ayarlar › Instagram·TikTok" : "Instagram sayıları alınamadı — Ayarlar › Instagram·TikTok";
  return expired ? "YouTube bağlantısı koptu — kanal sayfasından yeniden bağla" : "YouTube sayıları alınamadı";
}
