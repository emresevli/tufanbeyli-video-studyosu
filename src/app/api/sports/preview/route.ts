import { z } from "zod";
import { handle } from "@/server/lib/api";
import { createPreviewProject, generatePreviewGraphics, submitPreviewScript } from "@/server/services/sports-preview";

export const runtime = "nodejs";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), preview: z.unknown() }),
  z.object({ action: z.literal("graphics"), projectId: z.string().max(40), preview: z.unknown().optional() }),
  z.object({ action: z.literal("submit"), projectId: z.string().max(40), produce: z.boolean().optional() }),
]);

/**
 * Mac onu (onizleme) videosu: { action: "create", preview } proje acar · { action: "graphics", projectId, preview? } kartlari uretir ·
 * { action: "submit", projectId } senaryoyu (longform/senaryo-yazar.md) kaydeder, ses + render + kapak + Shorts baslatir.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const body = schema.parse(await request.json());
    if (body.action === "create") return createPreviewProject(body.preview);
    if (body.action === "graphics") return generatePreviewGraphics(body.projectId, body.preview);
    return submitPreviewScript(body.projectId, { produce: body.produce });
  });
}
