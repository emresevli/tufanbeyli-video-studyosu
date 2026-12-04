/**
 * Panel erisim kurallari (saf; middleware ve testler kullanir).
 * - Yalnizca bu PC ve ev agi: Host basligi loopback / ozel IPv4 / tek etiketli makine adi / .local olmali
 *   (DNS rebinding ile disaridan bir alan adinin panele yonlenmesi engellenir).
 * - Durum degistiren istekler ayni kokenden gelmeli (CSRF).
 * - Roller: izleyici yalniz okur; duzenleyici uretir; yonetici ayar/anahtar/kullanici yonetir.
 */

export type PanelRole = "admin" | "editor" | "viewer";

export function hostnameOf(hostHeader: string | null | undefined): string {
  const h = (hostHeader || "").trim().toLowerCase();
  if (!h) return "";
  if (h.startsWith("[")) return h.slice(1, h.indexOf("]") > 0 ? h.indexOf("]") : undefined);
  return h.replace(/:\d+$/, "");
}

export function isPrivateIPv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if ([m[1], m[2], m[3], m[4]].some((x) => Number(x) > 255)) return false;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

export function isAllowedHost(hostHeader: string | null | undefined): boolean {
  const host = hostnameOf(hostHeader);
  if (!host) return false;
  if (host === "localhost" || host === "::1" || host.endsWith(".localhost")) return true;
  if (isPrivateIPv4(host)) return true;
  if (/^[a-z0-9-]{1,63}$/.test(host)) return true; // makine adi (DESKTOP-ABC), disaridan alinamaz
  if (/^[a-z0-9-]{1,63}\.local$/.test(host)) return true; // mDNS
  return false;
}

/** Tarayici istegi ayni kokenden mi (Origin yoksa Referer'e bakilir; ikisi de yoksa tarayici disi istek). */
export function isSameOrigin(input: { origin: string | null; referer: string | null; host: string | null }): boolean {
  const host = (input.host || "").toLowerCase();
  const src = input.origin && input.origin !== "null" ? input.origin : input.referer;
  if (!src) return input.origin !== "null";
  try {
    return new URL(src).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

const PUBLIC_PAGES = ["/giris"];
// /api/youtube/callback: Google izin donusu. Masaustu uygulamasinda izin sayfasi sistem tarayicisinda acilir ve orada panel
// oturum cerezi yoktur; donus, oturum acmis yoneticinin /api/youtube/auth ile urettigi tek kullanimlik "state" ile korunur.
// /api/social/tiktok/callback: TikTok izin dönüşü, aynı gerekçe (state + PKCE korur).
const PUBLIC_API = ["/api/auth/login", "/api/auth/setup", "/api/auth/status", "/api/youtube/callback", "/api/social/tiktok/callback", "/api/social/facebook/callback"];

export function isPublicPath(pathname: string): boolean {
  if (pathname.startsWith("/_next/") || pathname === "/favicon.ico" || pathname === "/icon.svg" || pathname === "/apple-icon.png" || pathname.startsWith("/fonts/")) return true;
  if (PUBLIC_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;
  return PUBLIC_API.includes(pathname);
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Yalniz yoneticinin degistirebilecegi yerler (anahtarlar, baglantilar, kullanicilar, sistem). */
const ADMIN_WRITE_PREFIXES = ["/api/settings", "/api/youtube", "/api/social", "/api/setup", "/api/auth/users", "/api/system"];
/** Okumasi bile yonetici isteyenler. */
const ADMIN_READ_PREFIXES = ["/api/auth/users"];

export function allowedForRole(role: PanelRole, method: string, pathname: string): boolean {
  const m = method.toUpperCase();
  if (pathname === "/api/auth/logout" || pathname === "/api/auth/me" || pathname === "/api/auth/password") return true;
  if (role === "admin") return true;
  if (ADMIN_READ_PREFIXES.some((p) => pathname.startsWith(p))) return false;
  if (READ_METHODS.has(m)) return true;
  if (role === "viewer") return false;
  // editor: uretim serbest; ayar / anahtar / kullanici degisikligi yonetici isi
  return !ADMIN_WRITE_PREFIXES.some((p) => pathname.startsWith(p));
}

/** Girisi sonrasi donus adresi: yalniz panel ici yol (acik yonlendirme engeli). */
export function safeNextPath(next: string | null | undefined): string {
  const n = (next || "").trim();
  if (!n.startsWith("/") || n.startsWith("//") || n.startsWith("/\\") || n.startsWith("/giris")) return "/";
  return n.slice(0, 500);
}
