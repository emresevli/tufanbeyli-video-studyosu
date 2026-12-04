import { z } from "zod";
import { handle } from "@/server/lib/api";
import { prisma } from "@/server/db";
import { getLongformJob } from "@/server/services/longform-jobs";
import { getLongformSnapshot } from "@/server/services/longform";
import {
  LONGFORM_GENRE_IDS,
  LONGFORM_IMAGE_PROVIDERS,
  longformSettingsSource,
  longformStoredGenreName,
  parseLongformSettings,
  parseVoiceStudioSettings,
  serializeLongformSettings,
} from "@/lib/longform-catalog";
import { parseSubtitleStyle } from "@/lib/subtitle-style";
import { parseBranding } from "@/lib/brand-overlay";
import { persistProjectFlowImageModel } from "@/server/lib/flow-image-model-store";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const snapshot = await getLongformSnapshot(id);
    return { ...snapshot, job: getLongformJob(id) };
  });
}

const patchSchema = z.object({
  genreId: z.enum(LONGFORM_GENRE_IDS).optional(),
  customGenre: z.string().max(80).optional(),
  // TTS katalogu kimligi ("google:tr-TR-Chirp3-HD-Kore") veya eski female/male
  voiceId: z.string().min(1).max(120).optional(),
  ttsSpeed: z.number().min(0.7).max(1.3).optional(),
  ttsPitch: z.number().int().min(-6).max(6).optional(),
  ttsExpressive: z.boolean().optional(),
  stillIntervalSeconds: z.union([z.literal(10), z.literal(15), z.literal(20)]).optional(),
  visualFormat: z.literal("stills").optional(),
  stillMotion: z.enum(["hold", "kenburns"]).optional(),
  crossfadeSeconds: z.number().min(0).max(1.5).optional(),
  musicVolume: z.number().min(0).max(0.5).optional(),
  musicEnabled: z.boolean().optional(),
  musicFileName: z.string().optional(),
  imageProvider: z.enum(LONGFORM_IMAGE_PROVIDERS).optional(),
  voiceSource: z.enum(["tts", "upload", "voicestudio"]).optional(),
  voiceStudio: z
    .object({
      url: z.string().max(200).optional(),
      engine: z.string().max(60).optional(),
      profileId: z.string().max(120).optional(),
      profileName: z.string().max(200).optional(),
      sadProfileId: z.string().max(120).optional(),
      sadProfileName: z.string().max(200).optional(),
      speed: z.number().min(0.4).max(1.5).optional(),
      numStep: z.number().int().min(1).max(128).optional(),
      language: z.string().max(8).optional(),
      sentencePause: z.number().min(0).max(3).optional(),
      scenePause: z.number().min(0).max(5).optional(),
      tempo: z.number().min(0.8).max(1.5).optional(),
      tempoVariation: z.boolean().optional(),
      pronunciationCheck: z.boolean().optional(),
      exaggeration: z.number().min(0.25).max(2).optional(),
      cfgWeight: z.number().min(0).max(1).optional(),
      temperature: z.number().min(0.05).max(5).optional(),
      cbRepetitionPenalty: z.number().min(0.5).max(3).optional(),
      cbMinP: z.number().min(0).max(1).optional(),
      cbTopP: z.number().min(0).max(1).optional(),
      seed: z.number().int().min(0).max(2_147_483_647).optional(),
      pronunciations: z.string().max(5000).optional(),
      accentFix: z.boolean().optional(),
      sourceVoice: z.string().max(120).optional(),
      seedVcUrl: z.string().max(200).optional(),
      vcSteps: z.number().int().min(1).max(100).optional(),
      vcLengthAdjust: z.number().min(0.5).max(2).optional(),
      vcIntelligibilityCfg: z.number().min(0).max(1).optional(),
      vcSimilarityCfg: z.number().min(0).max(1).optional(),
      vcTopP: z.number().min(0.1).max(1).optional(),
      vcTemperature: z.number().min(0.1).max(2).optional(),
      vcRepetitionPenalty: z.number().min(1).max(3).optional(),
      vcConvertStyle: z.boolean().optional(),
      vcAnonymize: z.boolean().optional(),
    })
    .optional(),
  imageModel: z.string().min(1).max(80).optional(),
  outputResolution: z.enum(["1080", "1440", "2160"]).optional(),
  renderFps: z.union([z.literal(24), z.literal(25), z.literal(30)]).optional(),
  renderEncoder: z.enum(["fast", "balanced", "quality"]).optional(),
  branding: z
    .object({
      intro: z.boolean().optional(),
      introSeconds: z.number().min(1).max(20).optional(),
      outro: z.boolean().optional(),
      outroSeconds: z.number().min(3).max(30).optional(),
      watermark: z.boolean().optional(),
      watermarkOpacity: z.number().min(0.1).max(1).optional(),
      chapterCards: z.boolean().optional(),
      subscribeReminder: z.boolean().optional(),
    })
    .optional(),
  subtitles: z
    .object({
      enabled: z.boolean().optional(),
      position: z.enum(["below", "bottom", "center", "top"]).optional(),
      color: z.string().optional(),
      outlineColor: z.string().optional(),
      size: z.enum(["small", "medium", "large"]).optional(),
      look: z.enum(["box", "outline", "shadow"]).optional(),
      bold: z.boolean().optional(),
      font: z.enum(["arial", "segoe", "impact"]).optional(),
    })
    .optional(),
});

export async function PATCH(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const project = await prisma.project.findUniqueOrThrow({ where: { id } });
    const current = parseLongformSettings(longformSettingsSource(project));
    const body = patchSchema.parse(await request.json());
    const next = {
      ...current,
      ...body,
      subtitles: parseSubtitleStyle({ ...current.subtitles, ...body.subtitles }),
      branding: parseBranding({ ...current.branding, ...body.branding }),
      voiceStudio: parseVoiceStudioSettings({ ...current.voiceStudio, ...body.voiceStudio }),
    };
    const payload = serializeLongformSettings(next);
    const updated = await prisma.project.update({
      where: { id },
      data: {
        longformSettings: payload,
        genre: longformStoredGenreName(next),
        aspectRatio: "16:9",
        clipSeconds: next.stillIntervalSeconds,
        allowSubtitles: next.subtitles.enabled,
      },
    });
    await persistProjectFlowImageModel(id, next.imageModel);
    return { settings: parseLongformSettings(longformSettingsSource(updated)) };
  });
}
