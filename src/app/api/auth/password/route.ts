import { z } from "zod";
import { updateUser, verifyPassword } from "@/server/auth/store";
import { currentUser, fail, okUser, withSession } from "@/server/auth/session";

export const runtime = "nodejs";

const schema = z.object({ current: z.string().min(1).max(200), next: z.string().min(1).max(200) });

/** Kendi sifreni degistir (eski oturumlar kapanir, bu oturum yenilenir). */
export async function PUT(request: Request) {
  const user = await currentUser();
  if (!user) return fail(401, "Oturum açın");
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Eksik bilgi");
  if (!verifyPassword(body.data.current, user.passwordHash)) return fail(403, "Mevcut şifre yanlış");
  try {
    const next = updateUser(user.id, { password: body.data.next });
    return withSession(okUser(next), next);
  } catch (err) {
    return fail(400, err instanceof Error ? err.message : "Değiştirilemedi");
  }
}
