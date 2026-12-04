import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { recordEvent } from "@/server/lib/logger";
import { runFfmpeg } from "@/server/services/ffmpeg";
import { getSettings } from "@/server/services/settings";
import { longformDirs } from "@/server/services/longform";
import { socialStatus } from "@/server/services/social";
import { uploadInstagramStory } from "@/server/services/social-upload";
import { cancelProjectStories, planSocialShort, type SocialPlan } from "@/server/services/social-plan";
import { orderStoryAssets, storyCta } from "@/lib/instagram-stories";
import { parseShortsFile } from "@/lib/longform-shorts";
import { notify } from "@/server/services/notifications";

/**
 * Maç hikâyeleri (Emre, 24.10.2026). Malzeme: maçın dikey kartları (`longform/spor-grafikleri|onizleme-grafikleri|tenis-grafikleri/dikey-*.png`,
 * 1080×1920) + Shorts videoları. Kart hikâyesi: koyu zemin, kart %76 küçültülüp Instagram'ın üst (profil) ve alt (yanıt) şeritlerinin
 * altında kalmayacak yere, altına elektrik yeşili soru/çağrı satırı (Bahnschrift). Video hikâyesi: ilk 59 sn, 1080×1920, yazı eklenmez.
 * Hazır dosyalar `output/stories/NN-<ad>.jpg|mp4`; plan `social-plan.ts` (kind "story", günde 4 seri × 5).
 */

const W = 1080;
const H = 1920;
const KART_OLCEK = 0.76;
const KART_Y = 220;
/** Hikâye zemini ve soru satırı rengi: Kırılma Anı (koyu + elektrik yeşili); İngilizce kanal (Court Lore) gece kortu + marka altını */
const TEMA = { tr: { zemin: "0x06090D", vurgu: "0xC6FF3D" }, en: { zemin: "0x0E100F", vurgu: "0xC9A24B" } } as const;
const FONT = "C\\:/Windows/Fonts/bahnschrift.ttf";

async function ffmpegYolu(): Promise<string> {
  return (await getSettings()).ffmpegPath || "ffmpeg";
}

/** Hikâye dosyası hazırlar (kart → JPEG + soru satırı; video → ilk 59 sn). Dışa açık: örnek üretimi için. */
export async function hazirla(src: string, kind: "image" | "video", out: string, cta: string, work: string, dil: "tr" | "en" = "tr"): Promise<void> {
  const { zemin: ZEMIN, vurgu: VURGU } = TEMA[dil];
  if (fs.existsSync(out) && fs.statSync(out).size > 1000) return;
  const bin = await ffmpegYolu();
  if (kind === "video") {
    await runFfmpeg(["-y", "-i", src, "-t", "59", "-vf", `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${ZEMIN}`,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out], 300_000, bin);
    return;
  }
  const kw = Math.round(W * KART_OLCEK);
  const kh = Math.round(H * KART_OLCEK);
  const metin = path.join(work, `${path.basename(out)}.txt`);
  fs.writeFileSync(metin, cta, "utf8");
  const txt = metin.replace(/\\/g, "/").replace(/:/g, "\\:");
  const yaziY = KART_Y + kh + 28;
  const filtre =
    `color=c=${ZEMIN}:s=${W}x${H}[bg];[0:v]scale=${kw}:${kh}[k];[bg][k]overlay=(W-w)/2:${KART_Y}:shortest=1,` +
    `drawtext=fontfile='${FONT}':textfile='${txt}':fontsize=42:fontcolor=${VURGU}:x=(w-text_w)/2:y=${yaziY}`;
  await runFfmpeg(["-y", "-i", src, "-filter_complex", filtre, "-frames:v", "1", "-q:v", "2", out], 120_000, bin);
}

/**
 * Maçın hikâyelerini hazırlar ve Instagram planına koyar (gönderilmiş/planlı olanlara dokunmaz). Eklenen sayı.
 * reset: bu projenin bekleyen (gönderilmemiş) hikâye planları silinip baştan kurulur.
 */
export async function planStoriesForProject(projectId: string, opts: { reset?: boolean } = {}): Promise<number> {
  if (opts.reset) cancelProjectStories(projectId);
  const { loadChannelStore } = await import("@/server/services/channels");
  const store = await loadChannelStore();
  const key = store.assignments[projectId]?.channelId ?? "default";
  if (!socialStatus().instagram.accounts.some((a) => a.key === key)) return 0;
  const kanal = store.channels.find((c) => c.id === key)?.name ?? "kanalda";
  const { channelProfileForProject } = await import("@/server/services/channel-setup");
  const dil = (await channelProfileForProject(projectId)).profile.language === "en" ? "en" : "tr";
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const d = longformDirs(project.slug);
  const kartlar = ["spor-grafikleri", "onizleme-grafikleri", "tenis-grafikleri"].flatMap((k) => {
    const dir = path.join(d.longform, k);
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^dikey-.*\.png$/i.test(f)).map((f) => path.join(dir, f)) : [];
  });
  // Yalnız güncel tarifteki Shorts (klasörde eski tariflerden kalan render'lar olabilir)
  const shortsDir = path.join(d.output, "shorts");
  const tarif = path.join(d.longform, "shorts.md");
  const slugs = fs.existsSync(tarif) ? parseShortsFile(fs.readFileSync(tarif, "utf8")).shorts.map((s) => s.slug) : [];
  const videolar = slugs.map((s) => path.join(shortsDir, `${s}.mp4`)).filter((f) => fs.existsSync(f));
  const sira = orderStoryAssets(kartlar, videolar);
  if (!sira.length) return 0;
  const out = path.join(d.output, "stories");
  const work = path.join(out, "_work");
  fs.mkdirSync(work, { recursive: true });
  let eklenen = 0;
  for (const [i, a] of sira.entries()) {
    const ad = `${String(i + 1).padStart(2, "0")}-${path.basename(a.file).replace(/\.\w+$/, "")}`;
    const dosya = path.join(out, `${ad}.${a.kind === "video" ? "mp4" : "jpg"}`);
    await hazirla(a.file, a.kind, dosya, storyCta(i, kanal, dil), work, dil);
    const once = planSocialShort({ platform: "instagram", kind: "story", projectId, slug: `story-${ad}`, channelKey: key, asset: dosya });
    if (once.tries === 0 && once.status === "planned") eklenen++;
  }
  await recordEvent({ projectId, step: "publish", message: `Instagram hikâyeleri planlandı (${sira.length} hikâye, günde en çok 20)` });
  return eklenen;
}

/** Zamanlayıcıdan: planlı hikâyeyi gönderir. */
export async function publishStoryPlan(plan: SocialPlan): Promise<{ url: null }> {
  if (!plan.asset || !fs.existsSync(plan.asset)) throw new Error(`Hikâye dosyası yok: ${plan.asset}`);
  await uploadInstagramStory({ accountKey: plan.channelKey, filePath: plan.asset });
  notifyStorySeries(plan);
  return { url: null };
}

/** Seri başına tek bildirim (günde 20 hikâye zili doldurmasın): serinin ilk hikâyesinde. Uzak sunucu sonucu da bunu kullanır. */
export function notifyStorySeries(plan: SocialPlan): void {
  if (!plan.asset) return;
  const sira = Number(/story-(\d+)-/.exec(plan.slug)?.[1] ?? 1);
  if ((sira - 1) % 5 === 0) {
    const kullanici = socialStatus().instagram.accounts.find((a) => a.key === plan.channelKey)?.username;
    notify({
      platform: "instagram",
      level: "info",
      title: "Instagram hikâye serisi başladı",
      detail: `${path.basename(plan.asset).replace(/^\d+-/, "").replace(/\.\w+$/, "")} ve ardından 4 hikâye (3 dk arayla)`,
      projectId: plan.projectId,
      actions: kullanici ? [{ label: "Profili aç", href: `https://www.instagram.com/${kullanici}/` }] : [],
    });
  }
}
