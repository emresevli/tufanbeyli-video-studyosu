import { NextResponse } from "next/server";
import { z } from "zod";
import { ROLES, createUser, listUsers, publicUser } from "@/server/auth/store";
import { fail } from "@/server/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Yalniz yonetici (middleware kontrol eder). */
export async function GET() {
  return NextResponse.json({ ok: true, data: { users: listUsers().map(publicUser) } });
}

const schema = z.object({
  username: z.string().min(3).max(32),
  displayName: z.string().max(60).optional(),
  password: z.string().min(1).max(200),
  role: z.enum(ROLES),
});

export async function POST(request: Request) {
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Eksik bilgi");
  try {
    createUser(body.data);
    return NextResponse.json({ ok: true, data: { users: listUsers().map(publicUser) } });
  } catch (err) {
    return fail(400, err instanceof Error ? err.message : "Eklenemedi");
  }
}
