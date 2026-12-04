import { z } from "zod";
import { handle } from "@/server/lib/api";
import { channelSetupSummary, saveChannelProfile } from "@/server/services/channel-setup";
import { requireChannel } from "./helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Kurulum durumu: profil, secili gorseller, adaylar, calisan Flow isi. */
export async function GET(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const { channel } = await requireChannel(id);
    return { channel, ...channelSetupSummary(id) };
  });
}

const profileSchema = z
  .object({
    topic: z.string().max(400),
    language: z.string().max(40),
    tone: z.string().max(400),
    styleTheme: z.string().max(1000),
    styleNote: z.string().max(1000),
    prompts: z
      .object({
        style: z.array(z.string().max(2000)).max(4),
        logo: z.string().max(2000),
        banner: z.string().max(2000),
      })
      .partial(),
    defaults: z.object({ applyStyleRef: z.boolean() }).partial(),
    format: z.enum(["documentary", "match-review"]),
    youtubeCategoryId: z.string().regex(/^\d{1,3}$/),
    channelTagline: z.string().max(600),
    hashtags: z.string().max(300),
    chaptersHeading: z.string().max(60),
    sourcesHeading: z.string().max(60),
    titleSuffix: z.string().max(60),
    disclaimer: z.string().max(600),
    baseTags: z.string().max(500),
    ctaEarly: z.string().max(400),
    ctaClosing: z.string().max(400),
    chapterWords: z.string().max(200),
    voiceLanguage: z.enum(["en", "tr"]),
    voiceTempo: z.number().min(0.5).max(2),
    voiceSettings: z
      .object({
        exaggeration: z.number(),
        cfgWeight: z.number(),
        temperature: z.number(),
        seed: z.number(),
        sentencePause: z.number(),
        scenePause: z.number(),
      })
      .partial(),
  })
  .partial();

export async function PUT(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    await requireChannel(id);
    const patch = profileSchema.parse(await request.json());
    saveChannelProfile(id, patch as Parameters<typeof saveChannelProfile>[1]);
    return channelSetupSummary(id);
  });
}
