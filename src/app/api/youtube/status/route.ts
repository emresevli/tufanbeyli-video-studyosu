import { handle } from "@/server/lib/api";
import { youtubeStatus } from "@/server/services/youtube";

export const runtime = "nodejs";

/** YouTube baglantisi: { configured, connected, channelTitle, authUrl, redirectUri } */
export async function GET(request: Request) {
  return handle(async () => youtubeStatus(new URL(request.url).origin));
}
