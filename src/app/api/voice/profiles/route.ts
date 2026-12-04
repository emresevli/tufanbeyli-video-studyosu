import { z } from "zod";
import { handle } from "@/server/lib/api";
import { readLanguageVoices, saveLanguageVoice } from "@/server/services/voice-lab";

export const runtime = "nodejs";

/** Dil basina tek ses: { en: {voice, settings}, tr: {...} } */
export async function GET() {
  return handle(async () => ({ languages: readLanguageVoices() }));
}

const bodySchema = z.object({
  language: z.enum(["en", "tr"]),
  voice: z.string().max(60).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});

export async function PUT(request: Request) {
  return handle(async () => {
    const body = bodySchema.parse(await request.json());
    return { languages: saveLanguageVoice(body.language, { voice: body.voice, settings: body.settings }) };
  });
}
