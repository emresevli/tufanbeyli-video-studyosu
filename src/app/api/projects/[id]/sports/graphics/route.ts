import { z } from "zod";
import { handle } from "@/server/lib/api";
import { generateSportsGraphics } from "@/server/services/sports-project";

export const runtime = "nodejs";
export const maxDuration = 600;

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  text: z.string().max(100_000).optional(),
  match: z.unknown().optional(),
  notes: z.string().max(100_000).optional(),
  /** Oyuncu fotograflari (Wikimedia Commons); verilmezse mac.json'daki secim (varsayilan acik) */
  photos: z.boolean().optional(),
});

/** Mac verisinden kartlari uretir; sahne kartlari my-images'a (S01.png ...) yazilir. */
export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const body = bodySchema.parse(await request.json());
    return generateSportsGraphics(id, body);
  });
}
