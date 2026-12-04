import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { handle } from "@/server/lib/api";
import { writeFileAtomic } from "@/server/lib/atomic-file";
import { resolveNewsImage, resolveReelFile, INSTAGRAM_NEWS_DIR } from "@/lib/instagram-publish";
import { uploadInstagramImage, uploadInstagramReel, uploadInstagramStory } from "@/server/services/social-upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  channelId: z.string().min(1).max(64),
  file: z.string().min(1).max(500),
  caption: z.string().max(2200).optional(),
  type: z.enum(["post", "story", "reel"]),
  /** reel: Instagram müziği (GET /api/social/instagram/audio ile bulunur); Facebook bağlantısı şart */
  audioId: z.string().regex(/^\d{5,25}$/).optional(),
  audioVolume: z.number().int().min(1).max(100).optional(),
  videoVolume: z.number().int().min(1).max(100).optional(),
  baslik: z.string().max(300).optional(),
  altText: z.string().max(1000).optional(),
  /** 16.11 Emre: Reels varsayılan olarak deneme Reels'i (trial); false verilirse normal Reels */
  deneme: z.boolean().optional(),
});

function logFile(root: string) {
  return path.join(root, "data", INSTAGRAM_NEWS_DIR, "gonderilenler.json");
}

function readLog(root: string): unknown[] {
  try {
    const j = JSON.parse(fs.readFileSync(logFile(root), "utf8"));
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}

/** GET → gönderilenler kaydı (tekrar kontrolü için). */
export async function GET() {
  return handle(async () => readLog(process.cwd()));
}

/** POST {channelId, file, caption?, type: "post"|"story"|"reel", baslik?, altText?, audioId?, audioVolume?, videoVolume?} → Instagram'a paylaşır, kaydı yazar. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = schema.parse(await request.json());
    const root = process.cwd();
    // Emre 29.10.2026: kapanan hesaplara gönderilmez
    try {
      const durdur = JSON.parse(fs.readFileSync(path.join(root, "data", "instagram-durdur.json"), "utf8")) as { kanallar?: string[] };
      if ((durdur.kanallar ?? []).includes(body.channelId)) throw new Error(`Instagram hesabı kapandı, gönderilmez (${body.channelId}, data/instagram-durdur.json)`);
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Instagram hesabı kapandı")) throw e;
    }
    // 16.11 Emre: hikâye video da olabilir (sensec.tv gibi Reels videosu hikâyede) → story + .mp4 Reels yol doğrulamasından geçer
    const videoHikaye = body.type === "story" && /\.mp4$/i.test(body.file);
    const filePath = body.type === "reel" || videoHikaye ? resolveReelFile(root, body.file) : resolveNewsImage(root, body.file);
    if (body.audioId && body.type !== "reel") throw new Error("audioId yalnız type:reel ile kullanılır");
    let mediaId = "";
    let permalink: string | null = null;
    if (body.type === "reel") {
      const r = await uploadInstagramReel({ accountKey: body.channelId, filePath, caption: body.caption ?? "", audioId: body.audioId, audioVolume: body.audioVolume, videoVolume: body.videoVolume, trial: body.deneme !== false });
      mediaId = r.mediaId;
      permalink = r.url;
    } else if (body.type === "post") {
      const r = await uploadInstagramImage({ accountKey: body.channelId, filePath, caption: body.caption ?? "", altText: body.altText });
      mediaId = r.mediaId;
      permalink = r.permalink ?? null;
    } else {
      mediaId = (await uploadInstagramStory({ accountKey: body.channelId, filePath })).mediaId;
    }
    const kayit = {
      zaman: new Date().toISOString(),
      channelId: body.channelId,
      type: body.type,
      file: path.relative(root, filePath).split(path.sep).join("/"),
      caption: body.caption ?? "",
      mediaId,
      permalink,
      audioId: body.audioId,
      baslik: body.baslik,
    };
    const list = readLog(root);
    list.push(kayit);
    writeFileAtomic(logFile(root), JSON.stringify(list, null, 2));
    return kayit;
  });
}
