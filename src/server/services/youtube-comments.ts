import fs from "node:fs";
import path from "node:path";
import { recordEvent } from "@/server/lib/logger";
import { youtubeRequest } from "@/server/services/youtube";

/**
 * Ana videonun ilk yorumu (yayin paketindeki "sabitlenecek yorum"), Emre 22.10.2026: "ilk yorum otomatik gönderilmiyor mu?".
 * Yukleme bitince sıraya girer; video herkese acik ise hemen, planli (publishAt) ise yayina girdikten sonra gonderilir
 * (gizli videoya yorum yazilamaz). Kayit data/bekleyen-yorumlar.json. Sunucu acikken 5 dk'da bir bakilir (instrumentation.ts).
 * YouTube API yorumu SABITLEYEMEZ: gonderilince olay gunlugune "Studio'dan sabitle" notu dusulur (Emre tek tikla sabitler).
 * Kanal duzenleme izni (youtube.force-ssl) gerekir; eski baglantida "Yeniden bağla" hatasi kayda yazilir.
 */

export interface PendingComment {
  projectId: string;
  accountKey: string;
  videoId: string;
  text: string;
  /** ISO; bu saatten (+2 dk) once gonderilmez */
  notBefore: string;
  status: "pending" | "sent" | "failed";
  tries: number;
  commentId?: string;
  error?: string;
  sentAt?: string;
}

const MAX_TRIES = 6;

function storeFile(): string {
  return path.join(process.cwd(), "data", "bekleyen-yorumlar.json");
}

export function readPendingComments(): PendingComment[] {
  try {
    const list = JSON.parse(fs.readFileSync(storeFile(), "utf8")) as PendingComment[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writePendingComments(list: PendingComment[]): void {
  fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
  fs.writeFileSync(storeFile(), JSON.stringify(list, null, 2), "utf8");
}

export async function queueVideoComment(input: { projectId: string; accountKey: string; videoId: string; text: string; notBefore?: string | null }) {
  const text = input.text.trim();
  if (!text) return null;
  const list = readPendingComments();
  if (list.some((c) => c.videoId === input.videoId && c.status !== "failed")) return null;
  const item: PendingComment = {
    projectId: input.projectId,
    accountKey: input.accountKey,
    videoId: input.videoId,
    text: text.slice(0, 2000),
    // Acik video: hemen (2 dk payi geride); planli: yayin saatinden 2 dk sonra
    notBefore: input.notBefore || new Date(Date.now() - 120_000).toISOString(),
    status: "pending",
    tries: 0,
  };
  writePendingComments([...list.filter((c) => c.videoId !== input.videoId), item]);
  await flushPendingComments();
  return readPendingComments().find((c) => c.videoId === input.videoId) ?? item;
}

let flushing = false;

export async function flushPendingComments(now = new Date()): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const list = readPendingComments();
    for (const c of list) {
      if (c.status !== "pending" || Date.parse(c.notBefore) + 120_000 > now.getTime()) continue;
      try {
        const res = await youtubeRequest<{ id?: string }>(c.accountKey, "https://www.googleapis.com/youtube/v3/commentThreads?part=snippet", {
          method: "POST",
          json: { snippet: { videoId: c.videoId, topLevelComment: { snippet: { textOriginal: c.text } } } },
        });
        c.status = "sent";
        c.commentId = res.id;
        c.sentAt = new Date().toISOString();
        c.error = undefined;
        sent++;
        await recordEvent({
          projectId: c.projectId,
          step: "publish",
          message: `İlk yorum gönderildi (https://youtu.be/${c.videoId}). Sabitlemek için: YouTube Studio › Yorumlar › yorumun ⋮ › Sabitle`,
        });
      } catch (err) {
        c.tries += 1;
        c.error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        if (c.tries >= MAX_TRIES) {
          c.status = "failed";
          await recordEvent({ projectId: c.projectId, step: "publish", level: "error", message: `İlk yorum gönderilemedi: ${c.error}` });
        }
      }
    }
    writePendingComments(list);
  } finally {
    flushing = false;
  }
  return sent;
}

let timer: NodeJS.Timeout | null = null;

/** Sunucu acilisinda bir kez: 5 dk'da bir planli videolarin yorumlarina bakar. */
export function startCommentScheduler(): void {
  if (timer) return;
  timer = setInterval(() => void flushPendingComments().catch(() => {}), 5 * 60_000);
  timer.unref?.();
  setTimeout(() => void flushPendingComments().catch(() => {}), 30_000).unref?.();
}
