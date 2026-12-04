import { NextResponse } from "next/server";
import { clearSession } from "@/server/auth/session";

export const runtime = "nodejs";

export async function POST() {
  return clearSession(NextResponse.json({ ok: true, data: { loggedOut: true } }));
}
