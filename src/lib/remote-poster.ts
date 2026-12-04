import crypto from "node:crypto";

/**
 * Uzak paylaşım sunucusu (yulee.com.tr, `uzak-paylasim/`) ile panel arasındaki saf kurallar (25.10.2026).
 * İmza biçimi sunucudaki `uzak-paylasim/ortak.js` ile birebir aynı: hex(HMAC-SHA256(anahtar, `${zaman}\n${YÖNTEM}\n${yol}`)).
 */

export const REMOTE_WINDOW_MS = 48 * 3600_000;
/** Saatine bundan az kalan gönderi uzağa yüklenmez; panel kendisi gönderir (yükleme yarışmasın). */
export const REMOTE_MIN_LEAD_MS = 5 * 60_000;

export function signRemote(secret: string, time: string, method: string, path: string): string {
  return crypto.createHmac("sha256", secret).update(`${time}\n${method.toUpperCase()}\n${path}`).digest("hex");
}

export function remoteHeaders(secret: string, method: string, path: string, now = Date.now()): Record<string, string> {
  const time = String(now);
  return { "x-uzak-zaman": time, "x-uzak-imza": signRemote(secret, time, method, path) };
}

export function newRemoteSecret(): string {
  return crypto.randomBytes(32).toString("hex");
}

/** Plan kimliği → uzak kayıt kimliği (sabit; aynı plan iki kez yüklenmez). */
export function remoteItemId(p: { platform: string; projectId: string; slug: string }): string {
  return crypto.createHash("sha256").update(`${p.platform}|${p.projectId}|${p.slug}`).digest("hex").slice(0, 32);
}

export function remoteMediaName(id: string, file: string): string {
  return `${id}.${/\.jpe?g$/i.test(file) ? "jpg" : "mp4"}`;
}

/** Adres: https zorunlu (yerel deneme için http://127.0.0.1 / localhost serbest); sondaki / atılır. */
export function normalizeRemoteUrl(raw: string): string | null {
  const s = raw.trim().replace(/\/+$/, "");
  try {
    const u = new URL(s);
    if (u.protocol === "https:") return s;
    if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return s;
    return null;
  } catch {
    return null;
  }
}

export interface RemotePlanLike {
  platform: "instagram" | "tiktok";
  kind?: "reel" | "story";
  status: string;
  publishAt: string;
  remote?: { id: string; publishAt: string } | null;
}

/** Uzağa yüklenecekler: planlı, henüz yüklenmemiş, saati 5 dk–48 sa arası. */
export function plansToUpload<T extends RemotePlanLike>(plans: T[], now = Date.now(), windowMs = REMOTE_WINDOW_MS): T[] {
  return plans
    .filter((p) => p.status === "planned" && !p.remote)
    .filter((p) => {
      const t = Date.parse(p.publishAt);
      return Number.isFinite(t) && t - now >= REMOTE_MIN_LEAD_MS && t - now <= windowMs;
    })
    .sort((a, b) => Date.parse(a.publishAt) - Date.parse(b.publishAt));
}

/** Uzağa yüklenmiş ama saati panelde değişmiş (yeniden planlanmış) olanlar. */
export function plansToReschedule<T extends RemotePlanLike>(plans: T[]): T[] {
  return plans.filter((p) => p.status === "planned" && p.remote && p.remote.publishAt !== p.publishAt);
}

export interface RemoteAccounts {
  instagram: Record<string, { token: string; accountId: string; accessExpiresAt?: number }>;
  tiktok: {
    clientKey?: string;
    clientSecret?: string;
    accounts: Record<string, { accessToken: string; refreshToken?: string; accessExpiresAt?: number; refreshExpiresAt?: number; scope?: string }>;
  };
}

/** Uzaktaki hesaplardan, yereldekinden daha geç biten belirteçler (sunucu yenilemiş olabilir). */
export function newerRemoteTokens(
  local: RemoteAccounts,
  remote: Partial<RemoteAccounts> | null | undefined
): { instagram: RemoteAccounts["instagram"]; tiktok: RemoteAccounts["tiktok"]["accounts"] } {
  const out = { instagram: {} as RemoteAccounts["instagram"], tiktok: {} as RemoteAccounts["tiktok"]["accounts"] };
  for (const [k, a] of Object.entries(remote?.instagram ?? {})) {
    const l = local.instagram[k];
    if (l && a?.token && (a.accessExpiresAt ?? 0) > (l.accessExpiresAt ?? 0) && a.token !== l.token) out.instagram[k] = a;
  }
  for (const [k, a] of Object.entries(remote?.tiktok?.accounts ?? {})) {
    const l = local.tiktok.accounts[k];
    if (l && a?.accessToken && (a.accessExpiresAt ?? 0) > (l.accessExpiresAt ?? 0) && a.accessToken !== l.accessToken) out.tiktok[k] = a;
  }
  return out;
}
