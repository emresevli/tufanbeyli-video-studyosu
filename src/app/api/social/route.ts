import { z } from "zod";
import { handle } from "@/server/lib/api";
import { connectInstagram, disconnectFacebook, disconnectSocial, socialStatus, testFacebook, testSocial } from "@/server/services/social";

export const runtime = "nodejs";

/** Instagram / TikTok bağlantı durumu (belirteç dönmez). */
export async function GET() {
  return handle(async () => socialStatus());
}

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("instagram-token"), kanal: z.string().min(1).max(60), token: z.string().min(20).max(2048) }),
  z.object({ action: z.literal("test"), platform: z.enum(["instagram", "tiktok", "facebook"]), kanal: z.string().min(1).max(60) }),
]);

/** {action:"instagram-token", kanal, token}: belirteci doğrulayıp bağlar · {action:"test", platform, kanal}: bağlantıyı dener. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = schema.parse(await request.json());
    if (body.action === "instagram-token") {
      const account = await connectInstagram(body.kanal, body.token);
      return { account, status: socialStatus() };
    }
    const username = body.platform === "facebook" ? await testFacebook(body.kanal) : await testSocial(body.platform, body.kanal);
    return { username, status: socialStatus() };
  });
}

/** ?platform=instagram|tiktok&kanal=<anahtar>: bağlantıyı keser. */
export async function DELETE(request: Request) {
  return handle(async () => {
    const url = new URL(request.url);
    const platform = z.enum(["instagram", "tiktok", "facebook"]).parse(url.searchParams.get("platform"));
    if (platform === "facebook") disconnectFacebook(url.searchParams.get("kanal") || "");
    else disconnectSocial(platform, url.searchParams.get("kanal") || "");
    return socialStatus();
  });
}
