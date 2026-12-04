import crypto from "node:crypto";

/**
 * Instagram ve TikTok bağlantısının saf kuralları (Emre, 23.10.2026: "Instagram ve TikTok'u hızlıca bağlamak için paneli hazırla").
 *
 * Instagram (Instagram API with Instagram Login, profesyonel hesap): Meta yönlendirme adresinde https istediği için yerel panelde
 * OAuth dönüşü yok; Meta uygulama panelindeki "Erişim belirteci oluştur" düğmesinin verdiği uzun ömürlü (60 gün) belirteç yapıştırılır,
 * panel `graph.instagram.com/me` ile doğrular ve süresi dolmadan yeniler (`ig_refresh_token`; belirteç en az 24 saatlik olmalı).
 * TikTok (Login Kit + Content Posting API): kullanıcının kendi geliştirici uygulaması (client key/secret), PKCE'li izin akışı,
 * dönüş `http://localhost:3333/api/social/tiktok/callback`. Erişim belirteci 24 saat, yenileme belirteci 365 gün.
 */

export const INSTAGRAM_GRAPH = "https://graph.instagram.com";
export const TIKTOK_AUTHORIZE = "https://www.tiktok.com/v2/auth/authorize/";
export const TIKTOK_TOKEN = "https://open.tiktokapis.com/v2/oauth/token/";
export const TIKTOK_USER_INFO = "https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,display_name,avatar_url";
/** Yükleme için gereken izinler: video.upload = taslak (TikTok uygulamasında bitirilir), video.publish = doğrudan paylaşım (denetim ister). */
export const TIKTOK_SCOPES = ["user.info.basic", "video.upload", "video.publish"];

export type SocialPlatform = "instagram" | "tiktok";

/** Yapıştırılan Instagram belirtecini temizler: tırnak, boşluk, "Bearer " öneki. */
export function cleanAccessToken(raw: string): string {
  return (raw || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^bearer\s+/i, "")
    .replace(/\s+/g, "");
}

/** Instagram belirteci biçimce makul mü (IG… / EAA…, 50+ karakter, yalnız güvenli karakter). */
export function looksLikeInstagramToken(token: string): boolean {
  return /^[A-Za-z0-9_\-.|]{50,1024}$/.test(token);
}

/** Süresi dolmadan yenileme gerekir mi: kalan süre eşikten azsa (vars. 7 gün). Süre bilinmiyorsa hayır. */
export function needsRefresh(expiresAt: number | undefined, now = Date.now(), thresholdMs = 7 * 24 * 3600_000): boolean {
  return typeof expiresAt === "number" && expiresAt - now < thresholdMs;
}

/** PKCE doğrulayıcısı (43-128 karakter, URL güvenli). */
export function newCodeVerifier(): string {
  return crypto.randomBytes(48).toString("base64url").slice(0, 64);
}

/** TikTok masaüstü PKCE: code_challenge = SHA256(verifier) onaltılık (TikTok belgesi base64url değil hex ister). */
export function tiktokCodeChallenge(verifier: string): string {
  return crypto.createHash("sha256").update(verifier).digest("hex");
}

export function buildTiktokAuthUrl(input: { clientKey: string; redirectUri: string; state: string; codeChallenge: string; scopes?: string[] }): string {
  const q = new URLSearchParams({
    client_key: input.clientKey,
    scope: (input.scopes ?? TIKTOK_SCOPES).join(","),
    response_type: "code",
    redirect_uri: input.redirectUri,
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
  });
  return `${TIKTOK_AUTHORIZE}?${q.toString()}`;
}

export interface TiktokTokenResult {
  accessToken: string;
  refreshToken: string;
  openId: string;
  scope: string;
  accessExpiresAt: number;
  refreshExpiresAt: number;
}

/** TikTok token yanıtı → kayıt; hata yanıtında anlaşılır Türkçe mesajla atar. */
export function parseTiktokToken(body: Record<string, unknown>, now = Date.now()): TiktokTokenResult {
  const err = typeof body.error === "string" ? body.error : "";
  if (err || typeof body.access_token !== "string") {
    const desc = typeof body.error_description === "string" ? body.error_description : "";
    throw new Error(explainTiktokError(err, desc));
  }
  const num = (v: unknown, def: number) => (typeof v === "number" && Number.isFinite(v) ? v : def);
  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : "",
    openId: typeof body.open_id === "string" ? body.open_id : "",
    scope: typeof body.scope === "string" ? body.scope : "",
    accessExpiresAt: now + num(body.expires_in, 86400) * 1000,
    refreshExpiresAt: now + num(body.refresh_expires_in, 365 * 86400) * 1000,
  };
}

export function explainTiktokError(code: string, description = ""): string {
  const map: Record<string, string> = {
    invalid_client: "Client key ya da client secret yanlış (TikTok geliştirici uygulamasından yeniden kopyalayın).",
    invalid_grant: "İzin kodunun süresi doldu ya da bir kez kullanıldı; bağlantıyı yeniden başlatın.",
    invalid_request: "İstek reddedildi: yönlendirme adresi TikTok uygulamasında kayıtlı olanla birebir aynı olmalı.",
    access_denied: "İzin ekranında reddedildi.",
    scope_not_authorized: "Uygulamanızda bu izinler (Login Kit, Content Posting API) eklenmemiş.",
  };
  return map[code] ?? `TikTok hatası${code ? ` (${code})` : ""}${description ? `: ${description}` : ""}`;
}

/** Instagram Graph hata gövdesi → anlaşılır mesaj. */
export function explainInstagramError(body: Record<string, unknown> | null, status: number): string {
  const e = (body?.error ?? {}) as { message?: string; code?: number; type?: string };
  if (e.code === 190) return "Belirteç geçersiz ya da süresi dolmuş: Meta uygulama panelinden yeni belirteç oluşturup yapıştırın.";
  if (e.code === 10 || e.code === 200) return "İzin eksik: Meta uygulamasında instagram_business_basic ve instagram_business_content_publish ekli olmalı.";
  if (e.message) return `Instagram: ${e.message}`;
  return `Instagram yanıtı ${status}`;
}

/** Hesap özeti (arayüz; belirteç yok). */
export interface SocialAccountSummary {
  key: string;
  platform: SocialPlatform;
  username: string | null;
  accountId: string | null;
  connectedAt: string | null;
  expiresAt: number | null;
  /** TikTok: verilen izinler; video.publish yoksa yalnız taslak */
  scope: string | null;
}

// ---------------------------------------------------------------- yükleme kuralları (23.10.2026)

export const INSTAGRAM_API_VERSION = "v23.0";
export const TIKTOK_POST = "https://open.tiktokapis.com/v2/post/publish";

/**
 * Short'un YouTube metninden Instagram/TikTok açıklaması: başlık + açıklama, "#shorts" atılır (platforma yabancı), ana video linki
 * düz metin adres yerine "Videonun tamamı YouTube'da" satırı (Instagram açıklamadaki linki tıklatmıyor; TikTok link içeren açıklamayı kısıtlayabiliyor).
 * Instagram: en çok 2200 karakter ve 30 hashtag; TikTok: 2200 karakter.
 */
export function socialCaption(input: { title: string; description: string; channelName?: string; language?: string }): string {
  const tr = (input.language ?? "tr").toLowerCase().startsWith("tr");
  const temiz = (s: string) =>
    s
      .replace(/#shorts\b/gi, "")
      .replace(/^▶.*https?:\/\/\S+.*$/gm, "")
      // "CC BY 4.0: https://…" → "CC BY 4.0" (boşta ":" kalmasın)
      .replace(/[:\-–]?\s*https?:\/\/\S+/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const title = temiz(input.title).replace(/\s{2,}/g, " ");
  const body = temiz(input.description);
  const kanal = input.channelName ? (tr ? `Videonun tamamı YouTube'da: ${input.channelName}` : `Full video on YouTube: ${input.channelName}`) : "";
  let text = [title, body.startsWith(title) ? body.slice(title.length).trim() : body, kanal].filter(Boolean).join("\n\n");
  // en çok 30 hashtag (Instagram sınırı): fazlası sondan atılır
  let n = 0;
  text = text.replace(/#[\p{L}\p{N}_]+/gu, (h) => (++n > 30 ? "" : h)).replace(/[ \t]{2,}/g, " ").trim();
  return [...text].slice(0, 2200).join("");
}

/**
 * TikTok dosya yükleme parçaları: 64 MB'a kadar tek parça; üstünde 10 MB'lık parçalar, artan son parçaya eklenir
 * (TikTok: parça 5-64 MB, son parça en çok 128 MB, parça sayısı = floor(boyut / parça)).
 */
export function tiktokChunkPlan(size: number): { chunkSize: number; count: number; ranges: Array<[number, number]> } {
  const MB = 1024 * 1024;
  if (size <= 64 * MB) return { chunkSize: size, count: 1, ranges: [[0, size - 1]] };
  const chunkSize = 10 * MB;
  const count = Math.floor(size / chunkSize);
  const ranges: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) ranges.push([i * chunkSize, i === count - 1 ? size - 1 : (i + 1) * chunkSize - 1]);
  return { chunkSize, count, ranges };
}

/** Doğrudan paylaşım gizliliği: herkese açık izinliyse o, değilse listedeki ilk (denetimsiz uygulamada SELF_ONLY). */
export function pickTiktokPrivacy(options: string[] | undefined): string {
  const list = options ?? [];
  if (list.includes("PUBLIC_TO_EVERYONE")) return "PUBLIC_TO_EVERYONE";
  return list[0] ?? "SELF_ONLY";
}

/** TikTok gönderi hata kodu → Türkçe açıklama. */
export function explainTiktokPostError(code: string, message = ""): string {
  const map: Record<string, string> = {
    unaudited_client_can_only_post_to_private_accounts: "Uygulama TikTok denetiminden geçmedi: doğrudan paylaşım yalnız gizli hesaba olur (açık hesapta taslak gönderilir).",
    spam_risk_too_many_posts: "TikTok günlük paylaşım sınırına takıldı; yarın yeniden deneyin.",
    spam_risk_user_banned_from_posting: "Hesap şu an paylaşım yapamıyor (TikTok kısıtlaması).",
    reached_active_user_cap: "Uygulamanın günlük kullanıcı sınırı doldu.",
    scope_not_authorized: "Bağlantıda gerekli izin yok: TikTok'u panelden yeniden bağlayın.",
    access_token_invalid: "TikTok bağlantısının süresi doldu: panelden yeniden bağlayın.",
    privacy_level_option_mismatch: "Seçilen gizlilik hesabın izin verdiği seçeneklerde yok.",
    file_format_check_failed: "Video biçimi TikTok'a uymadı (MP4/H.264 bekleniyor).",
    duration_check_failed: "Video süresi bu hesabın sınırını aşıyor.",
  };
  return map[code] ?? `TikTok: ${code}${message ? ` (${message})` : ""}`;
}
// ---------------------------------------------------------------- Facebook ile giriş + Instagram Audio API (27.10.2026)
//
// Kaynak (okundu 27.10.2026):
//  - https://developers.facebook.com/documentation/instagram-platform/content-publishing/audio-api  (Audio API)
//  - https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media  (izinler)
// Audio API yalnız "Instagram API with Facebook Login" (ve Unified Login) ile çalışır; "Instagram Login"de YOK.
// İzinler: instagram_basic + instagram_content_publish (Audio API sayfası); medya oluşturma ek olarak pages_read_engagement,
// sayfa listesi (/me/accounts) için pages_show_list; sayfaya Business Manager rolüyle erişiliyorsa business_management (ya da ads_management).
// Hesap: Instagram İşletme ya da İçerik üreticisi + ona bağlı Facebook sayfası.

export const FACEBOOK_API_VERSION = "v23.0";
export const FACEBOOK_GRAPH = "https://graph.facebook.com";
export const FACEBOOK_DIALOG = `https://www.facebook.com/${FACEBOOK_API_VERSION}/dialog/oauth`;
export const FACEBOOK_SCOPES = ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"];
export const FACEBOOK_SCOPES_BUSINESS = [...FACEBOOK_SCOPES, "business_management"];

export function buildFacebookAuthUrl(input: { appId: string; redirectUri: string; state: string; scopes?: string[] }): string {
  const q = new URLSearchParams({
    client_id: input.appId,
    redirect_uri: input.redirectUri,
    state: input.state,
    response_type: "code",
    scope: (input.scopes ?? FACEBOOK_SCOPES).join(","),
  });
  return `${FACEBOOK_DIALOG}?${q.toString()}`;
}

/** Tek kullanımlık OAuth state doğrulaması (saf): süre dolmamış ve sabit zamanlı eşit olmalı. */
export function checkOAuthState(saved: { state: string; exp: number } | null | undefined, state: string | null | undefined, now = Date.now()): boolean {
  if (!saved || !state || typeof saved.state !== "string" || saved.exp < now) return false;
  const a = Buffer.from(state);
  const b = Buffer.from(saved.state);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** oauth/access_token yanıtı → belirteç + bitiş. expires_in yoksa (uzun ömürlü) 60 gün varsayılır. */
export function parseFacebookToken(body: Record<string, unknown> | null, now = Date.now()): { accessToken: string; expiresAt: number } {
  const e = (body?.error ?? null) as { message?: string } | null;
  if (e) throw new Error(`Facebook: ${e.message ?? "belirteç alınamadı"}`);
  const token = typeof body?.access_token === "string" ? body.access_token : "";
  if (!token) throw new Error("Facebook belirteç vermedi");
  const sec = Number(body?.expires_in);
  return { accessToken: token, expiresAt: now + (Number.isFinite(sec) && sec > 0 ? sec : 60 * 86400) * 1000 };
}

export interface FacebookPageIg {
  pageId: string;
  pageName: string;
  igUserId: string;
  igUsername: string;
}

/** /me/accounts yanıtından Instagram'a bağlı sayfaları çıkarır. */
export function instagramPages(body: unknown): FacebookPageIg[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const out: FacebookPageIg[] = [];
  for (const p of data as Array<Record<string, unknown>>) {
    const ig = p?.instagram_business_account as { id?: unknown; username?: unknown } | undefined;
    if (!p?.id || !ig?.id) continue;
    out.push({ pageId: String(p.id), pageName: String(p.name ?? ""), igUserId: String(ig.id), igUsername: String(ig.username ?? "") });
  }
  return out;
}

/** Birden çok sayfa varsa mevcut Instagram kullanıcı adıyla eşleşeni, yoksa ilkini seçer. */
export function pickInstagramPage(pages: FacebookPageIg[], preferUsername?: string): FacebookPageIg | null {
  if (!pages.length) return null;
  const u = (preferUsername ?? "").replace(/^@/, "").toLowerCase();
  return (u && pages.find((p) => p.igUsername.toLowerCase() === u)) || pages[0];
}

export function explainFacebookError(body: Record<string, unknown> | null, status: number): string {
  const e = (body?.error ?? {}) as { message?: string; code?: number };
  if (e.code === 190) return "Facebook belirteci geçersiz ya da süresi dolmuş: Instagram · TikTok sayfasında Facebook'a yeniden bağlanın.";
  if (e.code === 10 || e.code === 200 || e.code === 283) return "İzin eksik: Facebook girişinde instagram_basic, instagram_content_publish, pages_show_list ve pages_read_engagement izinlerini verin (Business Manager rolüyse business_management de).";
  if (e.message) return `Facebook/Instagram: ${e.message}`;
  return `Facebook yanıtı ${status}`;
}

export type InstagramAudioType = "music" | "original_sound";

export interface InstagramAudioItem {
  audioId: string;
  title: string;
  artist: string | null;
  durationMs: number | null;
  type: string;
  previewUrl: string | null;
  coverUrl: string | null;
  igUsername: string | null;
}

/** GET /ig_audio adresi. Arama metni yoksa (ya da trending) Meta güncel/trend listeyi döner. */
export function buildAudioSearchUrl(input: { igUserId: string; token: string; type?: InstagramAudioType; query?: string; trending?: boolean }): string {
  const q = new URLSearchParams({ audio_type: input.type ?? "music", user_id: input.igUserId, access_token: input.token });
  const s = (input.query ?? "").trim();
  if (s && !input.trending) q.set("search_query", s.slice(0, 200));
  return `${FACEBOOK_GRAPH}/${FACEBOOK_API_VERSION}/ig_audio?${q.toString()}`;
}

export function parseAudioList(body: unknown): InstagramAudioItem[] {
  const list = (body as { audio?: unknown })?.audio;
  if (!Array.isArray(list)) return [];
  return (list as Array<Record<string, unknown>>)
    .filter((a) => a && a.audio_id)
    .map((a) => ({
      audioId: String(a.audio_id),
      title: String(a.title ?? ""),
      artist: typeof a.display_artist === "string" ? a.display_artist : null,
      durationMs: typeof a.duration_in_ms === "number" ? a.duration_in_ms : null,
      type: String(a.audio_type ?? ""),
      previewUrl: typeof a.download_url === "string" ? a.download_url : typeof a.on_platform_audio_preview_link === "string" ? a.on_platform_audio_preview_link : null,
      coverUrl: typeof a.cover_artwork_thumbnail_uri === "string" ? a.cover_artwork_thumbnail_uri : typeof a.cover_artwork_thumbnail_url === "string" ? a.cover_artwork_thumbnail_url : null,
      igUsername: typeof a.ig_username === "string" ? a.ig_username : null,
    }));
}

/** Reels konteynerinin `audio_configuration` JSON'u: {audio_id, audio_volume?, video_volume?} (1-100). */
export function buildAudioConfiguration(input: { audioId: string; audioVolume?: number; videoVolume?: number }): string {
  if (!/^\d{5,25}$/.test(input.audioId)) throw new Error("Müzik kimliği (audio_id) geçersiz");
  const cfg: Record<string, unknown> = { audio_id: input.audioId };
  for (const [k, v] of [["audio_volume", input.audioVolume], ["video_volume", input.videoVolume]] as const) {
    if (v === undefined) continue;
    if (!Number.isInteger(v) || v < 1 || v > 100) throw new Error(`${k} 1-100 arası tam sayı olmalı`);
    cfg[k] = v;
  }
  return JSON.stringify(cfg);
}

/** Reels medya kabı gövdesi (POST /{ig-user-id}/media). audio verilirse `audio_configuration` eklenir. */
export function buildReelContainerParams(input: { videoUrl: string; caption: string; token: string; audio?: { audioId: string; audioVolume?: number; videoVolume?: number }; trial?: boolean }): Record<string, string> {
  const p: Record<string, string> = { media_type: "REELS", video_url: input.videoUrl, caption: input.caption, share_to_feed: "true", access_token: input.token };
  if (input.audio) p.audio_configuration = buildAudioConfiguration(input.audio);
  // 16.11 Emre: Reels "deneme Reels'i" (trial) — önce takip etmeyenlere gösterilir, iyi giderse Instagram otomatik takipçilere açar
  if (input.trial) p.trial_params = JSON.stringify({ graduation_strategy: "SS_PERFORMANCE" });
  return p;
}
