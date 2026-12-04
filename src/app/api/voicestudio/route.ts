import { handle } from "@/server/lib/api";
import { listVoiceStudio } from "@/server/services/voicestudio";
import { DEFAULT_VOICESTUDIO } from "@/lib/longform-catalog";

export const runtime = "nodejs";

/** VoiceStudio baglanti testi + ses profilleri: ?url=http://127.0.0.1:3900 */
export async function GET(request: Request) {
  return handle(async () => {
    const url = new URL(request.url).searchParams.get("url") || DEFAULT_VOICESTUDIO.url;
    if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?$/i.test(url)) {
      throw new Error("Ses sunucusu adresi bu bilgisayar olmali (http://127.0.0.1:3901)");
    }
    return listVoiceStudio(url);
  });
}
