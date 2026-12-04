import { z } from "zod";
import { handle } from "@/server/lib/api";
import { generateThumbnails, getThumbnailState, selectThumbnail } from "@/server/services/thumbnails";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

/** Kapak adaylari, oneriler, secilebilir sahne gorselleri. */
export async function GET(_request: Request, { params }: Params) {
  return handle(async () => getThumbnailState((await params).id));
}

const bodySchema = z.union([
  z.object({ action: z.literal("select"), file: z.string().min(1).max(64) }),
  z.object({
    action: z.literal("generate").optional(),
    text: z.string().max(120).optional(),
    imageName: z.string().max(200).optional(),
    count: z.number().int().min(1).max(8).optional(),
  }),
]);

/**
 * { text?, imageName?, count? } → adaylari uretir (output/publish/kapak-adaylar/).
 * { action: "select", file } → adayi output/publish/kapak.jpg yapar.
 */
export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const body = bodySchema.parse(await request.json());
    if ("file" in body && body.action === "select") return selectThumbnail(id, body.file);
    const gen = body as { text?: string; imageName?: string; count?: number };
    return generateThumbnails(id, { text: gen.text?.trim() || undefined, imageName: gen.imageName || undefined, count: gen.count });
  });
}
