import { NextResponse } from "next/server";
import { tiktokAuthUrl, tiktokRedirectUri } from "@/server/services/social";

export const runtime = "nodejs";

/** TikTok izin ekranına yönlendirir. ?kanal=<panel kanal kimliği>: bağlantı o kanala yazılır. */
export async function GET(request: Request) {
  // ev ağı modunda request.url "0.0.0.0" olabiliyor; dönüşler hep sabit localhost adresine (YouTube ile aynı)
  const origin = new URL(tiktokRedirectUri()).origin;
  try {
    return NextResponse.redirect(tiktokAuthUrl(new URL(request.url).searchParams.get("kanal")));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.redirect(`${origin}/settings/sosyal?error=${encodeURIComponent(message)}`);
  }
}
