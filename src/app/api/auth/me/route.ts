import { NextResponse } from "next/server";
import { publicUser } from "@/server/auth/store";
import { currentUser } from "@/server/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await currentUser();
  return NextResponse.json({ ok: true, data: { user: user ? publicUser(user) : null } });
}
