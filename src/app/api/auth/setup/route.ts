import crypto from "node:crypto";
import { z } from "zod";
import { createUser, hasUsers, setupCode } from "@/server/auth/store";
import { fail, okUser, withSession } from "@/server/auth/session";

export const runtime = "nodejs";

const schema = z.object({
  code: z.string().min(6).max(40),
  username: z.string().min(3).max(32),
  displayName: z.string().max(60).optional(),
  password: z.string().min(1).max(200),
});

/** Ilk yonetici: yalniz hic kullanici yokken ve BASLAT penceresindeki kurulum koduyla. */
export async function POST(request: Request) {
  if (hasUsers()) return fail(409, "Kurulum zaten yapılmış");
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Eksik bilgi");
  const code = setupCode() || "";
  const a = Buffer.from(body.data.code.replace(/\s+/g, ""));
  const b = Buffer.from(code);
  if (!code || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return fail(403, "Kurulum kodu yanlış (BASLAT penceresine bakın)");
  }
  try {
    const user = createUser({ username: body.data.username, displayName: body.data.displayName, password: body.data.password, role: "admin" });
    return withSession(okUser(user), user);
  } catch (err) {
    return fail(400, err instanceof Error ? err.message : "Oluşturulamadı");
  }
}
