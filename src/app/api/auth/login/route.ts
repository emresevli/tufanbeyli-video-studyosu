import { z } from "zod";
import { clearLoginFailures, hashPassword, listUsers, loginAllowed, normalizeUsername, noteLoginFailure, verifyPassword } from "@/server/auth/store";
import { fail, okUser, withSession } from "@/server/auth/session";

export const runtime = "nodejs";

const schema = z.object({ username: z.string().min(1).max(64), password: z.string().min(1).max(200), remember: z.boolean().optional() });

// Kullanici yoksa da ayni scrypt suresi harcansin (kullanici adi tahmini zorlassin).
let dummyHash: string | null = null;

export async function POST(request: Request) {
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Kullanıcı adı ve şifre gerekli");
  const username = normalizeUsername(body.data.username);
  if (!loginAllowed(username)) return fail(429, "Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.");
  const user = listUsers().find((u) => u.username === username);
  if (!dummyHash) dummyHash = hashPassword("bos-kullanici-sifresi-1");
  const ok = verifyPassword(body.data.password, user ? user.passwordHash : dummyHash);
  if (!user || !ok) {
    noteLoginFailure(username);
    return fail(401, "Kullanıcı adı veya şifre yanlış");
  }
  clearLoginFailures(username);
  return withSession(okUser(user), user, { remember: body.data.remember !== false });
}
