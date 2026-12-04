import { NextResponse } from "next/server";
import { consumeState, finishYoutubeAuth, youtubeRedirectUri } from "@/server/services/youtube";
import { SESSION_COOKIE, userFromToken } from "@/server/auth/store";

export const runtime = "nodejs";

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Oturumu olmayan tarayici (masaustu uygulamasi izin sayfasini sistem tarayicisinda acar) icin sade sonuc sayfasi:
 * panel sayfalari orada giris ister. Kurulum sihirbazi ve kanal sayfasi baglantiyi kendisi gorur.
 */
function resultPage(ok: boolean, message: string): Response {
  const title = ok ? "YouTube bağlandı" : "YouTube bağlanamadı";
  const color = ok ? "#10b981" : "#ef4444";
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Tufanbeyli Video Stüdyosu</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f172a;color:#e2e8f0;font:15px/1.5 "Segoe UI",system-ui,sans-serif}
main{max-width:460px;padding:28px 30px;border:1px solid #1e293b;border-radius:18px;background:#111827}
h1{margin:0 0 8px;font-size:20px;color:${color}}p{margin:6px 0;color:#94a3b8}</style></head>
<body><main><h1>${title}</h1><p>${escapeHtml(message)}</p>
<p>Bu sekmeyi kapatıp Tufanbeyli Video Stüdyosu'na dönebilirsiniz.${ok ? " Kurulum sihirbazı bağlantıyı kendisi görüp devam eder." : " Bağlantıyı uygulamadan yeniden başlatın."}</p></main></body></html>`;
  return new Response(html, { status: ok ? 200 : 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/** Google izin sonrasi donus: kodu anahtara cevirir, kanal adini kaydeder. Oturumsuz da acik (bkz. auth-policy PUBLIC_API). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  // Panel ev agina acikken (-H 0.0.0.0) request.url "http://0.0.0.0:3333" oluyor ve tarayici oraya gidemiyordu:
  // donus her zaman sabit localhost adresine.
  const origin = new URL(youtubeRedirectUri()).origin;
  const cookie = request.headers.get("cookie") ?? "";
  const token = cookie
    .split(/;\s*/)
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  const signedIn = Boolean(userFromToken(token ? decodeURIComponent(token) : undefined));
  const fail = (message: string) =>
    signedIn ? NextResponse.redirect(`${origin}/settings/youtube?error=${encodeURIComponent(message)}`) : resultPage(false, message);

  const code = url.searchParams.get("code");
  const denied = url.searchParams.get("error");
  const accountKey = consumeState(url.searchParams.get("state"));
  if (!accountKey) return fail("Doğrulama (state) uyuşmadı; bağlantıyı panelden yeniden başlatın");
  if (denied || !code) return fail(denied || "Kod gelmedi");
  try {
    const channel = await finishYoutubeAuth(code, origin, accountKey);
    if (!signedIn) return resultPage(true, channel ? `Kanal: ${channel}` : "İzin kaydedildi.");
    return NextResponse.redirect(`${origin}/settings/youtube?ok=1${channel ? `&channel=${encodeURIComponent(channel)}` : ""}`);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}
