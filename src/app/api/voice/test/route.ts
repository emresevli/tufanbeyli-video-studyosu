import { z } from "zod";
import { errorResponse } from "@/server/lib/api";
import { synthesizeVoiceTest } from "@/server/services/voice-lab";

export const runtime = "nodejs";
export const maxDuration = 600;

const bodySchema = z.object({
  text: z.string().min(1).max(1200),
  voice: z.string().min(1).max(60),
  settings: z.record(z.string(), z.unknown()).default({}),
});

/** Deneme okuma: wav doner; X-Seconds / X-Words basliklarinda sure ve kelime. */
export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await request.json());
    const { wav, seconds, words } = await synthesizeVoiceTest({ text: body.text, voice: body.voice, settings: body.settings });
    return new Response(new Uint8Array(wav), {
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "no-store",
        "X-Seconds": seconds.toFixed(2),
        "X-Words": String(words),
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
