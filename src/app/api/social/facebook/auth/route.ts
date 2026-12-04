import { NextResponse } from "next/server";
import { facebookAuthUrl, facebookRedirectUri } from "@/server/services/social";

export const runtime = "nodejs";

/** Facebook izin ekranına yönlendirir. ?kanal=<panel kanal kimliği>; ?business=1 → business_management izni de istenir. */
export async function GET(request: Request) {
  const origin = new URL(facebookRedirectUri()).origin;
  try {
    const q = new URL(request.url).searchParams;
    return NextResponse.redirect(facebookAuthUrl(q.get("kanal"), q.get("business") === "1"));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.redirect(`${origin}/settings/sosyal?error=${encodeURIComponent(message)}`);
  }
}
