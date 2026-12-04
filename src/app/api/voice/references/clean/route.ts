import { z } from "zod";
import { handle } from "@/server/lib/api";
import { cleanReferenceVoice } from "@/server/services/voice-lab";

export const runtime = "nodejs";

const bodySchema = z.object({ id: z.string().min(1).max(60), name: z.string().max(60).optional() });

/** Referansi temizler (ugultu, gurultu, sessizlik, seviye) ve YENI adla kaydeder. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = bodySchema.parse(await request.json());
    return cleanReferenceVoice(body.id, body.name);
  });
}
