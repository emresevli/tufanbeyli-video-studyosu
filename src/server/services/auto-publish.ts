import fs from "node:fs";
import path from "node:path";
import { logger, recordEvent } from "@/server/lib/logger";
import { getPublishState, savePublish, startMainUpload } from "@/server/services/longform-publish";
import { shortsSummary } from "@/server/services/longform-shorts";
import { notify } from "@/server/services/notifications";
import { assertPublishGate } from "@/server/services/publish-gate";

/**
 * Otomatik yayin (Emre 24.10.2026: "tum kanallari sana birakiyorum"): otomatik hatlarin (Kirilma Ani mac sonu, Court Lore) bitirdigi
 * videoyu YouTube'a GIZLI + PLANLI (publishAt) yukler. Shorts ve Instagram/TikTok plani ana yuklemenin ardindan kendiliginden gelir
 * (startMainUpload → startScheduleAllShorts → planShortsForSocial). Hesap = anlatinin kanali (youtubeStatusForProject).
 * Kanal basina acik/kapali: data/otomatik-yayin.json {"kanal-id": true}. Dosya yoksa kapali.
 * Ayni video ikinci kez yuklenmez (saved.uploads'ta ana video varsa atlanir).
 */

const settingsFile = () => path.join(process.cwd(), "data", "otomatik-yayin.json");

export function autoPublishEnabled(channelId: string | null | undefined): boolean {
  if (!channelId) return false;
  try {
    const j = JSON.parse(fs.readFileSync(settingsFile(), "utf8").replace(/^﻿/, "")) as Record<string, unknown>;
    return j[channelId] === true;
  } catch {
    return false;
  }
}

const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Su andan en az `minutes` dakika sonrasi, 5 dakikaya yuvarlanmis (YouTube publishAt gelecekte olmali). */
export function soonPublishAt(minutes = 20, now = Date.now()): string {
  const step = 5 * 60_000;
  return new Date(Math.ceil((now + minutes * 60_000) / step) * step).toISOString();
}

export async function autoPublish(projectId: string, opts: { publishAt: string; label: string }): Promise<"uploaded" | "skipped"> {
  const state = await getPublishState(projectId);
  if (state.saved.uploads?.some((u) => u.target === "main")) return "skipped";
  if (!state.video) throw new Error("final.mp4 yok");
  assertPublishGate(state.video.path); // eleştirmen raporu + göz kontrolü yoksa yükleme yok (27.10.2026)
  // Shorts render'i bitmeden yukleme olursa Shorts planlamasi "baska bir Shorts isi suruyor" diye atlanir → en cok 40 dk bekle
  for (let i = 0; i < 240; i++) {
    const s = await shortsSummary(projectId);
    if (!(s as { job?: { running?: boolean } | null }).job?.running) break;
    await bekle(10_000);
  }
  // YouTube'un istedigi gelecek zaman: bekleme uzadiysa kaydir
  const publishAt = Date.parse(opts.publishAt) > Date.now() + 10 * 60_000 ? opts.publishAt : soonPublishAt(15);
  await savePublish(projectId, { privacy: "private", publishAt });
  await startMainUpload(projectId);
  await recordEvent({ projectId, step: "publish", message: `Otomatik yayın: YouTube'a gizli yüklendi, yayın ${publishAt}` });
  notify({
    platform: "youtube",
    level: "info",
    title: `${opts.label}: video planlandı`,
    detail: `${state.saved.title} · yayın ${new Date(publishAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}`,
    projectId,
    actions: [{ label: "Projeyi aç", href: `/anlatici/${projectId}` }],
  });
  return "uploaded";
}

/** Hata yutan sarmalayici: otomatik hatlarda yayin hatasi uretimi bozmasin, bildirim dussun. */
export async function autoPublishSafe(projectId: string, opts: { publishAt: string; label: string }): Promise<void> {
  try {
    await autoPublish(projectId, opts);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.warn(`Otomatik yayın başarısız (${projectId}): ${msg}`);
    await recordEvent({ projectId, step: "publish", message: `Otomatik yayın yapılamadı: ${msg}`.slice(0, 300) }).catch(() => undefined);
    notify({ platform: "youtube", level: "error", title: `${opts.label}: otomatik yayın yapılamadı`, detail: msg.slice(0, 200), projectId, actions: [{ label: "Projeyi aç", href: `/anlatici/${projectId}` }] });
  }
}
