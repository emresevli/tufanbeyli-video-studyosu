import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { HttpError } from "@/server/lib/api";
import { logger } from "@/server/lib/logger";
import { channelDir, readChannelProfile } from "@/server/services/channel-setup";
import { refreshYoutubeAccountScope, youtubeAccountInfo, youtubeRequest, type YoutubeAccountInfo } from "@/server/services/youtube";
import {
  CHANNEL_SYNC_PARTS,
  YOUTUBE_LIMITS,
  draftChannelYoutubeSettings,
  formatChannelKeywords,
  mergeBrandingSettings,
  parseChannelSyncRecord,
  parseChannelYoutubeSettings,
  playlistsToCreate,
  watermarkMetadata,
  youtubeStudioLinks,
  type ChannelSyncPart,
  type ChannelSyncPartResult,
  type ChannelSyncRecord,
  type ChannelYoutubeSettings,
} from "@/lib/youtube-channel-branding";

/**
 * Kanal kurulumunu bagli YouTube kanalina gonderir: aciklama/anahtar kelime/ulke/dil, banner, filigran,
 * oynatma listeleri. Profil fotografi API'de yok (Studio'dan elle). Ayar ve son sonuc:
 * data/kanallar/<kanalId>/youtube-ayarlari.json. Kota: her parca ~50 birim (gunluk 10.000).
 */

const SETTINGS_FILE = "youtube-ayarlari.json";
const API = "https://www.googleapis.com/youtube/v3";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3";

interface StoredFile {
  settings?: unknown;
  sync?: unknown;
}

function readStored(channelId: string): StoredFile | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(channelDir(channelId), SETTINGS_FILE), "utf8")) as StoredFile;
  } catch {
    return null;
  }
}

function writeStored(channelId: string, next: { settings: ChannelYoutubeSettings; sync: ChannelSyncRecord }): void {
  fs.writeFileSync(path.join(channelDir(channelId), SETTINGS_FILE), `${JSON.stringify(next, null, 2)}\n`, "utf8");
}

function assetFile(channelId: string, name: "banner.png" | "logo.png" | "filigran.png"): string | null {
  const file = path.join(channelDir(channelId), name);
  return fs.existsSync(file) ? file : null;
}

function load(channelId: string, channelName: string) {
  const profile = readChannelProfile(channelId);
  const draft = draftChannelYoutubeSettings(channelName, profile, Boolean(assetFile(channelId, "filigran.png")));
  const stored = readStored(channelId);
  return {
    profile,
    saved: Boolean(stored?.settings),
    settings: parseChannelYoutubeSettings(stored?.settings, draft),
    sync: parseChannelSyncRecord(stored?.sync),
  };
}

async function describeImage(file: string | null) {
  if (!file) return null;
  const st = fs.statSync(file);
  const meta = await sharp(file)
    .metadata()
    .catch(() => null);
  return { bytes: st.size, width: meta?.width ?? 0, height: meta?.height ?? 0, mtimeMs: Math.round(st.mtimeMs) };
}

export async function channelYoutubeOverview(channelId: string, channelName: string) {
  const { settings, sync, saved, profile } = load(channelId, channelName);
  let account: YoutubeAccountInfo = youtubeAccountInfo(channelId);
  if (account.connected && account.canManage === null) account = await refreshYoutubeAccountScope(channelId);
  const [banner, logo, watermark] = await Promise.all([
    describeImage(assetFile(channelId, "banner.png")),
    describeImage(assetFile(channelId, "logo.png")),
    describeImage(assetFile(channelId, "filigran.png")),
  ]);
  // Baska bir YouTube kanalina gecildiyse eski sonuclar yaniltmasin
  const sameChannel = !sync.youtubeChannelId || sync.youtubeChannelId === account.channelId;
  return {
    account,
    settings,
    saved,
    language: profile.language,
    keywordsPreview: formatChannelKeywords(settings.keywords),
    assets: { banner, logo, watermark },
    sync: sameChannel ? sync : { parts: {}, playlistIds: {} },
    studio: youtubeStudioLinks(account.channelId),
    authUrl: `/api/youtube/auth?kanal=${encodeURIComponent(channelId)}`,
  };
}

export function saveChannelYoutubeSettings(channelId: string, channelName: string, patch: unknown): ChannelYoutubeSettings {
  const current = load(channelId, channelName);
  const settings = parseChannelYoutubeSettings(
    { ...current.settings, ...(patch && typeof patch === "object" ? patch : {}) },
    current.settings
  );
  writeStored(channelId, { settings, sync: current.sync });
  return settings;
}

// --- Parcalar ---

interface ChannelResource {
  id: string;
  brandingSettings?: Record<string, unknown>;
  status?: Record<string, unknown>;
}

async function myChannel(accountKey: string, expectedId: string | null): Promise<ChannelResource> {
  const body = await youtubeRequest<{ items?: ChannelResource[] }>(accountKey, `${API}/channels?part=brandingSettings,status&mine=true`);
  const item = body.items?.[0];
  if (!item) throw new Error("Bu Google hesabında YouTube kanalı bulunamadı.");
  // Ayni Google hesabinda baska marka kanali secildiyse yanlis kanala yazma
  if (expectedId && item.id !== expectedId) {
    throw new Error("Bağlantı farklı bir YouTube kanalını gösteriyor. Kanalı yeniden bağla ve doğru kanalı seç.");
  }
  return item;
}

/** Banner: 2560x1440 JPEG, 6 MB altina inene kadar kalite dusurulur. */
export async function prepareBanner(file: string): Promise<Buffer> {
  const meta = await sharp(file).metadata();
  if ((meta.width ?? 0) < YOUTUBE_LIMITS.bannerMinWidth || (meta.height ?? 0) < YOUTUBE_LIMITS.bannerMinHeight) {
    throw new Error(`Banner en az ${YOUTUBE_LIMITS.bannerMinWidth}x${YOUTUBE_LIMITS.bannerMinHeight} olmalı (şu an ${meta.width}x${meta.height}).`);
  }
  for (const quality of [92, 86, 80, 72, 64]) {
    const out = await sharp(file)
      .resize(2560, 1440, { fit: "cover", position: "centre" })
      .flatten({ background: "#000000" })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    if (out.length <= YOUTUBE_LIMITS.bannerMaxBytes) return out;
  }
  throw new Error("Banner 6 MB altına indirilemedi.");
}

/** Filigran: saydamligi korunan 150x150 PNG, 1 MB alti. */
export async function prepareWatermark(file: string): Promise<Buffer> {
  const size = YOUTUBE_LIMITS.watermarkSize;
  const out = await sharp(file)
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  if (out.length > YOUTUBE_LIMITS.watermarkMaxBytes) throw new Error("Filigran 1 MB'den büyük.");
  return out;
}

async function sendDetailsAndBanner(
  accountKey: string,
  account: YoutubeAccountInfo,
  settings: ChannelYoutubeSettings,
  language: string,
  bannerFile: string | null,
  parts: ReadonlySet<ChannelSyncPart>
): Promise<Partial<Record<ChannelSyncPart, string>>> {
  const done: Partial<Record<ChannelSyncPart, string>> = {};
  let bannerUrl: string | null = null;
  if (parts.has("banner")) {
    if (!bannerFile) throw Object.assign(new Error("Kanal klasöründe banner.png yok."), { part: "banner" as const });
    const image = await prepareBanner(bannerFile);
    const res = await youtubeRequest<{ url?: string }>(accountKey, `${UPLOAD}/channelBanners/insert?uploadType=media`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: new Uint8Array(image),
    }).catch((err: Error) => {
      throw Object.assign(err, { part: "banner" as const });
    });
    if (!res.url) throw Object.assign(new Error("YouTube banner adresi döndürmedi."), { part: "banner" as const });
    bannerUrl = res.url;
  }
  const channel = await myChannel(accountKey, account.channelId);
  const branding = parts.has("details")
    ? mergeBrandingSettings(channel.brandingSettings, settings, language, bannerUrl)
    : mergeBrandingSettings(channel.brandingSettings, { description: "", keywords: "", country: "" }, "", bannerUrl);
  await youtubeRequest(accountKey, `${API}/channels?part=brandingSettings`, {
    method: "PUT",
    json: { id: channel.id, brandingSettings: branding },
  });
  if (bannerUrl) done.banner = "Banner yüklendi (YouTube'da görünmesi birkaç dakika sürebilir).";
  if (parts.has("details")) {
    const sent = [
      settings.description.trim() ? "açıklama" : "",
      formatChannelKeywords(settings.keywords) ? "anahtar kelimeler" : "",
      settings.country ? `ülke ${settings.country}` : "",
      `dil ${language}`,
    ].filter(Boolean);
    let note = "";
    // "Cocuklara ozel degil": yukleme varsayilaniyla ayni. Hata verirse digerleri yine yazildi.
    if (channel.status?.selfDeclaredMadeForKids !== false) {
      try {
        await youtubeRequest(accountKey, `${API}/channels?part=status`, {
          method: "PUT",
          json: { id: channel.id, status: { selfDeclaredMadeForKids: false } },
        });
        sent.push("çocuklara özel değil");
      } catch (err) {
        note = ` Kitle ayarı yazılamadı: ${err instanceof Error ? err.message : String(err)}`;
      }
    }
    done.details = `Gönderildi: ${sent.join(", ")}.${note}`;
  }
  return done;
}

async function sendWatermark(accountKey: string, account: YoutubeAccountInfo, settings: ChannelYoutubeSettings, file: string | null): Promise<string> {
  if (settings.watermarkTiming === "off") return "Filigran gönderimi kapalı.";
  if (!file) throw new Error("Kanal klasöründe filigran.png yok.");
  if (!account.channelId) throw new Error("YouTube kanal kimliği bilinmiyor; kanalı yeniden bağla.");
  const image = await prepareWatermark(file);
  const boundary = `tvs${Date.now().toString(36)}`;
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(watermarkMetadata(settings.watermarkTiming))}\r\n` +
        `--${boundary}\r\nContent-Type: image/png\r\n\r\n`
    ),
    image,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  await youtubeRequest(accountKey, `${UPLOAD}/watermarks/set?uploadType=multipart&channelId=${encodeURIComponent(account.channelId)}`, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body: new Uint8Array(body),
  });
  return settings.watermarkTiming === "end" ? "Filigran yüklendi: videonun son 15 sn'si, sağ üst." : "Filigran yüklendi: videonun tamamı, sağ üst.";
}

async function sendPlaylists(
  accountKey: string,
  settings: ChannelYoutubeSettings,
  language: string,
  sync: ChannelSyncRecord
): Promise<string> {
  if (!settings.playlists.length) return "Listede oynatma listesi yok.";
  const existing: Array<{ id: string; title: string }> = [];
  let pageToken = "";
  for (let i = 0; i < 10; i++) {
    const body = await youtubeRequest<{ items?: Array<{ id: string; snippet?: { title?: string } }>; nextPageToken?: string }>(
      accountKey,
      `${API}/playlists?part=snippet&mine=true&maxResults=50${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`
    );
    for (const p of body.items ?? []) existing.push({ id: p.id, title: p.snippet?.title ?? "" });
    if (!body.nextPageToken) break;
    pageToken = body.nextPageToken;
  }
  for (const p of existing) {
    if (settings.playlists.some((w) => w.title.toLocaleLowerCase("tr-TR") === p.title.toLocaleLowerCase("tr-TR"))) sync.playlistIds[p.title] = p.id;
  }
  const created: string[] = [];
  for (const p of playlistsToCreate(
    existing.map((e) => e.title),
    settings.playlists
  )) {
    const res = await youtubeRequest<{ id?: string }>(accountKey, `${API}/playlists?part=snippet,status`, {
      method: "POST",
      json: {
        snippet: { title: p.title, description: p.description, ...(/^[a-z]{2}$/.test(language) ? { defaultLanguage: language } : {}) },
        status: { privacyStatus: "public" },
      },
    });
    if (res.id) sync.playlistIds[p.title] = res.id;
    created.push(p.title);
  }
  const kept = settings.playlists.length - created.length;
  return created.length
    ? `Açıldı: ${created.join(", ")}${kept ? ` · ${kept} tanesi zaten vardı` : ""}.`
    : `Hepsi zaten kanalda (${kept}).`;
}

export async function applyChannelToYoutube(
  channelId: string,
  channelName: string,
  requested: ReadonlyArray<ChannelSyncPart>
): Promise<Partial<Record<ChannelSyncPart, ChannelSyncPartResult>>> {
  const parts = new Set(requested.filter((p) => (CHANNEL_SYNC_PARTS as readonly string[]).includes(p)));
  if (!parts.size) throw new HttpError(400, "Gönderilecek bir şey seçilmedi");
  let account = youtubeAccountInfo(channelId);
  if (!account.connected) throw new HttpError(400, "Bu kanal YouTube'a bağlı değil. Önce 'YouTube'a bağla'.");
  if (account.canManage === null) account = await refreshYoutubeAccountScope(channelId);
  if (account.canManage === false) {
    throw new HttpError(400, "Bu bağlantı yalnız video yükleme izniyle kurulmuş. 'Yeniden bağla' ile kanal düzenleme iznini ver.");
  }
  const { settings, profile } = load(channelId, channelName);
  const stored = parseChannelSyncRecord(readStored(channelId)?.sync);
  const sync: ChannelSyncRecord =
    stored.youtubeChannelId && stored.youtubeChannelId !== account.channelId
      ? { youtubeChannelId: account.channelId ?? undefined, parts: {}, playlistIds: {} }
      : { ...stored, youtubeChannelId: account.channelId ?? undefined };
  const results: Partial<Record<ChannelSyncPart, ChannelSyncPartResult>> = {};
  const at = () => new Date().toISOString();
  const fail = (part: ChannelSyncPart, err: unknown) => {
    results[part] = { ok: false, message: err instanceof Error ? err.message : String(err), at: at() };
  };

  if (parts.has("details") || parts.has("banner")) {
    try {
      const done = await sendDetailsAndBanner(channelId, account, settings, profile.language, assetFile(channelId, "banner.png"), parts);
      for (const [part, message] of Object.entries(done) as Array<[ChannelSyncPart, string]>) results[part] = { ok: true, message, at: at() };
    } catch (err) {
      const only = (err as { part?: ChannelSyncPart }).part;
      if (only) {
        fail(only, err);
        // Banner olmadi; aciklama yine de gitsin
        if (parts.has("details")) {
          try {
            const done = await sendDetailsAndBanner(channelId, account, settings, profile.language, null, new Set<ChannelSyncPart>(["details"]));
            if (done.details) results.details = { ok: true, message: done.details, at: at() };
          } catch (err2) {
            fail("details", err2);
          }
        }
      } else {
        if (parts.has("details")) fail("details", err);
        if (parts.has("banner")) fail("banner", err);
      }
    }
  }
  if (parts.has("watermark")) {
    try {
      results.watermark = { ok: true, message: await sendWatermark(channelId, account, settings, assetFile(channelId, "filigran.png")), at: at() };
    } catch (err) {
      fail("watermark", err);
    }
  }
  if (parts.has("playlists")) {
    try {
      results.playlists = { ok: true, message: await sendPlaylists(channelId, settings, profile.language, sync), at: at() };
    } catch (err) {
      fail("playlists", err);
    }
  }

  sync.parts = { ...sync.parts, ...results };
  writeStored(channelId, { settings, sync });
  logger.info(
    `YouTube kanal gonderimi ${channelId}: ${Object.entries(results)
      .map(([k, v]) => `${k}=${v?.ok ? "tamam" : "hata"}`)
      .join(", ")}`
  );
  return results;
}
