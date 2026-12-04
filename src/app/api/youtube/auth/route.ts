import { NextResponse } from "next/server";
import { youtubeAuthUrl, youtubeRedirectUri } from "@/server/services/youtube";
import { DEFAULT_ACCOUNT } from "@/lib/youtube-accounts";

export const runtime = "nodejs";

/** Google izin ekranina yonlendirir. ?kanal=<panel kanal kimligi>: baglanti o kanala yazilir. */
export async function GET(request: Request) {
  // request.url ev agi modunda "0.0.0.0" olabiliyor; donusler hep sabit localhost adresine.
  const origin = new URL(youtubeRedirectUri()).origin;
  try {
    const key = new URL(request.url).searchParams.get("kanal") || DEFAULT_ACCOUNT;
    return NextResponse.redirect(youtubeAuthUrl(origin, key));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.redirect(`${origin}/settings/youtube?error=${encodeURIComponent(message)}`);
  }
}
