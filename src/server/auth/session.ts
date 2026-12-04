import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE, createSessionToken, publicUser, sessionDays, sessionMaxAgeSeconds, userFromToken, type PanelUser } from "@/server/auth/store";

/**
 * Oturum cerezi: HttpOnly, SameSite=Lax (baska siteden gelen istekte gonderilmez).
 * remember=true: 30 gun kalici cerez (uygulama kapanip acilinca giris acik kalir).
 * remember=false: maxAge yok = oturum cerezi, uygulama/tarayici kapaninca silinir.
 */
export function withSession(res: NextResponse, user: PanelUser, { remember = true }: { remember?: boolean } = {}): NextResponse {
  const days = sessionDays(remember);
  res.cookies.set(SESSION_COOKIE, createSessionToken(user, days), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    ...(remember ? { maxAge: sessionMaxAgeSeconds(days) } : {}),
  });
  return res;
}

export function clearSession(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  return res;
}

export async function currentUser(): Promise<PanelUser | null> {
  const jar = await cookies();
  return userFromToken(jar.get(SESSION_COOKIE)?.value);
}

export function okUser(user: PanelUser) {
  return NextResponse.json({ ok: true, data: { user: publicUser(user) } });
}

export function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
}
