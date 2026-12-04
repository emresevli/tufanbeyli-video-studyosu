import { NextResponse } from "next/server";
import { hasUsers, publicUser } from "@/server/auth/store";
import { currentUser } from "@/server/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Giris ekrani: kurulum gerekli mi, oturum acik mi. */
export async function GET() {
  const user = await currentUser();
  return NextResponse.json({ ok: true, data: { hasUsers: hasUsers(), user: user ? publicUser(user) : null } });
}
