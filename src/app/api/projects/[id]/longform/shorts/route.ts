import { z } from "zod";
import { handle } from "@/server/lib/api";
import { planShortsForSocial, refreshShortsSeo, rescheduleShorts, saveShortsSpec, shortsSummary, startShortsRender, startScheduleAllShorts, startShortSocialUpload, startShortUpload, suggestShortsSpec } from "@/server/services/longform-shorts";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

/** Shorts tarifi, numarali cumleler, uretilen dosyalar, yukleme durumu. */
export async function GET(_request: Request, { params }: Params) {
  return handle(async () => shortsSummary((await params).id));
}

/** Tarifi (shorts.md) kaydeder. */
export async function PUT(request: Request, { params }: Params) {
  return handle(async () => {
    const body = z.object({ text: z.string().max(50_000) }).parse(await request.json());
    return saveShortsSpec((await params).id, body.text);
  });
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("render"), slugs: z.array(z.string().max(80)).max(50).optional() }),
  z.object({ action: z.literal("suggest"), replace: z.boolean().optional(), append: z.boolean().optional(), count: z.number().int().min(1).max(10).optional() }),
  z.object({
    action: z.literal("upload"),
    slug: z.string().max(80),
    privacy: z.enum(["private", "unlisted", "public"]).default("private"),
    publishAt: z.string().nullable().default(null),
  }),
  // Mevcut shorts.md basliklarini/etiketlerini/aciklama basini SEO duzenine getirir (render degismez)
  z.object({ action: z.literal("seo") }),
  z.object({ action: z.literal("schedule-all"), startAt: z.string().nullable().optional() }),
  // Planli (henuz yayinlanmamis) Shorts'lari simdiden (ya da startAt'ten) itibaren kanal temposuyla yeniden diz
  z.object({ action: z.literal("reschedule"), startAt: z.string().nullable().optional() }),
  // Instagram Reels / TikTok (23.10.2026): tek Short, Emre'nin düğmesiyle
  z.object({ action: z.literal("social"), slug: z.string().max(80), platform: z.enum(["instagram", "tiktok"]) }),
  // Instagram/TikTok günde 3 düzenine planla (reslot: planlıları baştan diz)
  z.object({ action: z.literal("social-plan"), reslot: z.boolean().optional(), platforms: z.array(z.enum(["instagram", "tiktok"])).optional() }),
  // Instagram hikâyeleri (kartlar + Shorts, günde 4 seri × 5)
  z.object({ action: z.literal("story-plan"), reset: z.boolean().optional() }),
]);

/** { action: "suggest" } en iyi bolumlerden tarif yazar · { action: "render" } Shorts uretir · { action: "upload", slug, publishAt } YouTube'a yukler. */
export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const body = actionSchema.parse(await request.json());
    if (body.action === "render") return startShortsRender(id, body.slugs);
    if (body.action === "suggest") return suggestShortsSpec(id, { replace: body.replace, append: body.append, count: body.count });
    if (body.action === "seo") return refreshShortsSeo(id);
    if (body.action === "schedule-all") return startScheduleAllShorts(id, { startAt: body.startAt ?? null });
    if (body.action === "reschedule") return { results: await rescheduleShorts(id, { startAt: body.startAt ?? null }) };
    if (body.action === "social") return startShortSocialUpload(id, body.slug, body.platform);
    if (body.action === "social-plan") return planShortsForSocial(id, { reslot: body.reslot, platforms: body.platforms });
    if (body.action === "story-plan") {
      const { planStoriesForProject } = await import("@/server/services/instagram-stories");
      await planStoriesForProject(id, { reset: body.reset });
      return shortsSummary(id);
    }
    return startShortUpload(id, body.slug, { privacy: body.privacy, publishAt: body.publishAt });
  });
}
