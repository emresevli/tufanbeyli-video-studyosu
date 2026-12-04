import { NextResponse } from "next/server";
import { z } from "zod";
import { ROLES, deleteUser, listUsers, publicUser, updateUser } from "@/server/auth/store";
import { currentUser, fail } from "@/server/auth/session";

export const runtime = "nodejs";

type Params = { params: Promise<{ userId: string }> };

const schema = z.object({
  role: z.enum(ROLES).optional(),
  password: z.string().min(1).max(200).optional(),
  displayName: z.string().max(60).optional(),
});

/** Rol / sifre sifirlama / ad (yalniz yonetici). */
export async function PUT(request: Request, { params }: Params) {
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Eksik bilgi");
  try {
    updateUser((await params).userId, body.data);
    return NextResponse.json({ ok: true, data: { users: listUsers().map(publicUser) } });
  } catch (err) {
    return fail(400, err instanceof Error ? err.message : "Güncellenemedi");
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  const { userId } = await params;
  const me = await currentUser();
  if (me?.id === userId) return fail(400, "Kendi hesabınızı silemezsiniz");
  try {
    deleteUser(userId);
    return NextResponse.json({ ok: true, data: { users: listUsers().map(publicUser) } });
  } catch (err) {
    return fail(400, err instanceof Error ? err.message : "Silinemedi");
  }
}
