import { z } from "zod";
import { handle } from "@/server/lib/api";
import { restartVoiceServer, startVoiceServer, voiceServerStatus } from "@/server/services/voice-servers";

export const runtime = "nodejs";

/** Ses sunuculari: Chatterbox (3901) ve Seed-VC (3902) durumu. */
export async function GET() {
  return handle(async () => ({ servers: await voiceServerStatus() }));
}

const bodySchema = z.object({
  server: z.enum(["chatterbox", "seedvc"]),
  action: z.enum(["start", "restart"]).default("start"),
});

/**
 * Sunucuyu baslatir ya da yeniden baslatir (yalniz yonetici: /api/system yazma yetkisi).
 * restart arka planda yurur; durum GET /api/system/services icindeki `restart` alaninda.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const { server, action } = bodySchema.parse(await request.json());
    const result = action === "restart" ? await restartVoiceServer(server) : await startVoiceServer(server);
    return { ...result, servers: await voiceServerStatus() };
  });
}
