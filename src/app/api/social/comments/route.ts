import { z } from "zod";
import { handle } from "@/server/lib/api";
import { fetchNewComments, inboxSummary, markComment, replyToComment } from "@/server/services/comment-inbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?yeni=1[&en=50] → cevap bekleyen yorumlar · GET ?ozet=24 → son X saat özeti. */
export async function GET(request: Request) {
  return handle(async () => {
    const url = new URL(request.url);
    const ozet = url.searchParams.get("ozet");
    if (ozet !== null) return inboxSummary(Math.min(Math.max(Number(ozet) || 24, 1), 24 * 30));
    const en = Number(url.searchParams.get("en")) || undefined;
    return fetchNewComments({ maxPerChannel: en });
  });
}

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reply"),
    platform: z.enum(["youtube", "instagram"]),
    channelKey: z.string().min(1).max(64),
    commentId: z.string().min(1).max(200),
    text: z.string().max(12_000),
  }),
  z.object({ action: z.literal("skip"), id: z.string().min(1).max(200), note: z.string().max(500).optional() }),
  z.object({ action: z.literal("emre"), id: z.string().min(1).max(200), note: z.string().max(500).optional() }),
]);

/** reply {platform, channelKey, commentId, text} · skip/emre {id, note?} */
export async function POST(request: Request) {
  return handle(async () => {
    const body = schema.parse(await request.json());
    if (body.action === "reply") return replyToComment(body);
    markComment(body.id, body.action === "skip" ? "atlandi" : "emre", body.note);
    return { id: body.id, durum: body.action === "skip" ? "atlandi" : "emre" };
  });
}
