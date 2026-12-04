/**
 * Kanal kurulumunu YouTube kanalina gondermek (saf kurallar; ag isi server/services/youtube-channel.ts).
 *
 * YouTube Data API v3 ile gonderilebilenler: kanal aciklamasi, anahtar kelimeler, ulke, varsayilan dil
 * (channels.update brandingSettings), "cocuklara ozel degil" (channels.update status), banner
 * (channelBanners.insert + bannerExternalUrl), video filigrani (watermarks.set) ve oynatma listeleri (playlists.insert).
 * API'de OLMAYANLAR: profil fotografi (logo), kanal adi, kullanici adi (handle), yukleme varsayilanlari, engellenen
 * kelimeler. Bunlar Studio'dan elle yapilir; panel Studio baglantisini ve dosyayi verir.
 *
 * Kayit: data/kanallar/<kanalId>/youtube-ayarlari.json  { settings, sync }
 */

import type { ChannelProfile } from "@/lib/channel-setup";

/** Kanal duzenleme izni (channels.update, watermarks.set, playlists.insert). youtube.upload bunlara yetmez. */
export const YOUTUBE_MANAGE_SCOPE = "https://www.googleapis.com/auth/youtube.force-ssl";
/** Ayni isi goren genis kapsam: verilmisse yeterli sayilir. */
const MANAGE_SCOPES = [YOUTUBE_MANAGE_SCOPE, "https://www.googleapis.com/auth/youtube"];

export const YOUTUBE_LIMITS = {
  descriptionChars: 1000,
  keywordsChars: 500,
  playlistTitleChars: 150,
  playlistDescriptionChars: 5000,
  /** Banner: en az 2048x1152, 16:9, en cok 6 MB */
  bannerMinWidth: 2048,
  bannerMinHeight: 1152,
  bannerMaxBytes: 6 * 1024 * 1024,
  /** Filigran: 150x150 onerilir, en cok 1 MB */
  watermarkSize: 150,
  watermarkMaxBytes: 1024 * 1024,
} as const;

export const WATERMARK_TIMINGS = ["end", "whole", "off"] as const;
export type WatermarkTiming = (typeof WATERMARK_TIMINGS)[number];
export const WATERMARK_TIMING_LABEL: Record<WatermarkTiming, string> = {
  end: "Videonun sonunda (son 15 sn)",
  whole: "Videonun tamamında",
  off: "Gönderme",
};

export interface ChannelPlaylistSpec {
  title: string;
  description: string;
}

export interface ChannelYoutubeSettings {
  /** Kanal aciklamasi (Studio › Ozellestirme › Temel bilgiler); bos ise gonderilmez */
  description: string;
  /** Anahtar kelimeler: virgullu ya da YouTube bicimi ("cok kelimeli" tek) */
  keywords: string;
  /** Kanal ulkesi (ISO 3166-1 alpha-2, "TR"); bos ise gonderilmez */
  country: string;
  watermarkTiming: WatermarkTiming;
  /** Kanalda yoksa acilacak oynatma listeleri (ada gore eslesir, var olana dokunulmaz) */
  playlists: ChannelPlaylistSpec[];
}

export const CHANNEL_SYNC_PARTS = ["details", "banner", "watermark", "playlists"] as const;
export type ChannelSyncPart = (typeof CHANNEL_SYNC_PARTS)[number];
export const CHANNEL_SYNC_PART_LABEL: Record<ChannelSyncPart, string> = {
  details: "Açıklama, anahtar kelimeler, ülke, dil",
  banner: "Banner",
  watermark: "Video filigranı",
  playlists: "Oynatma listeleri",
};

export interface ChannelSyncPartResult {
  ok: boolean;
  message: string;
  at: string;
}

export interface ChannelSyncRecord {
  /** Gonderimin yapildigi YouTube kanali (baska kanala gecildiyse eski sonuclar gosterilmez) */
  youtubeChannelId?: string;
  parts: Partial<Record<ChannelSyncPart, ChannelSyncPartResult>>;
  /** Oynatma listesi adi → YouTube liste kimligi */
  playlistIds: Record<string, string>;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").slice(0, max) : "");

export function normalizeCountry(v: unknown): string {
  const c = typeof v === "string" ? v.trim().toUpperCase() : "";
  return /^[A-Z]{2}$/.test(c) ? c : "";
}

export function parseChannelYoutubeSettings(raw: unknown, fallback: ChannelYoutubeSettings): ChannelYoutubeSettings {
  if (!raw || typeof raw !== "object") return fallback;
  const r = raw as Record<string, unknown>;
  const playlists = Array.isArray(r.playlists)
    ? r.playlists
        .map((p) => (p && typeof p === "object" ? (p as Record<string, unknown>) : {}))
        .map((p) => ({
          title: text(p.title, YOUTUBE_LIMITS.playlistTitleChars).replace(/\s+/g, " ").trim(),
          description: text(p.description, YOUTUBE_LIMITS.playlistDescriptionChars).trim(),
        }))
        .filter((p) => p.title)
        .slice(0, 25)
    : fallback.playlists;
  return {
    description: typeof r.description === "string" ? text(r.description, YOUTUBE_LIMITS.descriptionChars).trim() : fallback.description,
    keywords: typeof r.keywords === "string" ? text(r.keywords, 2000).trim() : fallback.keywords,
    country: r.country === undefined ? fallback.country : normalizeCountry(r.country),
    watermarkTiming: WATERMARK_TIMINGS.includes(r.watermarkTiming as WatermarkTiming) ? (r.watermarkTiming as WatermarkTiming) : fallback.watermarkTiming,
    playlists,
  };
}

export function parseChannelSyncRecord(raw: unknown): ChannelSyncRecord {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const parts: ChannelSyncRecord["parts"] = {};
  const rawParts = (r.parts && typeof r.parts === "object" ? r.parts : {}) as Record<string, Record<string, unknown>>;
  for (const key of CHANNEL_SYNC_PARTS) {
    const p = rawParts[key];
    if (p && typeof p === "object" && typeof p.at === "string") {
      parts[key] = { ok: p.ok === true, message: text(p.message, 500), at: p.at };
    }
  }
  const playlistIds: Record<string, string> = {};
  const rawIds = (r.playlistIds && typeof r.playlistIds === "object" ? r.playlistIds : {}) as Record<string, unknown>;
  for (const [title, id] of Object.entries(rawIds)) if (typeof id === "string" && /^[\w-]{10,64}$/.test(id)) playlistIds[title] = id;
  return {
    youtubeChannelId: typeof r.youtubeChannelId === "string" ? r.youtubeChannelId : undefined,
    parts,
    playlistIds,
  };
}

/** Ayar dosyasi yokken: kanal profilinden taslak (tanitim cumlesi + konu, temel etiketler). */
export function draftChannelYoutubeSettings(
  channelName: string,
  profile: Pick<ChannelProfile, "channelTagline" | "topic" | "baseTags" | "language">,
  hasWatermark: boolean
): ChannelYoutubeSettings {
  const tagline = profile.channelTagline.replace(/\{kanal\}/gi, channelName).trim();
  const description = [tagline, profile.topic.trim()].filter(Boolean).join("\n\n").slice(0, YOUTUBE_LIMITS.descriptionChars);
  return {
    description,
    keywords: profile.baseTags,
    country: profile.language === "tr" ? "TR" : "",
    watermarkTiming: hasWatermark ? "end" : "off",
    playlists: [],
  };
}

/**
 * Anahtar kelimeleri YouTube bicimine cevirir: bosluklu ifadeler tirnakli, tekrarlar atilir,
 * toplam 500 karakteri asan sondakiler dusurulur. Girdi virgullu liste ya da YouTube bicimi olabilir.
 */
export function formatChannelKeywords(input: string): string {
  const terms: string[] = [];
  const src = input.replace(/[\r\n]+/g, ",");
  if (src.includes(",")) {
    for (const part of src.split(",")) terms.push(part);
  } else {
    const re = /"([^"]*)"|(\S+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) terms.push(m[1] ?? m[2] ?? "");
  }
  const seen = new Set<string>();
  const out: string[] = [];
  let length = 0;
  for (const raw of terms) {
    const term = raw.replace(/["<>]/g, "").replace(/\s+/g, " ").trim();
    if (!term) continue;
    const key = term.toLocaleLowerCase("tr-TR");
    if (seen.has(key)) continue;
    const token = /\s/.test(term) ? `"${term}"` : term;
    const next = length + (out.length ? 1 : 0) + token.length;
    if (next > YOUTUBE_LIMITS.keywordsChars) break;
    seen.add(key);
    out.push(token);
    length = next;
  }
  return out.join(" ");
}

type Branding = {
  channel?: Record<string, unknown>;
  image?: Record<string, unknown>;
  watch?: Record<string, unknown>;
  [k: string]: unknown;
};

/**
 * channels.update brandingSettings'i TAMAMEN yazar (gonderilmeyen alan silinir): mevcut ayarlar
 * korunur, yalniz dolu olanlar degisir. Banner adresi verilirse image.bannerExternalUrl olur.
 */
export function mergeBrandingSettings(
  current: Branding | null | undefined,
  settings: Pick<ChannelYoutubeSettings, "description" | "keywords" | "country">,
  language: string,
  bannerUrl?: string | null
): Branding {
  const base: Branding = current && typeof current === "object" ? { ...current } : {};
  const channel: Record<string, unknown> = { ...(base.channel ?? {}) };
  if (settings.description.trim()) channel.description = settings.description.trim().slice(0, YOUTUBE_LIMITS.descriptionChars);
  const keywords = formatChannelKeywords(settings.keywords);
  if (keywords) channel.keywords = keywords;
  const country = normalizeCountry(settings.country);
  if (country) channel.country = country;
  if (/^[a-z]{2}$/.test(language)) channel.defaultLanguage = language;
  const out: Branding = { ...base, channel };
  if (bannerUrl) out.image = { ...(base.image ?? {}), bannerExternalUrl: bannerUrl };
  return out;
}

/** watermarks.set gövdesi. "end": Studio'daki "Videonun sonunda" (son 15 sn). */
export function watermarkMetadata(timing: Exclude<WatermarkTiming, "off">) {
  return {
    timing:
      timing === "end"
        ? { type: "offsetFromEnd", offsetMs: "15000", durationMs: "15000" }
        : { type: "offsetFromStart", offsetMs: "0" },
    position: { type: "corner", cornerPosition: "topRight" },
  };
}

/** Kanalda adi olmayan listeler acilir (buyuk/kucuk harf ve bosluk farki sayilmaz). */
export function playlistsToCreate(existingTitles: ReadonlyArray<string>, wanted: ReadonlyArray<ChannelPlaylistSpec>): ChannelPlaylistSpec[] {
  const key = (t: string) => t.replace(/\s+/g, " ").trim().toLocaleLowerCase("tr-TR");
  const have = new Set(existingTitles.map(key));
  const out: ChannelPlaylistSpec[] = [];
  for (const p of wanted) {
    if (have.has(key(p.title))) continue;
    have.add(key(p.title));
    out.push(p);
  }
  return out;
}

/** Verilen izinler kanal duzenlemeye yetiyor mu. null: bilinmiyor. */
export function hasChannelManageScope(scope: string | null | undefined): boolean | null {
  if (!scope) return null;
  const granted = scope.split(/\s+/);
  return MANAGE_SCOPES.some((s) => granted.includes(s));
}

/** Studio sayfalari (API'nin yapamadiklari icin). */
export function youtubeStudioLinks(youtubeChannelId: string | null | undefined) {
  const base = youtubeChannelId ? `https://studio.youtube.com/channel/${youtubeChannelId}` : "https://studio.youtube.com";
  return {
    branding: youtubeChannelId ? `${base}/editing/images` : base,
    details: youtubeChannelId ? `${base}/editing/details` : base,
    channel: youtubeChannelId ? `https://www.youtube.com/channel/${youtubeChannelId}` : "https://www.youtube.com",
  };
}

/** Google hata govdesinden Turkce, eyleme donuk mesaj. */
export function explainYoutubeError(status: number, body: unknown): string {
  const err = (body && typeof body === "object" ? (body as { error?: unknown }).error : null) as
    | { message?: string; errors?: Array<{ reason?: string; message?: string }>; details?: Array<{ reason?: string }> }
    | string
    | null;
  const reasons =
    err && typeof err === "object"
      ? [...(err.errors ?? []).map((e) => e.reason ?? ""), ...(err.details ?? []).map((d) => d.reason ?? "")]
      : [];
  const raw = err && typeof err === "object" ? err.message || "" : typeof err === "string" ? err : "";
  if (reasons.some((r) => /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(r)) || /insufficient.*scope/i.test(raw)) {
    return "Bu bağlantının kanal düzenleme izni yok. Kartta 'Yeniden bağla' ile izni ver (yalnız ilk kez).";
  }
  if (reasons.includes("quotaExceeded") || reasons.includes("dailyLimitExceeded")) return "Günlük YouTube kotası doldu; yarın yeniden dene.";
  if (reasons.includes("bannerAlbumFull")) return "Kanalın banner albümü dolu: Studio'dan eski bannerları silip yeniden dene.";
  if (reasons.some((r) => /mediaBodyRequired|imageFormatUnsupported|bannerImage/i.test(r))) return `Görsel kabul edilmedi: ${raw || status}`;
  if (reasons.includes("youtubeSignupRequired")) return "Bu Google hesabında YouTube kanalı yok.";
  if (status === 401) return "YouTube oturumu geçersiz; kanalı yeniden bağla.";
  return `YouTube hatası (${status})${raw ? `: ${raw.slice(0, 240)}` : ""}`;
}
