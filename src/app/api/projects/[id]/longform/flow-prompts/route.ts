import { z } from "zod";
import { handle } from "@/server/lib/api";
import { sniffError } from "@/server/lib/file-sniff";
import {
  flowPromptsSummary,
  saveFlowPromptFile,
  saveFlowStyleNote,
  saveFlowStyleReference,
  startFlowPromptsJob,
  stopFlowPromptsJob,
} from "@/server/services/longform-flow-prompts";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

/** Flow (kendi promptlarim): istem dosyasi, stil referansi, kod bazinda durum. */
export async function GET(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    return flowPromptsSummary(id);
  });
}

/**
 * Form alanlari (biri yeterli):
 *   promptFile (dosya) veya promptText (metin) — prompts.md
 *   styleRef (dosya) — stil referans gorseli
 *   styleNote (metin) — her isteme eklenen stil cumlesi
 */
export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const formData = await request.formData();
    let summary = null;
    const promptFile = formData.get("promptFile");
    const promptText = formData.get("promptText");
    if (promptFile instanceof File) summary = await saveFlowPromptFile(id, await promptFile.text());
    else if (typeof promptText === "string") summary = await saveFlowPromptFile(id, promptText);
    const styleRef = formData.get("styleRef");
    if (styleRef instanceof File) {
      const buffer = Buffer.from(await styleRef.arrayBuffer());
      const bad = sniffError(buffer, ["image"], "Stil referansı");
      if (bad) throw new Error(bad);
      summary = await saveFlowStyleReference(id, { name: styleRef.name, buffer });
    }
    const styleNote = formData.get("styleNote");
    if (typeof styleNote === "string") summary = await saveFlowStyleNote(id, styleNote);
    if (!summary) throw new Error("promptFile, promptText, styleRef veya styleNote gerekli");
    return summary;
  });
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("generate"),
    codes: z.array(z.string().min(1).max(12)).max(500).optional(),
    regenerate: z.boolean().optional(),
  }),
  z.object({ action: z.literal("stop") }),
]);

export async function PATCH(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const body = actionSchema.parse(await request.json());
    if (body.action === "stop") {
      stopFlowPromptsJob(id);
      return flowPromptsSummary(id);
    }
    return startFlowPromptsJob(id, { codes: body.codes, regenerate: body.regenerate });
  });
}
