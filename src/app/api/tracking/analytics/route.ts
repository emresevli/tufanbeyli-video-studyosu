import { handle, HttpError } from "@/server/lib/api";
import { loadChannelStore } from "@/server/services/channels";
import { analyticsSummary, getChannelAnalytics } from "@/server/services/youtube-analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET ?channel=<panel kanal kimliği>[&fresh=1] → o kanalın YouTube Analytics raporu (2/7/28/90 gün + önceki dönem, günlük çizgi, en iyi videolar, trafik, uyarılar).
 * GET (kanalsız) → bütün kanalların kısa özeti. Yalnız okuma.
 */
export async function GET(request: Request) {
  return handle(async () => {
    const url = new URL(request.url);
    const fresh = url.searchParams.get("fresh") === "1";
    const channel = url.searchParams.get("channel");
    if (!channel) return { channels: await analyticsSummary({ fresh }) };
    const store = await loadChannelStore();
    if (!store.channels.some((c) => c.id === channel)) throw new HttpError(404, "Kanal bulunamadı");
    return getChannelAnalytics(channel, { fresh });
  });
}
