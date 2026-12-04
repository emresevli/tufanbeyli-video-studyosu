import { z } from "zod";
import { handle } from "@/server/lib/api";
import { addVideoToPlaylist, listChannelPlaylists, listChannelVideos, removeVideoFromPlaylist, updateVideoSnippet } from "@/server/services/youtube-tools";
import { rescheduleYoutubeVideo } from "@/server/services/youtube";
import { pushMainThumbnail } from "@/server/services/longform-publish";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("videos"), channelId: z.string().max(40) }),
  z.object({ action: z.literal("playlists"), channelId: z.string().max(40) }),
  z.object({
    action: z.literal("update"),
    channelId: z.string().max(40),
    videoId: z.string().max(20),
    title: z.string().max(100).optional(),
    description: z.string().max(5000).optional(),
    tags: z.array(z.string().max(100)).max(60).optional(),
  }),
  z.object({ action: z.literal("add-to-playlist"), channelId: z.string().max(40), playlistId: z.string().max(60), videoId: z.string().max(20) }),
  z.object({ action: z.literal("remove-from-playlist"), channelId: z.string().max(40), playlistId: z.string().max(60), videoId: z.string().max(20) }),
  // Planli (gizli + publishAt) videonun yayin saatini degistir; yayindakine dokunmaz
  // Projenin secili kapagini yuklenmis ana videoya gonder
  z.object({ action: z.literal("push-thumbnail"), projectId: z.string().max(40) }),
  z.object({ action: z.literal("reschedule"), channelId: z.string().max(40), videoId: z.string().max(20), publishAt: z.string().datetime() }),
]);

/** YouTube bakim araclari (yalniz yonetici: /api/youtube altinda). Hesap = panel kanal kimligi. */
export async function POST(request: Request) {
  return handle(async () => {
    const b = schema.parse(await request.json());
    if (b.action === "videos") return { videos: await listChannelVideos(b.channelId) };
    if (b.action === "playlists") return { playlists: await listChannelPlaylists(b.channelId) };
    if (b.action === "update") return updateVideoSnippet(b.channelId, b.videoId, { title: b.title, description: b.description, tags: b.tags });
    if (b.action === "remove-from-playlist") return { removed: await removeVideoFromPlaylist(b.channelId, b.playlistId, b.videoId) };
    if (b.action === "push-thumbnail") return pushMainThumbnail(b.projectId);
    if (b.action === "reschedule") return { result: await rescheduleYoutubeVideo(b.channelId, b.videoId, b.publishAt) };
    return { result: await addVideoToPlaylist(b.channelId, b.playlistId, b.videoId) };
  });
}
