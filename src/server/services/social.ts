import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { decryptSecret, encryptSecret } from "@/server/lib/crypto";
import { writeFileAtomic } from "@/server/lib/atomic-file";
import { DEFAULT_ACCOUNT, isValidAccountKey } from "@/lib/youtube-accounts";
import {
  FACEBOOK_API_VERSION,
  FACEBOOK_GRAPH,
  FACEBOOK_SCOPES,
  FACEBOOK_SCOPES_BUSINESS,
  INSTAGRAM_GRAPH,
  TIKTOK_TOKEN,
  TIKTOK_USER_INFO,
  buildFacebookAuthUrl,
  buildTiktokAuthUrl,
  checkOAuthState,
  cleanAccessToken,
  explainFacebookError,
  explainInstagramError,
  instagramPages,
  parseFacebookToken,
  pickInstagramPage,
  looksLikeInstagramToken,
  needsRefresh,
  newCodeVerifier,
  parseTiktokToken,
  tiktokCodeChallenge,
  type SocialAccountSummary,
  type SocialPlatform,
} from "@/lib/social-links";

/**
 * Instagram ve TikTok bağlantıları (23.10.2026). Her panel kanalı kendi hesabına bağlanır (anahtar: panel kanal kimliği, YouTube gibi).
 * Kayıt data/sosyal.json: belirteçler ve TikTok client secret şifreli (config/.local-encryption-key). Yükleme henüz yok: bu dosya
 * bağlantıyı ve geçerli erişim belirtecini (`socialAccessToken`) sağlar.
 */

const CONFIG = path.join(process.cwd(), "data", "sosyal.json");
const STATE_FILE = path.join(process.cwd(), "data", "sosyal-state.json");

interface SocialAccount {
  username?: string;
  accountId?: string;
  accessToken?: string;
  refreshToken?: string;
  accessExpiresAt?: number;
  refreshExpiresAt?: number;
  scope?: string;
  connectedAt?: string;
  /** Facebook ile giriş: bağlı sayfa */
  pageId?: string;
  pageName?: string;
}

interface SocialConfig {
  tiktok: { clientKey?: string; clientSecret?: string; accounts: Record<string, SocialAccount> };
  instagram: { accounts: Record<string, SocialAccount> };
  /** 27.10.2026 Facebook ile giriş (Instagram API with Facebook Login; Reels müziği için). accountId = Instagram işletme hesabı kimliği, accessToken = uzun ömürlü kullanıcı belirteci */
  facebook: { appId?: string; appSecret?: string; accounts: Record<string, SocialAccount> };
}

const SECRETS = ["accessToken", "refreshToken"] as const;

function dec(v: unknown): string | undefined {
  if (typeof v !== "string" || !v) return undefined;
  try {
    return decryptSecret(v);
  } catch {
    return undefined;
  }
}

function readAccounts(raw: unknown): Record<string, SocialAccount> {
  const out: Record<string, SocialAccount> = {};
  for (const [key, a] of Object.entries((raw && typeof raw === "object" ? raw : {}) as Record<string, Record<string, unknown>>)) {
    if (!isValidAccountKey(key) || !a || typeof a !== "object") continue;
    out[key] = {
      username: typeof a.username === "string" ? a.username : undefined,
      accountId: typeof a.accountId === "string" ? a.accountId : undefined,
      accessToken: dec(a.accessToken),
      refreshToken: dec(a.refreshToken),
      accessExpiresAt: typeof a.accessExpiresAt === "number" ? a.accessExpiresAt : undefined,
      refreshExpiresAt: typeof a.refreshExpiresAt === "number" ? a.refreshExpiresAt : undefined,
      scope: typeof a.scope === "string" ? a.scope : undefined,
      connectedAt: typeof a.connectedAt === "string" ? a.connectedAt : undefined,
      pageId: typeof a.pageId === "string" ? a.pageId : undefined,
      pageName: typeof a.pageName === "string" ? a.pageName : undefined,
    };
  }
  return out;
}

function readConfig(): SocialConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG, "utf8")) as Record<string, Record<string, unknown>>;
    return {
      tiktok: {
        clientKey: typeof raw.tiktok?.clientKey === "string" ? raw.tiktok.clientKey : undefined,
        clientSecret: dec(raw.tiktok?.clientSecret),
        accounts: readAccounts(raw.tiktok?.accounts),
      },
      instagram: { accounts: readAccounts(raw.instagram?.accounts) },
      facebook: {
        appId: typeof raw.facebook?.appId === "string" ? raw.facebook.appId : undefined,
        appSecret: dec(raw.facebook?.appSecret),
        accounts: readAccounts(raw.facebook?.accounts),
      },
    };
  } catch {
    return { tiktok: { accounts: {} }, instagram: { accounts: {} }, facebook: { accounts: {} } };
  }
}

function writeAccounts(accounts: Record<string, SocialAccount>) {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [key, a] of Object.entries(accounts)) {
    const o: Record<string, unknown> = { ...a };
    for (const k of SECRETS) {
      if (typeof a[k] === "string" && a[k]) o[k] = encryptSecret(a[k]!);
      else delete o[k];
    }
    out[key] = o;
  }
  return out;
}

function writeConfig(c: SocialConfig): void {
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  const out = {
    tiktok: {
      clientKey: c.tiktok.clientKey,
      clientSecret: c.tiktok.clientSecret ? encryptSecret(c.tiktok.clientSecret) : undefined,
      accounts: writeAccounts(c.tiktok.accounts),
    },
    instagram: { accounts: writeAccounts(c.instagram.accounts) },
    facebook: {
      appId: c.facebook.appId,
      appSecret: c.facebook.appSecret ? encryptSecret(c.facebook.appSecret) : undefined,
      accounts: writeAccounts(c.facebook.accounts),
    },
  };
  writeFileAtomic(CONFIG, JSON.stringify(out, null, 2), 0o600);
}

function setAccount(platform: SocialPlatform, key: string, account: SocialAccount | null): void {
  const c = readConfig();
  const accounts = { ...c[platform].accounts };
  if (account) accounts[key] = account;
  else delete accounts[key];
  c[platform] = { ...c[platform], accounts } as never;
  writeConfig(c);
}

function summary(platform: SocialPlatform, key: string, a: SocialAccount): SocialAccountSummary {
  return {
    key,
    platform,
    username: a.username ?? null,
    accountId: a.accountId ?? null,
    connectedAt: a.connectedAt ?? null,
    expiresAt: (platform === "tiktok" ? a.refreshExpiresAt : a.accessExpiresAt) ?? null,
    scope: a.scope ?? null,
  };
}

export function tiktokRedirectUri(): string {
  return `http://localhost:${process.env.PORT || "3333"}/api/social/tiktok/callback`;
}

export function facebookRedirectUri(): string {
  return `http://localhost:${process.env.PORT || "3333"}/api/social/facebook/callback`;
}

export interface FacebookAccountSummary extends SocialAccountSummary {
  pageName: string | null;
}

export interface SocialStatus {
  instagram: { accounts: SocialAccountSummary[] };
  facebook: { configured: boolean; appId: string | null; redirectUri: string; accounts: FacebookAccountSummary[] };
  tiktok: { configured: boolean; clientKey: string | null; redirectUri: string; accounts: SocialAccountSummary[] };
}

export function socialStatus(): SocialStatus {
  const c = readConfig();
  const list = (p: SocialPlatform) =>
    Object.entries(c[p].accounts)
      .filter(([, a]) => a.accessToken)
      .map(([k, a]) => summary(p, k, a));
  return {
    instagram: { accounts: list("instagram") },
    facebook: {
      configured: Boolean(c.facebook.appId && c.facebook.appSecret),
      appId: c.facebook.appId ?? null,
      redirectUri: facebookRedirectUri(),
      accounts: Object.entries(c.facebook.accounts)
        .filter(([, a]) => a.accessToken)
        .map(([k, a]) => ({ ...summary("instagram", k, a), pageName: a.pageName ?? null })),
    },
    tiktok: {
      configured: Boolean(c.tiktok.clientKey && c.tiktok.clientSecret),
      clientKey: c.tiktok.clientKey ?? null,
      redirectUri: tiktokRedirectUri(),
      accounts: list("tiktok"),
    },
  };
}

function accountKey(key: string | null | undefined): string {
  const k = key || DEFAULT_ACCOUNT;
  if (!isValidAccountKey(k)) throw new Error("Geçersiz kanal");
  return k;
}

// ---------------------------------------------------------------- Instagram

async function igGet(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !body || body.error) throw new Error(explainInstagramError(body, res.status));
  return body;
}

/** Yapıştırılan belirteci doğrular (profesyonel hesap + kullanıcı adı) ve kanala kaydeder. */
export async function connectInstagram(key: string | null | undefined, rawToken: string): Promise<SocialAccountSummary> {
  const k = accountKey(key);
  const token = cleanAccessToken(rawToken);
  if (!looksLikeInstagramToken(token)) throw new Error("Bu bir Instagram erişim belirtecine benzemiyor (Meta uygulama panelindeki “Belirteç oluştur”dan kopyalayın).");
  const me = await igGet(`${INSTAGRAM_GRAPH}/me?fields=user_id,username,account_type&access_token=${encodeURIComponent(token)}`);
  if (me.account_type && !/business|media_creator|creator/i.test(String(me.account_type)))
    throw new Error("Hesap profesyonel değil: Instagram › Ayarlar › Hesap türü › İşletme ya da İçerik üreticisi hesabına geçin.");
  const account: SocialAccount = {
    username: typeof me.username === "string" ? me.username : undefined,
    accountId: String(me.user_id ?? me.id ?? ""),
    accessToken: token,
    // Panelden üretilen belirteç 60 günlük; kesin süre ilk yenilemede gelir
    accessExpiresAt: Date.now() + 59 * 24 * 3600_000,
    connectedAt: new Date().toISOString(),
  };
  setAccount("instagram", k, account);
  return summary("instagram", k, account);
}

async function refreshInstagram(key: string, a: SocialAccount): Promise<SocialAccount> {
  const body = await igGet(`${INSTAGRAM_GRAPH}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(a.accessToken!)}`);
  const next: SocialAccount = {
    ...a,
    accessToken: String(body.access_token),
    accessExpiresAt: Date.now() + Number(body.expires_in || 5_184_000) * 1000,
  };
  setAccount("instagram", key, next);
  return next;
}

// ---------------------------------------------------------------- Facebook ile giriş (27.10.2026)

const FB_STATE_FILE = path.join(process.cwd(), "data", "sosyal-fb-state.json");

function setFbAccount(key: string, account: SocialAccount | null): void {
  const c = readConfig();
  const accounts = { ...c.facebook.accounts };
  if (account) accounts[key] = account;
  else delete accounts[key];
  c.facebook = { ...c.facebook, accounts };
  writeConfig(c);
}

export function saveFacebookApp(input: { appId: string; appSecret: string }): void {
  const c = readConfig();
  c.facebook = { ...c.facebook, appId: input.appId.trim(), appSecret: input.appSecret.trim() };
  writeConfig(c);
}

/** İzin adresi; state 15 dk tek kullanımlık saklanır. business=true: Business Manager rolü için business_management da istenir. */
export function facebookAuthUrl(key: string | null | undefined, business = false): string {
  const k = accountKey(key);
  const c = readConfig();
  if (!c.facebook.appId || !c.facebook.appSecret) throw new Error("Önce Meta App ID ve App Secret'ı kaydedin");
  const state = crypto.randomBytes(24).toString("base64url");
  fs.mkdirSync(path.dirname(FB_STATE_FILE), { recursive: true });
  fs.writeFileSync(FB_STATE_FILE, JSON.stringify({ state, key: k, exp: Date.now() + 15 * 60_000 }), { encoding: "utf8", mode: 0o600 });
  return buildFacebookAuthUrl({ appId: c.facebook.appId, redirectUri: facebookRedirectUri(), state, scopes: business ? FACEBOOK_SCOPES_BUSINESS : FACEBOOK_SCOPES });
}

function consumeFbState(state: string | null): string | null {
  try {
    const saved = JSON.parse(fs.readFileSync(FB_STATE_FILE, "utf8")) as { state: string; key: string; exp: number };
    fs.rmSync(FB_STATE_FILE, { force: true });
    if (!checkOAuthState(saved, state)) return null;
    return isValidAccountKey(saved.key) ? saved.key : null;
  } catch {
    return null;
  }
}

async function fbGet(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !body || body.error) throw new Error(explainFacebookError(body, res.status));
  return body;
}

const fbUrl = (p: string, q: Record<string, string>) => `${FACEBOOK_GRAPH}/${FACEBOOK_API_VERSION}/${p}?${new URLSearchParams(q).toString()}`;

/** Uzun ömürlü kullanıcı belirteci (fb_exchange_token; ~60 gün). Yenilemede de aynı çağrı kullanılır. */
async function fbExchange(appId: string, appSecret: string, token: string) {
  return parseFacebookToken(await fbGet(fbUrl("oauth/access_token", { grant_type: "fb_exchange_token", client_id: appId, client_secret: appSecret, fb_exchange_token: token })));
}

/** İzin dönüşü: kod → kısa belirteç → uzun belirteç → sayfa + Instagram işletme kimliği. Hesap adını döner. */
export async function finishFacebookAuth(code: string, state: string | null): Promise<string> {
  const key = consumeFbState(state);
  if (!key) throw new Error("Doğrulama (state) uyuşmadı ya da süresi doldu; bağlantıyı panelden yeniden başlatın");
  const c = readConfig();
  if (!c.facebook.appId || !c.facebook.appSecret) throw new Error("Meta uygulama bilgileri yok");
  const short = parseFacebookToken(await fbGet(fbUrl("oauth/access_token", { client_id: c.facebook.appId, redirect_uri: facebookRedirectUri(), client_secret: c.facebook.appSecret, code })));
  const long = await fbExchange(c.facebook.appId, c.facebook.appSecret, short.accessToken);
  const pagesBody = await fbGet(fbUrl("me/accounts", { fields: "id,name,instagram_business_account{id,username}", limit: "100", access_token: long.accessToken }));
  const page = pickInstagramPage(instagramPages(pagesBody), c.instagram.accounts[key]?.username);
  if (!page) throw new Error("Bu Facebook hesabının sayfalarında bağlı Instagram işletme/içerik üreticisi hesabı yok (Instagram › Ayarlar › Bağlı hesaplar › Facebook sayfası).");
  let scope = "";
  try {
    const perms = (await fbGet(fbUrl("me/permissions", { access_token: long.accessToken }))) as { data?: Array<{ permission?: string; status?: string }> };
    scope = (perms.data ?? []).filter((p) => p.status === "granted").map((p) => p.permission).join(",");
  } catch {
    /* izin listesi bilgi amaçlı */
  }
  setFbAccount(key, {
    username: page.igUsername,
    accountId: page.igUserId,
    accessToken: long.accessToken,
    accessExpiresAt: long.expiresAt,
    scope,
    pageId: page.pageId,
    pageName: page.pageName,
    connectedAt: new Date().toISOString(),
  });
  return page.igUsername ? `@${page.igUsername}` : "Instagram hesabı";
}

/** Reels müziği / Facebook Graph için erişim; bitişe 7 gün kala yeniler. Bağlı değilse null. */
export async function facebookAccess(key: string): Promise<{ token: string; igUserId: string; username: string; scope: string } | null> {
  const k = accountKey(key);
  const c = readConfig();
  let a = c.facebook.accounts[k];
  if (!a?.accessToken || !a.accountId) return null;
  if (needsRefresh(a.accessExpiresAt) && c.facebook.appId && c.facebook.appSecret) {
    try {
      const t = await fbExchange(c.facebook.appId, c.facebook.appSecret, a.accessToken);
      a = { ...a, accessToken: t.accessToken, accessExpiresAt: t.expiresAt };
      setFbAccount(k, a);
    } catch {
      /* eskisi kullanılır; süre dolarsa 190 hatası yeniden bağlanmayı söyler */
    }
  }
  return { token: a.accessToken!, igUserId: a.accountId!, username: a.username ?? "", scope: a.scope ?? "" };
}

export async function testFacebook(key: string): Promise<string> {
  const t = await facebookAccess(key);
  if (!t) throw new Error("Facebook ile bağlı değil");
  const me = await fbGet(fbUrl(t.igUserId, { fields: "username", access_token: t.token }));
  return String(me.username ?? "");
}

export function disconnectFacebook(key: string): void {
  setFbAccount(accountKey(key), null);
}

// ---------------------------------------------------------------- TikTok

export function saveTiktokClient(input: { clientKey: string; clientSecret: string }): void {
  const c = readConfig();
  c.tiktok = { ...c.tiktok, clientKey: input.clientKey.trim(), clientSecret: input.clientSecret.trim() };
  writeConfig(c);
}

/** İzin adresi; state + PKCE doğrulayıcısı 15 dk tek kullanımlık saklanır. */
export function tiktokAuthUrl(key: string | null | undefined): string {
  const k = accountKey(key);
  const c = readConfig();
  if (!c.tiktok.clientKey || !c.tiktok.clientSecret) throw new Error("Önce TikTok client key ve client secret'ı kaydedin");
  const state = crypto.randomBytes(24).toString("base64url");
  const verifier = newCodeVerifier();
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify({ state, verifier, key: k, exp: Date.now() + 15 * 60_000 }), { encoding: "utf8", mode: 0o600 });
  return buildTiktokAuthUrl({ clientKey: c.tiktok.clientKey, redirectUri: tiktokRedirectUri(), state, codeChallenge: tiktokCodeChallenge(verifier) });
}

function consumeTiktokState(state: string | null): { key: string; verifier: string } | null {
  try {
    const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as { state: string; verifier: string; key: string; exp: number };
    fs.rmSync(STATE_FILE, { force: true });
    if (!state || saved.exp < Date.now()) return null;
    const a = Buffer.from(state);
    const b = Buffer.from(saved.state);
    if (!(a.length === b.length && crypto.timingSafeEqual(a, b))) return null;
    return isValidAccountKey(saved.key) ? { key: saved.key, verifier: saved.verifier } : null;
  } catch {
    return null;
  }
}

async function tiktokTokenRequest(params: Record<string, string>) {
  const res = await fetch(TIKTOK_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: new URLSearchParams(params).toString(),
  });
  return parseTiktokToken(((await res.json().catch(() => ({}))) as Record<string, unknown>) ?? {});
}

async function tiktokDisplayName(accessToken: string): Promise<string | undefined> {
  try {
    const res = await fetch(TIKTOK_USER_INFO, { headers: { Authorization: `Bearer ${accessToken}` } });
    const body = (await res.json()) as { data?: { user?: { display_name?: string } } };
    return body.data?.user?.display_name;
  } catch {
    return undefined;
  }
}

/** İzin dönüşü: kodu belirteçlere çevirir, hesap adını kaydeder. Hesap adını döner. */
export async function finishTiktokAuth(code: string, state: string | null): Promise<string> {
  const saved = consumeTiktokState(state);
  if (!saved) throw new Error("Doğrulama (state) uyuşmadı ya da süresi doldu; bağlantıyı panelden yeniden başlatın");
  const c = readConfig();
  if (!c.tiktok.clientKey || !c.tiktok.clientSecret) throw new Error("TikTok istemci bilgileri yok");
  const t = await tiktokTokenRequest({
    client_key: c.tiktok.clientKey,
    client_secret: c.tiktok.clientSecret,
    code,
    grant_type: "authorization_code",
    redirect_uri: tiktokRedirectUri(),
    code_verifier: saved.verifier,
  });
  const username = await tiktokDisplayName(t.accessToken);
  setAccount("tiktok", saved.key, {
    username,
    accountId: t.openId,
    accessToken: t.accessToken,
    refreshToken: t.refreshToken,
    accessExpiresAt: t.accessExpiresAt,
    refreshExpiresAt: t.refreshExpiresAt,
    scope: t.scope,
    connectedAt: new Date().toISOString(),
  });
  return username || "TikTok hesabı";
}

async function refreshTiktok(key: string, a: SocialAccount): Promise<SocialAccount> {
  const c = readConfig();
  if (!c.tiktok.clientKey || !c.tiktok.clientSecret || !a.refreshToken) throw new Error("TikTok yeniden bağlanmalı");
  const t = await tiktokTokenRequest({ client_key: c.tiktok.clientKey, client_secret: c.tiktok.clientSecret, grant_type: "refresh_token", refresh_token: a.refreshToken });
  const next: SocialAccount = { ...a, accessToken: t.accessToken, refreshToken: t.refreshToken || a.refreshToken, accessExpiresAt: t.accessExpiresAt, refreshExpiresAt: t.refreshExpiresAt, scope: t.scope || a.scope };
  setAccount("tiktok", key, next);
  return next;
}

// ---------------------------------------------------------------- ortak

/** Yükleme kodu için geçerli erişim belirteci (gerekirse yeniler). Bağlı değilse null. */
/** Uzak paylaşım sunucusuna gidecek belirteçler (remote-poster.ts). Yalnız belirteci olan hesaplar. */
export function socialAccountsForRemote(): import("@/lib/remote-poster").RemoteAccounts {
  const c = readConfig();
  const instagram: import("@/lib/remote-poster").RemoteAccounts["instagram"] = {};
  for (const [k, a] of Object.entries(c.instagram.accounts)) {
    if (a.accessToken && a.accountId) instagram[k] = { token: a.accessToken, accountId: a.accountId, accessExpiresAt: a.accessExpiresAt };
  }
  const accounts: import("@/lib/remote-poster").RemoteAccounts["tiktok"]["accounts"] = {};
  for (const [k, a] of Object.entries(c.tiktok.accounts)) {
    if (a.accessToken)
      accounts[k] = { accessToken: a.accessToken, refreshToken: a.refreshToken, accessExpiresAt: a.accessExpiresAt, refreshExpiresAt: a.refreshExpiresAt, scope: a.scope };
  }
  return { instagram, tiktok: { clientKey: c.tiktok.clientKey, clientSecret: c.tiktok.clientSecret, accounts } };
}

/** Uzak sunucunun yenilediği (daha geç biten) belirteçleri yerele yazar. Yazılan hesap sayısını döner. */
export function adoptRemoteTokens(newer: ReturnType<typeof import("@/lib/remote-poster").newerRemoteTokens>): number {
  let n = 0;
  const c = readConfig();
  for (const [k, a] of Object.entries(newer.instagram)) {
    const l = c.instagram.accounts[k];
    if (!l) continue;
    c.instagram.accounts[k] = { ...l, accessToken: a.token, accessExpiresAt: a.accessExpiresAt };
    n++;
  }
  for (const [k, a] of Object.entries(newer.tiktok)) {
    const l = c.tiktok.accounts[k];
    if (!l) continue;
    c.tiktok.accounts[k] = { ...l, accessToken: a.accessToken, refreshToken: a.refreshToken || l.refreshToken, accessExpiresAt: a.accessExpiresAt, refreshExpiresAt: a.refreshExpiresAt ?? l.refreshExpiresAt, scope: a.scope || l.scope };
    n++;
  }
  if (n) writeConfig(c);
  return n;
}

export async function socialAccessToken(platform: SocialPlatform, key: string): Promise<{ token: string; accountId: string; scope: string; username: string } | null> {
  const k = accountKey(key);
  let a = readConfig()[platform].accounts[k];
  if (!a?.accessToken) return null;
  if (platform === "tiktok" && needsRefresh(a.accessExpiresAt, Date.now(), 5 * 60_000)) a = await refreshTiktok(k, a);
  if (platform === "instagram" && needsRefresh(a.accessExpiresAt)) a = await refreshInstagram(k, a).catch(() => a);
  return { token: a.accessToken!, accountId: a.accountId ?? "", scope: a.scope ?? "", username: a.username ?? "" };
}

/** Bağlantıyı dener (Instagram: /me, TikTok: belirteç yenileme + kullanıcı bilgisi); kullanıcı adını döner. */
export async function testSocial(platform: SocialPlatform, key: string): Promise<string> {
  const t = await socialAccessToken(platform, key);
  if (!t) throw new Error("Bağlı değil");
  if (platform === "instagram") {
    const me = await igGet(`${INSTAGRAM_GRAPH}/me?fields=username&access_token=${encodeURIComponent(t.token)}`);
    return String(me.username ?? "");
  }
  return (await tiktokDisplayName(t.token)) ?? "TikTok hesabı";
}

export function disconnectSocial(platform: SocialPlatform, key: string): void {
  setAccount(platform, accountKey(key), null);
}
