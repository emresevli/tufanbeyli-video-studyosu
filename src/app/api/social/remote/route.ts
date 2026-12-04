import { z } from "zod";
import { handle } from "@/server/lib/api";
import {
  remotePosterQueue,
  remotePosterSecret,
  remotePosterStatus,
  saveRemotePoster,
  syncRemotePoster,
  testRemotePoster,
} from "@/server/services/remote-poster";

export const runtime = "nodejs";

/** Uzak paylaşım sunucusu durumu (yulee.com.tr). ?anahtar=1: cPanel'e girilecek anahtar (yalnız yönetici; /api/social yazma politikası). */
export async function GET(request: Request) {
  return handle(async () => {
    const url = new URL(request.url);
    const status = remotePosterStatus();
    const queue = url.searchParams.get("kuyruk") === "1" && status.url ? await remotePosterQueue().catch(() => null) : null;
    return { ...status, queue };
  });
}

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), url: z.string().max(300).optional(), enabled: z.boolean().optional() }),
  z.object({ action: z.literal("secret"), regenerate: z.boolean().optional() }),
  z.object({ action: z.literal("test") }),
  z.object({ action: z.literal("sync") }),
]);

/** save {url?, enabled?} · secret {regenerate?} → anahtar · test → bağlantı özeti · sync → şimdi eşitle */
export async function POST(request: Request) {
  return handle(async () => {
    const body = schema.parse(await request.json());
    if (body.action === "save") return saveRemotePoster(body);
    if (body.action === "secret") return { secret: remotePosterSecret(body.regenerate === true) };
    if (body.action === "test") return { message: await testRemotePoster() };
    const r = await syncRemotePoster();
    return { result: r, status: remotePosterStatus() };
  });
}
