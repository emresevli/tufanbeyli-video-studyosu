import { z } from "zod";
import { handle } from "@/server/lib/api";
import { requireChannel } from "@/app/api/channels/[id]/setup/helpers";
import { applyChannelToYoutube, channelYoutubeOverview, saveChannelYoutubeSettings } from "@/server/services/youtube-channel";
import { CHANNEL_SYNC_PARTS, WATERMARK_TIMINGS } from "@/lib/youtube-channel-branding";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Kanal kurulumunu YouTube kanalina gonderme (/api/youtube altinda: yazma yalniz yonetici).
 * GET: baglanti + izin, gonderilecek ayarlar, gorseller, son sonuclar. PUT: ayarlari kaydet. POST {parts}: gonder.
 */
export async function GET(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const { channel } = await requireChannel(id);
    return channelYoutubeOverview(id, channel.name);
  });
}

const settingsSchema = z
  .object({
    description: z.string().max(5000),
    keywords: z.string().max(2000),
    country: z.string().max(4),
    watermarkTiming: z.enum(WATERMARK_TIMINGS),
    playlists: z.array(z.object({ title: z.string().max(300), description: z.string().max(5000) })).max(25),
  })
  .partial();

export async function PUT(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const { channel } = await requireChannel(id);
    const patch = settingsSchema.parse(await request.json());
    saveChannelYoutubeSettings(id, channel.name, patch);
    return channelYoutubeOverview(id, channel.name);
  });
}

const applySchema = z.object({ parts: z.array(z.enum(CHANNEL_SYNC_PARTS)).min(1) });

export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const { channel } = await requireChannel(id);
    const { parts } = applySchema.parse(await request.json());
    const results = await applyChannelToYoutube(id, channel.name, parts);
    return { results, overview: await channelYoutubeOverview(id, channel.name) };
  });
}
