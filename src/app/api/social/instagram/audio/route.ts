import { z } from "zod";
import { handle } from "@/server/lib/api";
import { searchInstagramAudio } from "@/server/services/social-upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  channelId: z.string().min(1).max(64),
  q: z.string().max(200).optional(),
  trending: z.enum(["0", "1"]).optional(),
  type: z.enum(["music", "original_sound"]).optional(),
});

/** GET ?channelId=..&q=..&trending=1&type=music|original_sound → Instagram müzik/ses araması (q yoksa trend). Facebook bağlantısı şart. */
export async function GET(request: Request) {
  return handle(async () => {
    const p = new URL(request.url).searchParams;
    const o = schema.parse({
      channelId: p.get("channelId") ?? "",
      q: p.get("q") ?? undefined,
      trending: p.get("trending") ?? undefined,
      type: p.get("type") ?? undefined,
    });
    return { audio: await searchInstagramAudio(o.channelId, { q: o.q, trending: o.trending === "1", type: o.type }) };
  });
}
