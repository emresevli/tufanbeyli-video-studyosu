import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import { decryptSecret, encryptSecret } from "@/server/lib/crypto";
import { DEFAULT_ACCOUNT, isValidAccountKey, resolveAccountKey, type YoutubeAccountSummary } from "@/lib/youtube-accounts";
import { YOUTUBE_ANALYTICS_MONETARY_SCOPE, YOUTUBE_ANALYTICS_SCOPE, hasAnalyticsScope } from "@/lib/youtube-analytics";
import { YOUTUBE_MANAGE_SCOPE, explainYoutubeError, hasChannelManageScope } from "@/lib/youtube-channel-branding";

/**
 * YouTube Data API v3: OAuth (kullanicinin kendi Google Cloud "OAuth istemcisi") + devam ettirilebilir yukleme.
 * Bilgiler data/youtube.json'da durur (yerel; panel disina cikmaz). Kota: yukleme 1600 birim, gunluk 10.000.
 */

const CONFIG = path.join(process.cwd(), "data", "youtube.json");
// 22.10.2026: kanal duzenleme (banner, aciklama, filigran, oynatma listesi) icin force-ssl eklendi; eski baglantilar yeniden baglanmali.
const SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly", YOUTUBE_MANAGE_SCOPE, YOUTUBE_ANALYTICS_SCOPE, YOUTUBE_ANALYTICS_MONETARY_SCOPE];
// 28.10.2026: yt-analytics.readonly eklendi (Takip › kanal sekmeleri); eski baglantilar yeniden baglanmali.

/** Bir YouTube kanalinin baglantisi (anahtar: panel kanal kimligi ya da "default"). */
interface YoutubeAccount {
  refreshToken?: string;
  channelTitle?: string;
  channelId?: string;
  accessToken?: string;
  accessExpiresAt?: number;
  connectedAt?: string;
  /** Google'in verdigi izinler (bosluklu); eski baglantilarda yok */
  scope?: string;
}

interface YoutubeConfig {
  clientId?: string;
  clientSecret?: string;
  /** 21.10.2026: birden cok kanal. Eski tek baglanti (ust duzey refreshToken...) "default" olarak okunur. */
  accounts?: Record<string, YoutubeAccount>;
}

/** Dosyada istemci gizli anahtari ve yenileme/erisim anahtarlari sifreli durur (config/.local-encryption-key). */
const ACCOUNT_SECRETS = ["refreshToken", "accessToken"] as const;

function decryptMaybe(v: unknown): string | undefined {
  if (typeof v !== "string" || !v) return undefined;
  try {
    return decryptSecret(v);
  } catch {
    return undefined;
  }
}

function readConfig(): YoutubeConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG, "utf8")) as Record<string, unknown>;
    const enc = raw.enc === true;
    const secret = (v: unknown) => (enc ? decryptMaybe(v) : typeof v === "string" ? v : undefined);
    const accounts: Record<string, YoutubeAccount> = {};
    const rawAccounts = (raw.accounts && typeof raw.accounts === "object" ? raw.accounts : {}) as Record<string, Record<string, unknown>>;
    for (const [key, a] of Object.entries(rawAccounts)) {
      if (!isValidAccountKey(key) || !a || typeof a !== "object") continue;
      accounts[key] = {
        refreshToken: secret(a.refreshToken),
        accessToken: secret(a.accessToken),
        accessExpiresAt: typeof a.accessExpiresAt === "number" ? a.accessExpiresAt : undefined,
        channelTitle: typeof a.channelTitle === "string" ? a.channelTitle : undefined,
        channelId: typeof a.channelId === "string" ? a.channelId : undefined,
        connectedAt: typeof a.connectedAt === "string" ? a.connectedAt : undefined,
        scope: typeof a.scope === "string" ? a.scope : undefined,
      };
    }
    // Eski bicim: tek baglanti ust duzeyde
    const legacyRefresh = secret(raw.refreshToken);
    if (legacyRefresh && !accounts[DEFAULT_ACCOUNT]) {
      accounts[DEFAULT_ACCOUNT] = {
        refreshToken: legacyRefresh,
        accessToken: secret(raw.accessToken),
        accessExpiresAt: typeof raw.accessExpiresAt === "number" ? raw.accessExpiresAt : undefined,
        channelTitle: typeof raw.channelTitle === "string" ? raw.channelTitle : undefined,
        channelId: typeof raw.channelId === "string" ? raw.channelId : undefined,
      };
    }
    return {
      clientId: typeof raw.clientId === "string" ? raw.clientId : undefined,
      clientSecret: secret(raw.clientSecret),
      accounts,
    };
  } catch {
    return { accounts: {} };
  }
}

function writeConfig(next: YoutubeConfig): void {
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  const accounts: Record<string, Record<string, unknown>> = {};
  for (const [key, a] of Object.entries(next.accounts ?? {})) {
    const out: Record<string, unknown> = { ...a };
    for (const k of ACCOUNT_SECRETS) {
      const v = a[k];
      if (typeof v === "string" && v) out[k] = encryptSecret(v);
      else delete out[k];
    }
    accounts[key] = out;
  }
  const out = {
    enc: true,
    clientId: next.clientId,
    clientSecret: next.clientSecret ? encryptSecret(next.clientSecret) : undefined,
    accounts,
  };
  fs.writeFileSync(CONFIG, JSON.stringify(out, null, 2), { encoding: "utf8", mode: 0o600 });
}

function connectedKeys(c: YoutubeConfig): string[] {
  return Object.entries(c.accounts ?? {})
    .filter(([, a]) => Boolean(a.refreshToken))
    .map(([k]) => k);
}

function updateAccount(key: string, patch: Partial<YoutubeAccount> | null): void {
  const c = readConfig();
  const accounts = { ...(c.accounts ?? {}) };
  if (patch === null) delete accounts[key];
  else accounts[key] = { ...(accounts[key] ?? {}), ...patch };
  writeConfig({ ...c, accounts });
}

/** Sabit yonlendirme adresi (Host basligindan uretilmez): Google Cloud'a bu yazilir. */
export function youtubeRedirectUri(_origin?: string): string {
  return `http://localhost:${process.env.PORT || "3333"}/api/youtube/callback`;
}

/** OAuth "state": izin akisini bu panel mi baslatti (baskasinin hesabini baglatma engeli). */
const STATE_FILE = path.join(process.cwd(), "data", "youtube-state.json");

function newState(accountKey: string): string {
  const state = crypto.randomBytes(24).toString("base64url");
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify({ state, exp: Date.now() + 15 * 60_000, key: accountKey }), { encoding: "utf8", mode: 0o600 });
  return state;
}

/** Dogruysa izin akisinin hangi panel kanali icin baslatildigini doner; degilse null. */
export function consumeState(state: string | null): string | null {
  try {
    const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as { state: string; exp: number; key?: string };
    fs.rmSync(STATE_FILE, { force: true });
    if (!state || saved.exp < Date.now()) return null;
    const a = Buffer.from(state);
    const b = Buffer.from(saved.state);
    if (!(a.length === b.length && crypto.timingSafeEqual(a, b))) return null;
    return isValidAccountKey(saved.key) ? saved.key : DEFAULT_ACCOUNT;
  } catch {
    return null;
  }
}

export interface YoutubeStatus {
  configured: boolean;
  /** En az bir kanal bagli */
  connected: boolean;
  /** projectChannelId verildiyse o anlatinin yukleyecegi kanal; yoksa ilk bagli kanal */
  channelTitle: string | null;
  /** Bu anlatinin yukleme hesabi (projectChannelId verildiyse) */
  accountKey: string | null;
  accounts: YoutubeAccountSummary[];
  authUrl: string | null;
  redirectUri: string;
}

export function youtubeStatus(origin?: string, projectChannelId?: string | null): YoutubeStatus {
  const c = readConfig();
  const configured = Boolean(c.clientId && c.clientSecret);
  const keys = configured ? connectedKeys(c) : [];
  const accounts = keys.map((key) => {
    const a = c.accounts?.[key] ?? {};
    return { key, youtubeChannelId: a.channelId ?? null, youtubeChannelTitle: a.channelTitle ?? null, connectedAt: a.connectedAt ?? null };
  });
  const accountKey = projectChannelId !== undefined ? resolveAccountKey(keys, projectChannelId) : (keys[0] ?? null);
  return {
    configured,
    // Anlatiya ozel sorguda "bagli" = o anlatinin kanali bagli
    connected: projectChannelId !== undefined ? Boolean(accountKey) : keys.length > 0,
    channelTitle: accountKey ? (c.accounts?.[accountKey]?.channelTitle ?? null) : null,
    accountKey,
    accounts,
    // Izin adresi her baslatmada yeni "state" uretir; durum sorgusunda uretilmez.
    authUrl: configured ? "/api/youtube/auth" : null,
    redirectUri: youtubeRedirectUri(origin),
  };
}

/** Anlatinin kanalina gore yukleme durumu (anlati kanala bagli degilse "default" hesap). */
export async function youtubeStatusForProject(projectId: string): Promise<YoutubeStatus> {
  const { loadChannelStore } = await import("@/server/services/channels");
  const store = await loadChannelStore();
  return youtubeStatus(undefined, store.assignments[projectId]?.channelId ?? null);
}

/** Eski tek baglantiyi (ya da bir hesabi) bir panel kanalina tasir. */
export function assignYoutubeAccount(fromKey: string, toKey: string): void {
  if (!isValidAccountKey(fromKey) || !isValidAccountKey(toKey)) throw new Error("Gecersiz kanal");
  const c = readConfig();
  const from = c.accounts?.[fromKey];
  if (!from?.refreshToken) throw new Error("Tasinacak baglanti yok");
  const accounts = { ...(c.accounts ?? {}) };
  delete accounts[fromKey];
  accounts[toKey] = from;
  writeConfig({ ...c, accounts });
}

export function saveYoutubeClient(input: { clientId: string; clientSecret: string }): void {
  const c = readConfig();
  const clientId = input.clientId.trim();
  const clientSecret = input.clientSecret.trim();
  if (!/\.apps\.googleusercontent\.com$/.test(clientId)) throw new Error("Istemci kimligi '...apps.googleusercontent.com' ile bitmeli");
  if (clientSecret.length < 10) throw new Error("Istemci gizli anahtari eksik");
  const changed = c.clientId !== clientId;
  // Istemci degisince eski anahtarlar gecersiz: baglantilar silinir.
  writeConfig({ clientId, clientSecret, accounts: changed ? {} : c.accounts });
}

/** Bir kanalin baglantisini keser; key verilmezse hepsi. Istemci bilgileri kalir. */
export function disconnectYoutube(key?: string): void {
  if (key) {
    if (!isValidAccountKey(key)) throw new Error("Gecersiz kanal");
    updateAccount(key, null);
    return;
  }
  const c = readConfig();
  writeConfig({ clientId: c.clientId, clientSecret: c.clientSecret, accounts: {} });
}

export function youtubeAuthUrl(origin?: string, accountKey: string = DEFAULT_ACCOUNT): string {
  const c = readConfig();
  if (!c.clientId) throw new Error("Once OAuth istemcisini girin");
  if (!isValidAccountKey(accountKey)) throw new Error("Gecersiz kanal");
  const q = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: youtubeRedirectUri(origin),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    // Ayni Google hesabinda birden cok marka kanali varsa Google hangisi oldugunu sorsun
    state: newState(accountKey),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
}

export async function finishYoutubeAuth(code: string, origin?: string, accountKey: string = DEFAULT_ACCOUNT): Promise<string | null> {
  const c = readConfig();
  if (!c.clientId || !c.clientSecret) throw new Error("OAuth istemcisi yok");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: c.clientId,
      client_secret: c.clientSecret,
      redirect_uri: youtubeRedirectUri(origin),
      grant_type: "authorization_code",
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof body.access_token !== "string") {
    throw new Error(`Google yetkisi alinamadi: ${String(body.error_description || body.error || res.status)}`);
  }
  const prev = c.accounts?.[accountKey];
  updateAccount(accountKey, {
    refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : prev?.refreshToken,
    accessToken: body.access_token,
    accessExpiresAt: Date.now() + Number(body.expires_in || 3600) * 1000 - 60_000,
    connectedAt: new Date().toISOString(),
    scope: typeof body.scope === "string" ? body.scope : undefined,
  });
  const channel = await fetchMyChannel(accountKey).catch(() => null);
  if (channel) updateAccount(accountKey, { channelTitle: channel.title, channelId: channel.id });
  return channel?.title ?? null;
}

async function accessToken(accountKey: string): Promise<string> {
  const c = readConfig();
  const a = c.accounts?.[accountKey];
  if (a?.accessToken && a.accessExpiresAt && a.accessExpiresAt > Date.now()) return a.accessToken;
  if (!c.clientId || !c.clientSecret || !a?.refreshToken) throw new Error("Bu kanal YouTube'a bagli degil — Ayarlar › YouTube");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: a.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof body.access_token !== "string") {
    throw new Error(`YouTube oturumu yenilenemedi (${String(body.error || res.status)}); yeniden baglayin`);
  }
  updateAccount(accountKey, {
    accessToken: body.access_token,
    accessExpiresAt: Date.now() + Number(body.expires_in || 3600) * 1000 - 60_000,
    ...(typeof body.scope === "string" ? { scope: body.scope } : {}),
  });
  return body.access_token;
}

export interface YoutubeAccountInfo {
  connected: boolean;
  channelId: string | null;
  channelTitle: string | null;
  /** Kanal duzenleme izni: true / false / null (bilinmiyor) */
  canManage: boolean | null;
  /** Analytics okuma izni: true / false / null (bilinmiyor) */
  canAnalytics?: boolean | null;
}

export function youtubeAccountInfo(accountKey: string): YoutubeAccountInfo {
  const c = readConfig();
  const a = c.accounts?.[accountKey];
  const connected = Boolean(c.clientId && c.clientSecret && a?.refreshToken);
  return {
    connected,
    channelId: a?.channelId ?? null,
    channelTitle: a?.channelTitle ?? null,
    canManage: connected ? hasChannelManageScope(a?.scope) : null,
    canAnalytics: connected ? hasAnalyticsScope(a?.scope) : null,
  };
}

/** Eski baglantinin izinleri bilinmiyorsa Google'a sorar (tokeninfo) ve kaydeder. */
export async function refreshYoutubeAccountScope(accountKey: string): Promise<YoutubeAccountInfo> {
  const info = youtubeAccountInfo(accountKey);
  if (!info.connected || info.canManage !== null) return info;
  try {
    const token = await accessToken(accountKey);
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
    const body = (await res.json().catch(() => ({}))) as { scope?: string };
    if (res.ok && typeof body.scope === "string") updateAccount(accountKey, { scope: body.scope });
  } catch {
    /* ag yok: bilinmiyor kalir */
  }
  return youtubeAccountInfo(accountKey);
}

/** Yetkili metin indirme (Reporting API rapor CSV dosyalari). */
export async function youtubeDownloadText(accountKey: string, url: string): Promise<string> {
  const token = await accessToken(accountKey);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`YouTube rapor indirme hatasi (${res.status})`);
  return res.text();
}

/** YouTube Data API istegi (kanal hesabinin anahtariyla). Hata: Turkce, eyleme donuk mesaj. */
export async function youtubeRequest<T = Record<string, unknown>>(
  accountKey: string,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: BodyInit; json?: unknown } = {}
): Promise<T> {
  const token = await accessToken(accountKey);
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) };
  let body = init.body;
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json; charset=UTF-8";
    body = JSON.stringify(init.json);
  }
  const res = await fetch(url, { method: init.method ?? "GET", headers, body });
  const raw = await res.text();
  let parsed: unknown = {};
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    parsed = { error: raw.slice(0, 300) };
  }
  if (!res.ok) throw new Error(explainYoutubeError(res.status, parsed));
  return parsed as T;
}

/**
 * Planli (gizli + publishAt) videonun yayin saatini degistirir (24.10.2026: Emre ana videoyu erken yayinladi, Shorts'lar
 * ertesi gune diziliydi). Once mevcut status okunur ve birlestirilir (videos.update gonderilmeyen status alanlarini sifirlar).
 * Yayinda (public) ya da planlanmamis videoya dokunulmaz → "skipped".
 */
export async function rescheduleYoutubeVideo(accountKey: string, videoId: string, publishAt: string): Promise<"updated" | "skipped"> {
  type Status = { privacyStatus?: string; publishAt?: string; [k: string]: unknown };
  const cur = await youtubeRequest<{ items?: Array<{ id: string; status?: Status }> }>(
    accountKey,
    `https://www.googleapis.com/youtube/v3/videos?part=status&id=${encodeURIComponent(videoId)}`
  );
  const st = cur.items?.[0]?.status;
  if (!st || st.privacyStatus !== "private" || !st.publishAt) return "skipped";
  // 14.11 YAYIN IZNI: ana kanallarda bir videoyu ONE almak (daha erken saate, park disi) icin videonun izinli dosyayla eslesmis olmasi sart.
  // Ileri almak / 31.12 parkina koymak serbest (yayindan uzaklastirmak guvenli).
  const yeniT = Date.parse(publishAt), eskiT = Date.parse(st.publishAt);
  if (YAYIN_IZNI_KANALLARI.has(accountKey) && yeniT < eskiT && yeniT < YAYIN_IZNI_PARK) {
    let m: Record<string, { sha1: string }> = {};
    try { m = JSON.parse(fs.readFileSync(path.join(yayinIzniDizin(), "yuklenen.json"), "utf8")) as typeof m; } catch { m = {}; }
    const e = m[videoId];
    const iz = e ? yayinIzniOku(e.sha1) : ({ ok: false, neden: "video yayin izniyle eslesmemis (eski/kapisiz yukleme)" } as const);
    if (!iz.ok) {
      yayinIzniLog(`RED one-alma ${accountKey} ${videoId} ${st.publishAt} -> ${publishAt}: ${iz.neden}`);
      throw new Error(`YAYIN IZNI YOK, one alinamaz: ${iz.neden}`);
    }
  }
  const { uploadStatus: _u, failureReason: _f, rejectionReason: _r, ...keep } = st as Status & { uploadStatus?: unknown; failureReason?: unknown; rejectionReason?: unknown };
  void _u;
  void _f;
  void _r;
  await youtubeRequest(accountKey, "https://www.googleapis.com/youtube/v3/videos?part=status", {
    method: "PUT",
    json: { id: videoId, status: { ...keep, privacyStatus: "private", publishAt: new Date(publishAt).toISOString() } },
  });
  return "updated";
}

async function fetchMyChannel(accountKey: string): Promise<{ id: string; title: string } | null> {
  const token = await accessToken(accountKey);
  const res = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await res.json().catch(() => ({}))) as { items?: Array<{ id: string; snippet?: { title?: string } }> };
  const item = body.items?.[0];
  return item ? { id: item.id, title: item.snippet?.title || item.id } : null;
}

export interface YoutubeUploadInput {
  /** Hangi kanalin hesabiyla (youtubeStatus(..., kanal).accountKey) */
  accountKey: string;
  filePath: string;
  title: string;
  description: string;
  tags: string[];
  /** "private" | "unlisted" | "public"; publishAt verilirse private yuklenip o saatte yayina girer */
  privacy: "private" | "unlisted" | "public";
  publishAt?: string | null;
  categoryId?: string;
  language?: string;
  thumbnailPath?: string | null;
  /** Yapay zeka ile olusturulmus / degistirilmis gercekci icerik beyani */
  syntheticMedia?: boolean;
  /** 08.11 (Emre/Gemini plani): false ise abonelere bildirim gitmez (Shorts; gunun tek bildirimi uzun video) */
  notifySubscribers?: boolean;
  onProgress?: (sentBytes: number, totalBytes: number) => void;
  signal?: AbortSignal;
}

/** Yuklenmis videonun kapagini degistir (thumbnails.set; 2 MB alti JPG/PNG). */
export async function setYoutubeThumbnail(accountKey: string, videoId: string, thumbnailPath: string): Promise<void> {
  const img = fs.readFileSync(thumbnailPath);
  const type = /\.png$/i.test(thumbnailPath) ? "image/png" : "image/jpeg";
  const t = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken(accountKey)}`, "Content-Type": type },
    body: img,
  });
  if (!t.ok) throw new Error(`Kapak ayarlanamadi (${t.status}): ${(await t.text().catch(() => "")).slice(0, 200)}`);
}

/**
 * 14.11.2026 MERKEZI YAYIN IZNI (Emre: "kalitesiz video cikmasin; dogru video cikmadan yuklemeyelim").
 * Ana 3 kanalda bir video ancak scripts/yayin/yayin-izni.cjs'in yazdigi imzali izinle (data/yayin-izni/<sha1>.json,
 * HMAC-SHA256 data/yayin-izni.anahtar) yuklenir ve one alinir. Izin, kalite-kapisi --yayin GECTI'ginde yazilir.
 * Butun yukleme yollari (uzun, Shorts, betik, otomatik) buradan gectigi icin hicbiri izni atlayamaz.
 */
// Açık sürümde boş: imzalı yayın izni yalnız kalite kapısı betiklerini kuran kendi kanallarınız için açılır (kanal kimliklerini buraya ekleyin).
const YAYIN_IZNI_KANALLARI = new Set<string>();
const YAYIN_IZNI_PARK = Date.parse("2026-12-30T00:00:00.000Z");
type YayinIzni = { sha1: string; boyut: number; verildi: string; gecerlilik: string; kapiSurumu: string; denetimler: unknown[]; imza: string };
function yayinIzniDizin(): string { return path.join(process.cwd(), "data", "yayin-izni"); }
function yayinIzniOku(sha: string): { ok: true; izin: YayinIzni } | { ok: false; neden: string } {
  const f = path.join(yayinIzniDizin(), `${sha}.json`);
  if (!fs.existsSync(f)) return { ok: false, neden: "yayin izni yok (kalite-kapisi --yayin GECMEDI ya da hic kosmadi)" };
  let k: YayinIzni;
  try { k = JSON.parse(fs.readFileSync(f, "utf8")) as YayinIzni; } catch { return { ok: false, neden: "izin dosyasi okunamadi" }; }
  let anahtar = "";
  try { anahtar = fs.readFileSync(path.join(process.cwd(), "data", "yayin-izni.anahtar"), "utf8").trim(); } catch { return { ok: false, neden: "izin anahtari yok" }; }
  const beklenen = crypto.createHmac("sha256", anahtar).update(JSON.stringify([k.sha1, k.boyut, k.verildi, k.gecerlilik, k.kapiSurumu, k.denetimler])).digest("hex");
  if (!k.imza || k.imza !== beklenen) return { ok: false, neden: "izin imzasi gecersiz" };
  if (k.sha1 !== sha) return { ok: false, neden: "izin baska dosyaya ait" };
  if (Date.parse(k.gecerlilik) < Date.now()) return { ok: false, neden: "izin suresi doldu" };
  return { ok: true, izin: k };
}
function yayinIzniDosyaSha(filePath: string): string {
  return crypto.createHash("sha1").update(fs.readFileSync(filePath)).digest("hex");
}
function yayinIzniEsle(videoId: string, sha: string): void {
  const f = path.join(yayinIzniDizin(), "yuklenen.json");
  let m: Record<string, { sha1: string; zaman: string }> = {};
  try { m = JSON.parse(fs.readFileSync(f, "utf8")) as typeof m; } catch { m = {}; }
  m[videoId] = { sha1: sha, zaman: new Date().toISOString() };
  fs.mkdirSync(yayinIzniDizin(), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(m, null, 1));
}
function yayinIzniLog(satir: string): void {
  try { fs.mkdirSync(path.join(process.cwd(), "data", "logs"), { recursive: true }); fs.appendFileSync(path.join(process.cwd(), "data", "logs", "yayin-izni.log"), `${new Date().toISOString()} PANEL ${satir}\n`); } catch { /* gunluk yazilamazsa da karar gecerli */ }
}

export async function uploadYoutubeVideo(input: YoutubeUploadInput): Promise<{ videoId: string; url: string }> {
  if (!fs.existsSync(input.filePath)) throw new Error(`Video dosyasi yok: ${input.filePath}`);
  let izinSha = "";
  if (YAYIN_IZNI_KANALLARI.has(input.accountKey)) {
    izinSha = yayinIzniDosyaSha(input.filePath);
    const iz = yayinIzniOku(izinSha);
    if (!iz.ok) {
      yayinIzniLog(`RED yukleme ${input.accountKey} ${path.basename(input.filePath)}: ${iz.neden}`);
      throw new Error(`YAYIN IZNI YOK: ${iz.neden}. Once: node scripts/hareket/kalite-kapisi.cjs --yayin "${input.filePath}"`);
    }
  }
  const size = fs.statSync(input.filePath).size;
  const token = await accessToken(input.accountKey);
  const publishAt = input.publishAt ? new Date(input.publishAt) : null;
  if (publishAt && Number.isNaN(publishAt.getTime())) throw new Error("Yayin zamani gecersiz");
  const meta = {
    snippet: {
      title: input.title.slice(0, 100),
      description: input.description.slice(0, 5000),
      tags: input.tags,
      categoryId: input.categoryId || "27",
      defaultLanguage: input.language || "en",
      defaultAudioLanguage: input.language || "en",
    },
    status: {
      privacyStatus: publishAt ? "private" : input.privacy,
      ...(publishAt ? { publishAt: publishAt.toISOString() } : {}),
      selfDeclaredMadeForKids: false,
      // Emre, 29.10.2026 aksam: "yapay zeka isaretlemesi yapma, sadece The Sunrise Lands kanalinda yap" →
      // varsayilan yalniz Sunrise (kanal-4d05af25) ACIK, diger kanallar KAPALI; syntheticMedia acikca verilirse o gecerli.
      containsSyntheticMedia: input.syntheticMedia ?? input.accountKey === "kanal-4d05af25",
      embeddable: true,
    },
  };
  const init = await fetch(`https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status${input.notifySubscribers === false ? "&notifySubscribers=false" : ""}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(size),
      "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify(meta),
    signal: input.signal,
  });
  if (!init.ok) throw new Error(`YouTube yukleme baslatilamadi (${init.status}): ${(await init.text()).slice(0, 300)}`);
  const location = init.headers.get("location");
  if (!location) throw new Error("YouTube yukleme adresi donmedi");

  let sent = 0;
  const stream = fs.createReadStream(input.filePath, { highWaterMark: 8 * 1024 * 1024 });
  stream.on("data", (chunk) => {
    sent += chunk.length;
    input.onProgress?.(sent, size);
  });
  const put = await fetch(location, {
    method: "PUT",
    headers: { "Content-Length": String(size), "Content-Type": "video/mp4" },
    body: Readable.toWeb(stream) as unknown as BodyInit,
    // Node fetch akisli govde icin gerekli
    duplex: "half",
    signal: input.signal,
  } as RequestInit & { duplex: "half" });
  const body = (await put.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!put.ok || !body.id) throw new Error(`YouTube yukleme basarisiz (${put.status}): ${body.error?.message || ""}`);
  if (izinSha) { try { yayinIzniEsle(body.id, izinSha); yayinIzniLog(`YUKLENDI ${input.accountKey} ${body.id} izin ${izinSha.slice(0, 12)}`); } catch { /* esleme yazilamazsa video yine de izinliydi */ } }

  if (input.thumbnailPath && fs.existsSync(input.thumbnailPath)) {
    const img = fs.readFileSync(input.thumbnailPath);
    const type = /\.png$/i.test(input.thumbnailPath) ? "image/png" : "image/jpeg";
    const t = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${body.id}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await accessToken(input.accountKey)}`, "Content-Type": type },
      body: img,
    });
    if (!t.ok) {
      // Kapak yuklenemese de video yuklendi; hata metni sonuca eklenir.
      throw Object.assign(new Error(`Video yuklendi ama kapak ayarlanamadi (${t.status}). Kapak 2 MB alti JPG/PNG olmali; kanal dogrulanmis olmali.`), {
        videoId: body.id,
      });
    }
  }
  return { videoId: body.id, url: `https://youtu.be/${body.id}` };
}

/** Bagli (yenileme belirteci olan) YouTube hesaplarinin anahtarlari (panel kanal kimligi). */
export function youtubeAccountKeys(): string[] {
  const c = readConfig();
  if (!c.clientId || !c.clientSecret) return [];
  return Object.entries(c.accounts ?? {})
    .filter(([, a]) => Boolean(a?.refreshToken))
    .map(([k]) => k);
}
