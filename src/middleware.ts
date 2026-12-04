import { NextResponse, type NextRequest } from "next/server";
import { allowedForRole, isAllowedHost, isPublicPath, isSameOrigin } from "@/lib/auth-policy";
import fs from "node:fs";
import path from "node:path";
import { SESSION_COOKIE, createSessionToken, hasUsers, listUsers, sessionMaxAgeSeconds, userFromToken, verifyLocalKey } from "@/server/auth/store";

function girissizYerel(host: string | null): boolean {
  if (process.env.TVS_GIRISSIZ === "0") return false;
  const h = String(host || "").replace(/:\d+$/, "").toLowerCase();
  if (h !== "localhost" && h !== "127.0.0.1" && h !== "[::1]") return false;
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", "ag-erisimi.json"), "utf8")).lan !== true;
  } catch {
    return true;
  }
}

/**
 * Tum panel istekleri: ev agi disi Host → 403, durum degistiren istekte baska koken → 403 (CSRF),
 * oturum yoksa sayfa → /giris, API → 401, rol yetmiyorsa 403. Yerel betikler x-panel-key ile girer.
 */
export const config = {
  runtime: "nodejs",
  matcher: ["/((?!_next/static|_next/image).*)"],
};

const READ = new Set(["GET", "HEAD", "OPTIONS"]);

const UPLOAD_ROUTES = [/\/longform\/(images|voice|flow-prompts)$/, /\/upload-character$/, /^\/api\/brand$/, /\/setup\/upload$/, /\/longform\/publish$/, /^\/api\/voicestudio\/upload$/, /^\/api\/voice\/references$/, /^\/api\/voice\/convert$/, /^\/api\/kutuphane$/, /^\/api\/yerel-kanal$/];

function maxBodyBytes(pathname: string): number {
  if (UPLOAD_ROUTES.some((r) => r.test(pathname))) return 4 * 1024 * 1024 * 1024; // ses/video dosyalari
  return 25 * 1024 * 1024;
}

function deny(req: NextRequest, status: number, message: string) {
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: message }, { status });
  }
  return new NextResponse(message, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const host = req.headers.get("host");

  if (!isAllowedHost(host)) return deny(req, 403, "Bu panel yalnızca bu bilgisayardan ve ev ağından açılabilir.");

  if (!READ.has(req.method)) {
    if (req.headers.get("sec-fetch-site") === "cross-site" || !isSameOrigin({ origin: req.headers.get("origin"), referer: req.headers.get("referer"), host })) {
      return deny(req, 403, "Başka bir siteden gelen istek engellendi.");
    }
    // Govde boyutu: dosya yuklemeleri buyuk olabilir, digerleri kucuk.
    const length = Number(req.headers.get("content-length") || 0);
    if (length > maxBodyBytes(pathname)) return deny(req, 413, "İstek çok büyük");
  }

  // Yerel betik anahtari (yalnizca bu bilgisayardaki data/yerel-anahtar dosyasini okuyabilen)
  if (verifyLocalKey(req.headers.get("x-panel-key"))) return NextResponse.next();

  // 19.11 Emre ("kullanici adi sifreyi unutuyorum"): ag erisimi KAPALIYKEN (panel yalniz 127.0.0.1'i dinler) bu bilgisayardan
  // gelen istege ilk yonetici adina 10 yillik oturum verilir, giris ekrani cikmaz. Ag erisimi acilirsa giris geri gelir. TVS_GIRISSIZ=0 kapatir.
  if (girissizYerel(host) && !userFromToken(req.cookies.get(SESSION_COOKIE)?.value)) {
    const admin = listUsers().find((u) => u.role === "admin");
    if (admin) {
      const token = createSessionToken(admin, 3650);
      const headers = new Headers(req.headers);
      headers.set("cookie", [req.headers.get("cookie"), `${SESSION_COOKIE}=${token}`].filter(Boolean).join("; "));
      const res = pathname === "/giris" ? NextResponse.redirect(new URL("/", req.url)) : NextResponse.next({ request: { headers } });
      res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: sessionMaxAgeSeconds(3650) });
      return res;
    }
  }

  if (isPublicPath(pathname)) return NextResponse.next();

  const user = userFromToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    if (pathname.startsWith("/api/")) return deny(req, 401, hasUsers() ? "Oturum açın" : "Önce yönetici hesabı oluşturun");
    const url = req.nextUrl.clone();
    url.pathname = "/giris";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }

  if (pathname.startsWith("/api/") && !allowedForRole(user.role, req.method, pathname)) {
    return deny(req, 403, "Bu işlem için yetkiniz yok");
  }
  if (!pathname.startsWith("/api/") && pathname.startsWith("/settings/kullanicilar") && user.role !== "admin") {
    return deny(req, 403, "Bu sayfa yalnızca yöneticiye açık");
  }

  const res = NextResponse.next();
  res.headers.set("x-panel-user", user.username);
  return res;
}
