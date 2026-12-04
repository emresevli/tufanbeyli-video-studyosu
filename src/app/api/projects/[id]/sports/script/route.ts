import { z } from "zod";
import { handle } from "@/server/lib/api";
import { writeSportsScript } from "@/server/services/sports-project";

export const runtime = "nodejs";
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  text: z.string().max(100_000).optional(),
  match: z.unknown().optional(),
  notes: z.string().max(100_000).optional(),
  /** false: yalniz metni dondur, kaydetme */
  save: z.boolean().optional(),
  /** Mevcut senaryonun ustune yaz (onay alindiktan sonra) */
  force: z.boolean().optional(),
});

/**
 * "Mac sonu yorum" senaryo iskeleti. Kaydederken "Kendi senaryom" ile ayni servisi (saveEditedStory) kullanir.
 * Proje zaten senaryo iceriyorsa force olmadan ezmez: { conflict: true } doner.
 */
export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const body = bodySchema.parse(await request.json());
    return writeSportsScript(id, body);
  });
}
