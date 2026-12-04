import fs from "node:fs";
import { fallbackChannelName } from "@/server/services/channels";
import path from "node:path";
import { prisma } from "@/server/db";
import { recordEvent } from "@/server/lib/logger";
import { runFfmpeg, probeDurationSeconds } from "@/server/services/ffmpeg";
import { getSettings } from "@/server/services/settings";
import { longformDirs } from "@/server/services/longform";
import { parseLongformSettings, longformSettingsSource } from "@/lib/longform-catalog";
import { assTime, parseShortsFile, wrapCaption, type ShortSpec } from "@/lib/longform-shorts";
import { applyShortsSeo } from "@/lib/shorts-seo";
import { isGapOk, nudgeShortSlot, shortsDurationError } from "@/lib/shorts-slot";
import { buildShortsSpec, pickShorts, type SuggestOptions, type SuggestSentence } from "@/lib/shorts-suggest";
import { normalizeSentenceKey, parseSceneScript, splitSentences } from "@/lib/manual-assets";
import { uploadYoutubeVideo, youtubeStatus, youtubeStatusForProject } from "@/server/services/youtube";
import { parseChapterHeading } from "@/lib/brand-overlay";
import { photoAttributionText } from "@/server/services/player-photos";
import { socialStatus } from "@/server/services/social";
import { uploadInstagramReel, uploadTiktokVideo } from "@/server/services/social-upload";
import { cancelSocialPlan, planSocialShort, socialPlansFor } from "@/server/services/social-plan";
import { notify } from "@/server/services/notifications";
import { socialCaption, type SocialPlatform } from "@/lib/social-links";

/**
 * Shorts: shorts.md tarifindeki cumleler voice.wav'dan kesilir, Shorts temposuna (1.1x) getirilir,
 * cumlenin gorseli dikeye kirpilip kaydirilir; ustte baslik bandi, ortada altyazi, altta kisik muzik.
 * Cikti: output/shorts/<slug>.mp4 (1080x1920). YouTube'a tek tek, planli yuklenebilir.
 */

const W = 1080;
const H = 1920;
const FPS = 30;
// Emre 28.10.2026: Shorts'ta (bütün kanallar, İngilizce dahil) ses en çok 1.10 hızında — "anlaşılır ve kopuk olmasın". Eskiden 1.3.
// Anlatımın kendi temposu bundan yüksekse (Court Lore 1.2) Shorts yavaşlatılarak 1.10'a iner.
export const SHORTS_TEMPO = 1.1;
const PAUSE = 0.25;
/** Cumlenin basindaki sessizligi atar (areverse ile sonu icin de kullanilir). */
const SHORT_TRIM = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03";

export const SHORTS_TEMPLATE = `### short1-ornek
Bant: Kısa, merak uyandıran | iki satırlık başlık
Cümleler: 10-20
Müzik: antik-dunya/Teller of the Tales.mp3
Başlık: YouTube başlığı (#shorts ile) #shorts
Etiketler: anahtar kelime 1, anahtar kelime 2
Açıklama:
Bir iki cümlelik özet.

Full story on the channel.
`;

interface ShortsJob {
  running: boolean;
  current: string | null;
  done: string[];
  failed: Record<string, string>;
  upload: { slug: string; sentBytes: number; totalBytes: number; platform?: "youtube" | SocialPlatform } | null;
  /** Bayrakların ne zaman kalktığı ve son yükleme ilerlemesi (takılı kilit denetimi için, 29.10). */
  runningSince?: number;
  uploadSince?: number;
  progressAt?: number;
}

const g = globalThis as unknown as { shortsJobs?: Map<string, ShortsJob> };
const jobs: Map<string, ShortsJob> = g.shortsJobs ?? new Map();
if (!g.shortsJobs) g.shortsJobs = jobs;

function dirsOf(slug: string) {
  const d = longformDirs(slug);
  const out = path.join(d.output, "shorts");
  fs.mkdirSync(out, { recursive: true });
  return {
    ...d,
    specFile: path.join(d.longform, "shorts.md"),
    out,
    uploadsFile: path.join(out, "uploads.json"),
    socialFile: path.join(out, "sosyal.json"),
    work: path.join(out, "_work"),
  };
}

type Uploads = Record<string, { videoId: string; url: string; at: string; publishAt: string | null }>;

function readUploads(file: string): Uploads {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Uploads;
  } catch {
    return {};
  }
}

const norm = (x: string) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

export async function shortsSummary(projectId: string) {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = dirsOf(project.slug);
  const text = fs.existsSync(dirs.specFile) ? fs.readFileSync(dirs.specFile, "utf8") : "";
  const parsed = parseShortsFile(text);
  const tsPath = path.join(dirs.longform, "timestamps.json");
  const ts: Array<{ text: string; startSeconds: number; endSeconds: number }> = fs.existsSync(tsPath) ? JSON.parse(fs.readFileSync(tsPath, "utf8")) : [];
  const files = parsed.shorts.map((s) => {
    const p = path.join(dirs.out, `${s.slug}.mp4`);
    return { slug: s.slug, path: fs.existsSync(p) ? p : null, mtimeMs: fs.existsSync(p) ? fs.statSync(p).mtimeMs : null };
  });
  return {
    text: text || SHORTS_TEMPLATE,
    hasSpec: Boolean(text),
    shorts: parsed.shorts,
    warnings: parsed.warnings,
    sentences: ts.map((t, i) => ({ i, text: t.text, seconds: Math.round((t.endSeconds - t.startSeconds) * 10) / 10 })),
    files,
    uploads: readUploads(dirs.uploadsFile),
    job: jobs.get(projectId) ?? null,
    youtube: await youtubeStatusForProject(projectId),
    social: await socialSummary(projectId, dirs.socialFile, parsed.shorts),
  };
}

/** Instagram / TikTok gönderimleri (output/shorts/sosyal.json) ve anlatının kanalının bağlı hesapları. */
type SocialUploads = Record<
  string,
  {
    instagram?: { mediaId: string; url: string | null; at: string };
    tiktok?: { publishId: string; mode: string; privacy: string | null; status: string; at: string };
  }
>;

function readSocialUploads(file: string): SocialUploads {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as SocialUploads;
  } catch {
    return {};
  }
}

async function projectChannel(projectId: string): Promise<{ key: string; name: string | null }> {
  const { loadChannelStore } = await import("@/server/services/channels");
  const store = await loadChannelStore();
  const key = store.assignments[projectId]?.channelId ?? "default";
  return { key, name: store.channels.find((c) => c.id === key)?.name ?? null };
}

async function socialCaptionFor(projectId: string, spec: ShortSpec): Promise<string> {
  const { name } = await projectChannel(projectId);
  const { channelProfileForProject } = await import("@/server/services/channel-setup");
  const { profile } = await channelProfileForProject(projectId).catch(() => ({ profile: null }));
  const language = profile?.language ?? "tr";
  const caption = socialCaption({ title: spec.title, description: spec.description, channelName: name ?? undefined, language });
  // Atif (28.10.2026): yalniz zorunlu lisanslar (CC BY / CC BY-SA), gonderi metninin sonuna tek satir
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { slug: true } }).catch(() => null);
  const credits = project ? photoAttributionText(project.slug, language === "tr" ? "tr" : "en") : "";
  return withPhotoCredits(caption, credits);
}

async function socialSummary(projectId: string, file: string, shorts: ShortSpec[]) {
  const { key } = await projectChannel(projectId);
  const st = socialStatus();
  const ig = st.instagram.accounts.find((a) => a.key === key) ?? null;
  const tt = st.tiktok.accounts.find((a) => a.key === key) ?? null;
  // TikTok taslak yolu açıklama almıyor (API'de alan yok): panel kopyalanacak metni gösterir
  const captions: Record<string, string> = {};
  for (const s of shorts) captions[s.slug] = await socialCaptionFor(projectId, s);
  return {
    captions,
    uploads: readSocialUploads(file),
    plans: socialPlansFor(projectId),
    instagram: ig ? { username: ig.username } : null,
    tiktok: tt ? { username: tt.username, draftOnly: !(tt.scope ?? "").includes("video.publish") } : null,
  };
}

/**
 * Short'u Instagram Reels'e ya da TikTok'a hemen gönderir ve sosyal.json'a yazar (bitene kadar bekler, ~1-2 dk).
 * Hem düğmeler hem de plan zamanlayıcısı (social-plan.ts) bunu kullanır. Gönderilmişse yeniden göndermez.
 */
/** Uzak paylaşım (remote-poster.ts): Short dosyası, açıklama ve başlık; dosya/tarif yoksa null. */
export async function shortSocialPayload(projectId: string, slug: string): Promise<{ file: string; caption: string; title: string } | null> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return null;
  const dirs = dirsOf(project.slug);
  const text = fs.existsSync(dirs.specFile) ? fs.readFileSync(dirs.specFile, "utf8") : "";
  const spec = parseShortsFile(text).shorts.find((s) => s.slug === slug);
  const file = path.join(dirs.out, `${slug}.mp4`);
  if (!spec || !fs.existsSync(file)) return null;
  return { file, caption: await socialCaptionFor(projectId, spec), title: spec.title.replace(/#shorts/gi, "").trim() };
}

/** Uzak sunucunun gönderdiği Short'u yerel kayda işler (publishShortToSocial'ın sonucu gibi; bildirim + olay). */
export async function recordRemoteShortResult(
  projectId: string,
  slug: string,
  platform: SocialPlatform,
  r: { url?: string | null; mediaId?: string | null; mode?: string | null; doneAt?: string | null; caption?: string; title?: string }
): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return;
  const dirs = dirsOf(project.slug);
  const at = r.doneAt || new Date().toISOString();
  const all = readSocialUploads(dirs.socialFile);
  const baslik = r.title || slug;
  if (platform === "instagram") {
    all[slug] = { ...(all[slug] ?? {}), instagram: { mediaId: r.mediaId ?? "", url: r.url ?? null, at } };
    notify({ platform: "instagram", level: "info", title: "Instagram Reels yayında (uzak sunucu)", detail: baslik, projectId, actions: r.url ? [{ label: "Reels'i aç", href: r.url }] : [] });
  } else {
    all[slug] = { ...(all[slug] ?? {}), tiktok: { publishId: r.mediaId ?? "", mode: r.mode === "direct" ? "direct" : "draft", privacy: null, status: "remote", at } };
    if (r.mode !== "direct")
      notify({
        platform: "tiktok",
        level: "action",
        title: "TikTok'a taslak gönderildi — yayınlaman gerek",
        detail: `${baslik} · Telefonda TikTok › Gelen kutusu › bildirimden taslağı aç, açıklamayı yapıştır, Paylaş.`,
        projectId,
        actions: [...(r.caption ? [{ label: "Açıklamayı kopyala", copy: r.caption }] : []), { label: "TikTok'u aç", href: "https://www.tiktok.com/" }],
      });
    else notify({ platform: "tiktok", level: "info", title: "TikTok'ta paylaşıldı (uzak sunucu)", detail: baslik, projectId });
  }
  fs.writeFileSync(dirs.socialFile, JSON.stringify(all, null, 2), "utf8");
  await recordEvent({ projectId, step: "publish", message: `Short ${platform === "instagram" ? "Instagram" : "TikTok"}'a uzak sunucudan gönderildi (${slug})${r.url ? `: ${r.url}` : ""}` });
}

export async function publishShortToSocial(
  projectId: string,
  slug: string,
  platform: SocialPlatform,
  onProgress?: (sent: number, total: number) => void
): Promise<{ url?: string | null }> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = dirsOf(project.slug);
  const text = fs.existsSync(dirs.specFile) ? fs.readFileSync(dirs.specFile, "utf8") : "";
  const spec = parseShortsFile(text).shorts.find((s) => s.slug === slug);
  const file = path.join(dirs.out, `${slug}.mp4`);
  if (!spec) throw new Error(`${slug} tarifte yok`);
  if (!fs.existsSync(file)) throw new Error(`${slug}.mp4 yok — once uretin`);
  const done = readSocialUploads(dirs.socialFile)[slug];
  if (platform === "instagram" && done?.instagram) return { url: done.instagram.url };
  if (platform === "tiktok" && done?.tiktok) return { url: null };
  const { key } = await projectChannel(projectId);
  const caption = await socialCaptionFor(projectId, spec);
  const at = new Date().toISOString();
  const all = readSocialUploads(dirs.socialFile);
  let url: string | null = null;
  const baslik = spec.title.replace(/#shorts/gi, "").trim();
  if (platform === "instagram") {
    const r = await uploadInstagramReel({ accountKey: key, filePath: file, caption, onProgress, trial: true });
    url = r.url;
    all[slug] = { ...(readSocialUploads(dirs.socialFile)[slug] ?? {}), instagram: { ...r, at } };
    notify({ platform: "instagram", level: "info", title: "Instagram Reels yayında", detail: baslik, projectId, actions: r.url ? [{ label: "Reels'i aç", href: r.url }] : [] });
  } else {
    const r = await uploadTiktokVideo({ accountKey: key, filePath: file, caption, onProgress });
    all[slug] = { ...(readSocialUploads(dirs.socialFile)[slug] ?? {}), tiktok: { ...r, at } };
    if (r.mode === "draft")
      notify({
        platform: "tiktok",
        level: "action",
        title: "TikTok'a taslak gönderildi — yayınlaman gerek",
        detail: `${baslik} · Telefonda TikTok › Gelen kutusu › bildirimden taslağı aç, açıklamayı yapıştır, Paylaş.`,
        projectId,
        actions: [{ label: "Açıklamayı kopyala", copy: caption }, { label: "TikTok'u aç", href: "https://www.tiktok.com/" }],
      });
    else notify({ platform: "tiktok", level: "info", title: `TikTok'ta paylaşıldı${r.privacy === "SELF_ONLY" ? " (yalnız ben)" : ""}`, detail: baslik, projectId });
  }
  fs.writeFileSync(dirs.socialFile, JSON.stringify(all, null, 2), "utf8");
  const name = platform === "instagram" ? "Instagram" : "TikTok";
  await recordEvent({ projectId, step: "publish", message: `Short ${name}'a gönderildi (${slug})${url ? `: ${url}` : ""}` });
  return { url };
}

/**
 * Bağlı Instagram/TikTok hesaplarında henüz gönderilmemiş ve planlanmamış hazır Shorts'ları hesabın sıradaki boş saatlerine
 * (günde 3: 08:30 / 13:00 / 19:30) planlar. reslot: planlıları da baştan dizer. Emre 23.10.2026.
 */
export async function planShortsForSocial(projectId: string, opts: { slugs?: string[]; reslot?: boolean; platforms?: SocialPlatform[] } = {}) {
  const summary = await shortsSummary(projectId);
  const { key } = await projectChannel(projectId);
  const ready = summary.shorts.filter((s) => summary.files.find((f) => f.slug === s.slug)?.path && (!opts.slugs || opts.slugs.includes(s.slug)));
  for (const platform of opts.platforms ?? (["instagram", "tiktok"] as const)) {
    if (!summary.social[platform]) continue;
    for (const s of ready) {
      if (summary.social.uploads[s.slug]?.[platform]) continue;
      planSocialShort({ platform, projectId, slug: s.slug, channelKey: key, reslot: opts.reslot });
    }
  }
  // Instagram hikâyeleri (Emre 24.10.2026): maçın kartları + Shorts günde 4 seri × 5 düzenine (zaten planlı olanlara dokunmaz)
  if (summary.social.instagram && (!opts.platforms || opts.platforms.includes("instagram"))) {
    const { planStoriesForProject } = await import("@/server/services/instagram-stories");
    await planStoriesForProject(projectId).catch((err) => recordEvent({ projectId, step: "publish", level: "error", message: `Hikâyeler planlanamadı: ${err instanceof Error ? err.message : err}` }));
  }
  return shortsSummary(projectId);
}

/** Tek Short'u Instagram Reels'e ya da TikTok'a gönderir (Emre'nin düğmesiyle; otomatik değil). */
export async function startShortSocialUpload(projectId: string, slug: string, platform: SocialPlatform) {
  const job = jobs.get(projectId) ?? { running: false, current: null, done: [], failed: {}, upload: null };
  if (job.running || job.upload) throw new Error("Baska bir Shorts isi suruyor");
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = dirsOf(project.slug);
  const summary = await shortsSummary(projectId);
  const spec = summary.shorts.find((s) => s.slug === slug);
  const file = path.join(dirs.out, `${slug}.mp4`);
  const platformName = platform === "instagram" ? "Instagram" : "TikTok";
  if (!spec) throw new Error(`${slug} tarifte yok`);
  if (!fs.existsSync(file)) throw new Error(`${slug}.mp4 yok — once uretin`);
  if (!summary.social[platform]) throw new Error(`Bu anlatının kanalı ${platformName} hesabına bağlı değil (Sistem › Instagram · TikTok)`);
  jobs.set(projectId, job);
  job.upload = { slug, sentBytes: 0, totalBytes: fs.statSync(file).size, platform };
  job.uploadSince = job.progressAt = Date.now();
  const failKey = `${platform}:${slug}`;
  delete job.failed[failKey];
  const onProgress = (sent: number, total: number) => {
    if (job.upload) {
      if (sent !== job.upload.sentBytes) job.progressAt = Date.now();
      job.upload.sentBytes = sent;
      job.upload.totalBytes = total;
    }
  };
  void (async () => {
    try {
      await publishShortToSocial(projectId, slug, platform, onProgress);
      // Elle gönderildi: bu Short'un o platformdaki planı düşer, saat sıradaki Short'a kalır
      cancelSocialPlan(platform, projectId, slug);
    } catch (err) {
      job.failed[failKey] = err instanceof Error ? err.message.slice(0, 300) : String(err);
      await recordEvent({ projectId, step: "publish", level: "error", message: `Short ${platformName}'a gönderilemedi (${slug}): ${job.failed[failKey]}` });
    } finally {
      job.upload = null;
    }
  })();
  return shortsSummary(projectId);
}

/**
 * Bitmis uzun videodan otomatik Shorts tarifi (en iyi 3 bolum) yazar ve kaydeder.
 * Mevcut tarif varsa replace=false iken dokunmaz.
 */
export async function suggestShortsSpec(projectId: string, opts: { replace?: boolean; count?: number; append?: boolean } = {}) {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = dirsOf(project.slug);
  // append (24.10.2026): mevcut tarif aynen kalır, kullanılmamış bölümlerden `count` ek Short sona eklenir
  const mevcutMetin = fs.existsSync(dirs.specFile) ? fs.readFileSync(dirs.specFile, "utf8") : "";
  const mevcut = opts.append ? parseShortsFile(mevcutMetin).shorts : [];
  if (mevcutMetin.trim() && !opts.replace && !opts.append) {
    throw new Error("Shorts tarifi zaten var; üzerine yazmak için 'Yeniden öner' deyin");
  }
  const tsPath = path.join(dirs.longform, "timestamps.json");
  if (!fs.existsSync(tsPath)) throw new Error("Önce sesi üretin (timestamps.json yok)");
  const ts: Array<{ text: string; startSeconds: number; endSeconds: number }> = JSON.parse(fs.readFileSync(tsPath, "utf8"));
  const lf = parseLongformSettings(longformSettingsSource(project));
  const story = await prisma.story.findUnique({ where: { projectId_languageVariant: { projectId, languageVariant: "primary" } } });
  const scenes = parseSceneScript(story?.fullStory || "") ?? [];

  // Dil, kanal adi ve bolum kelimeleri kanal profilinden (kanalsiz anlati: The Sunrise Lands varsayilanlari)
  const { channelProfileForProject } = await import("@/server/services/channel-setup");
  const channel = await channelProfileForProject(projectId);

  // Cumleleri sahnelere sirayla esle; bolum = son "Chapter/Bölüm/Epilogue/Opening" (ya da kanalin bolum kelimesi) basligi.
  const chapterOf: string[] = [];
  let chapter = scenes[0]?.title || "intro";
  for (const sc of scenes) {
    if (/^(Chapter|Bölüm|Epilogue|Opening|Son söz|Giriş)\b/i.test(sc.title) || parseChapterHeading(sc.title, channel.profile.chapterWords)) {
      chapter = sc.title;
    }
    chapterOf.push(chapter);
  }
  const queue = scenes.flatMap((sc, k) =>
    splitSentences(sc.narration).map((t, j) => ({ key: normalizeSentenceKey(t), scene: sc.code, title: sc.title, chapter: chapterOf[k], start: j === 0 }))
  );
  let q = 0;
  const sentences: SuggestSentence[] = ts.map((t, i) => {
    const key = normalizeSentenceKey(t.text);
    let hit = -1;
    for (let k = q; k < Math.min(queue.length, q + 6); k++) if (queue[k].key === key) { hit = k; break; }
    const m = hit >= 0 ? queue[hit] : queue[Math.min(q, queue.length - 1)];
    if (hit >= 0) q = hit + 1;
    return {
      i,
      text: t.text,
      seconds: Math.max(0, t.endSeconds - t.startSeconds),
      scene: m?.scene ?? "",
      sceneTitle: m?.title ?? project.title,
      chapter: m?.chapter ?? "intro",
      sceneStart: Boolean(m?.start && hit >= 0),
    };
  });

  const theme = /^tema:(.+)$/.exec(lf.musicFileName || "")?.[1];
  const musicRoot = path.join(process.cwd(), "music");
  const musicFiles =
    theme && fs.existsSync(path.join(musicRoot, theme))
      ? fs.readdirSync(path.join(musicRoot, theme)).filter((f) => /\.(mp3|m4a|wav|ogg)$/i.test(f)).map((f) => `${theme}/${f}`)
      : [];
  const { getPublishState } = await import("@/server/services/longform-publish");
  const publish = await getPublishState(projectId).catch(() => null);
  const channelName = channel.channelName || (await fallbackChannelName());
  const sopts: SuggestOptions = {
    speedUp: Math.max(0.5, SHORTS_TEMPO / (lf.voiceStudio?.tempo || 1)),
    count: opts.count ?? 3,
    // Kanala bagli anlatida aciklama kanalin dilinde; kanalsizda bugunku gibi ses dili
    language: channel.channelId ? channel.profile.language : lf.voiceStudio?.language || "en",
    videoTitle: publish?.saved.title || project.title,
    channelName,
    tags: publish?.saved.tags ?? [],
    musicFiles,
    musicCredit: (file) =>
      `Music: "${path.basename(file).replace(/\.[^.]+$/, "")}" by Kevin MacLeod (incompetech.com), licensed under CC BY 4.0 http://creativecommons.org/licenses/by/4.0/`,
    ...(opts.append
      ? {
          excludeSentences: mevcut.flatMap((s) => s.sentences),
          startIndex: mevcut.length + 1,
          // müzik de mevcutların devamından (aynı parça art arda gelmesin)
          musicFiles: musicFiles.slice(mevcut.length % Math.max(1, musicFiles.length)).concat(musicFiles.slice(0, mevcut.length % Math.max(1, musicFiles.length))),
        }
      : {}),
  };
  const picked = pickShorts(sentences, sopts);
  if (picked.length === 0) throw new Error("Uygun bölüm bulunamadı (30–55 sn arası ardışık cümle yok)");
  // Baslik/etiket/aciklama basi arama odakli (lib/shorts-seo.ts); render alanlarina dokunmaz
  const { shortsSeoForProject } = await import("@/server/services/longform-publish");
  const seo = await shortsSeoForProject(projectId).catch(() => null);
  const yeni = buildShortsSpec(picked, sentences, sopts);
  const yeniSeo = seo ? applyShortsSeo(yeni, seo) : yeni;
  fs.writeFileSync(dirs.specFile, opts.append ? `${mevcutMetin.replace(/\s+$/, "")}\n\n${yeniSeo}` : yeniSeo, "utf8");
  await recordEvent({ projectId, step: "shorts", message: `Otomatik Shorts önerisi: ${picked.map((p) => `${p.slug} (${p.seconds} sn)`).join(", ")}` });
  return shortsSummary(projectId);
}

/** Mevcut shorts.md'yi SEO duzenine getirir (Bant/Cumleler/Muzik ayni kalir; yeniden render gerekmez). */
export async function refreshShortsSeo(projectId: string) {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = dirsOf(project.slug);
  if (!fs.existsSync(dirs.specFile)) throw new Error("Shorts tarifi yok");
  const { shortsSeoForProject } = await import("@/server/services/longform-publish");
  const seo = await shortsSeoForProject(projectId);
  if (!seo) throw new Error("Bu anlatı için SEO düzeni yok (maç verisi ya da belgesel kanalı değil)");
  fs.writeFileSync(dirs.specFile, applyShortsSeo(fs.readFileSync(dirs.specFile, "utf8"), seo), "utf8");
  await recordEvent({ projectId, step: "shorts", message: "Shorts metinleri SEO düzenine getirildi" });
  return shortsSummary(projectId);
}

export async function saveShortsSpec(projectId: string, text: string) {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  fs.writeFileSync(dirsOf(project.slug).specFile, text, "utf8");
  return shortsSummary(projectId);
}

async function ff(args: string[], timeoutMs = 600_000): Promise<void> {
  const s = await getSettings();
  await runFfmpeg(["-y", "-hide_banner", "-loglevel", "error", ...args], timeoutMs, s.ffmpegPath || "ffmpeg");
}

async function encodeVideo(args: string[], out: string): Promise<void> {
  try {
    await ff([...args, "-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "19", "-b:v", "0", "-pix_fmt", "yuv420p", out]);
  } catch {
    await ff([...args, "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", out]);
  }
}

async function renderShort(project: { id: string; slug: string }, spec: ShortSpec, voiceTempo: number): Promise<string> {
  const dirs = dirsOf(project.slug);
  const work = path.join(dirs.work, spec.slug);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const ts: Array<{ text: string; startSeconds: number; endSeconds: number }> = JSON.parse(
    fs.readFileSync(path.join(dirs.longform, "timestamps.json"), "utf8")
  );
  const voiceWav = path.join(dirs.longform, "voice.wav");
  if (!fs.existsSync(voiceWav)) throw new Error("voice.wav yok — once sesi uretin");
  const clips = await prisma.clip.findMany({ where: { projectId: project.id, languageVariant: "primary" }, orderBy: { index: "asc" } });
  const imageFor = (text: string): string | null => {
    const n = norm(text);
    const c = clips.find((cl) => norm(cl.dialogue || "").includes(n));
    if (!c?.sceneImagePath || !fs.existsSync(c.sceneImagePath)) return null;
    // Spor kartlarinin dikeyi varsa o (yatay kart kirpilinca yazilar kesiliyordu, Emre 23.10.2026)
    for (const dir of ["onizleme-grafikleri", "spor-grafikleri", "tenis-grafikleri"]) {
      const v = path.join(dirs.longform, dir, `dikey-${path.basename(c.sceneImagePath).replace(/\.(jpe?g|webp)$/i, ".png")}`);
      if (fs.existsSync(v)) return v;
    }
    return c.sceneImagePath;
  };
  const isVertical = (img: string) => /^dikey-/.test(path.basename(img));
  // Spor kanalinda bant gazete diliyle (Impact, kagit serit); belgeselde eski TSL Title
  const sportsLook = ["onizleme.json", "mac.json", "tenis-kartlari.json"].some((n) => fs.existsSync(path.join(dirs.longform, n)));
  const tempo = Math.max(0.5, SHORTS_TEMPO / (voiceTempo || 1));

  // 1) Ses
  const sil = path.join(work, "sil.wav");
  await ff(["-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", (PAUSE * tempo).toFixed(3), "-c:a", "pcm_s16le", sil]);
  const parts: string[] = [];
  const cues: Array<{ start: number; end: number; text: string; img: string | null }> = [];
  let t = 0;
  for (let k = 0; k < spec.sentences.length; k++) {
    const s = ts[spec.sentences[k]];
    if (!s) throw new Error(`${spec.slug}: ${spec.sentences[k]} numarali cumle yok (toplam ${ts.length})`);
    const f = path.join(work, `s${k}.wav`);
    // Cumle araligi uzun formdaki esi (sahne sonu 1.2 sn'ye kadar) da icerir: basi/sonu kirpilir, aradaki es hep PAUSE olur.
    await ff([
      "-ss", s.startSeconds.toFixed(3), "-to", s.endSeconds.toFixed(3), "-i", voiceWav,
      "-af", `${SHORT_TRIM},areverse,${SHORT_TRIM},areverse,apad=pad_dur=0.04`,
      "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", f,
    ]);
    const d = (await probeDurationSeconds(f)) / tempo;
    cues.push({ start: t, end: t + d, text: s.text, img: imageFor(s.text) });
    parts.push(f);
    t += d;
    if (k < spec.sentences.length - 1) {
      parts.push(sil);
      t += PAUSE;
    }
  }
  const list = path.join(work, "list.txt");
  fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"), "utf8");
  const voice = path.join(work, "voice.wav");
  await ff(["-f", "concat", "-safe", "0", "-i", list, "-af", `atempo=${tempo.toFixed(4)}`, "-ac", "1", "-ar", "48000", voice]);
  const total = (await probeDurationSeconds(voice)) + 0.8;

  // 2) Gorseller: ayni gorsel ardisik cumlelerde tek klip, sirayla saga / sola kayar
  const fallbackImg = cues.find((c) => c.img)?.img;
  if (!fallbackImg) throw new Error(`${spec.slug}: cumlelerin gorseli bulunamadi`);
  const groups: Array<{ img: string; start: number; end: number }> = [];
  cues.forEach((c, k) => {
    const img = c.img || groups[groups.length - 1]?.img || fallbackImg;
    const end = k < cues.length - 1 ? cues[k + 1].start : total;
    const last = groups[groups.length - 1];
    if (last && last.img === img) last.end = end;
    else groups.push({ img, start: k === 0 ? 0 : c.start, end });
  });
  const clipsOut: string[] = [];
  for (let k = 0; k < groups.length; k++) {
    const gr = groups[k];
    const d = Math.max(0.5, gr.end - gr.start);
    const out = path.join(work, `v${k}.mp4`);
    const x = `(iw-${W})*(${k % 2 === 0 ? `0.30+0.40*t/${d.toFixed(3)}` : `0.70-0.40*t/${d.toFixed(3)}`})`;
    // Dikey kart: kirpma yok, cok hafif yaklasma (1 → 1.03, butun sureye yayili)
    const vf = isVertical(gr.img)
      ? `scale=${W * 2}:${H * 2}:flags=lanczos,zoompan=z='1+0.03*on/${Math.max(2, Math.round(d * FPS))}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${Math.max(2, Math.round(d * FPS))}:s=${W}x${H}:fps=${FPS},format=yuv420p`
      : `scale=-2:${Math.round(H * 1.06)},crop=${W}:${H}:${x}:(ih-${H})/2,format=yuv420p`;
    await encodeVideo(
      ["-loop", "1", "-framerate", String(FPS), "-i", gr.img, "-t", d.toFixed(3), "-vf", vf, "-r", String(FPS), "-an"],
      out
    );
    clipsOut.push(out);
  }
  const vlist = path.join(work, "vlist.txt");
  fs.writeFileSync(vlist, clipsOut.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"), "utf8");
  const silent = path.join(work, "silent.mp4");
  await ff(["-f", "concat", "-safe", "0", "-i", vlist, "-c", "copy", silent]);

  // 3) Baslik bandi + altyazi
  const band = spec.band.split("|").map((s) => s.trim()).filter(Boolean).join("\\N");
  const ass = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    "WrapStyle: 2",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    sportsLook
      ? "Style: Title,Impact,70,&H00131415,&H000000FF,&H00DAE6EC,&H00DAE6EC,0,0,0,0,100,100,1,0,3,20,0,8,60,60,118,1"
      : "Style: Title,TSL Title,64,&H0070C8EE,&H000000FF,&H00000000,&H90000000,0,0,0,0,100,100,1,0,3,18,0,8,60,60,230,1",
    // Spor: dikey kartin bos alt kismi (kart metniyle cakismaz), murekkep serit uzerinde; belgesel: eski konum
    sportsLook
      ? "Style: Sub,Bahnschrift,56,&H00D7E4EA,&H000000FF,&H00131415,&H00131415,1,0,0,0,100,100,0,0,3,14,0,2,80,80,360,1"
      : "Style: Sub,Arial,62,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,5,2,2,70,70,560,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...(band ? [`Dialogue: 1,${assTime(0)},${assTime(total)},Title,,0,0,0,,{\\fad(300,0)}${band}`] : []),
    ...cues.map((c) => `Dialogue: 0,${assTime(c.start)},${assTime(c.end + 0.05)},Sub,,0,0,0,,${wrapCaption(c.text)}`),
  ].join("\n");
  const assPath = path.join(work, "overlay.ass");
  fs.writeFileSync(assPath, ass, "utf8");
  const esc = (p: string) => p.replace(/\\/g, "/").replace(":", "\\:");
  const markaFont = path.join(process.cwd(), "brand", "fonts");
  const fontsDir = fs.existsSync(markaFont) ? markaFont : path.join(process.cwd(), "fonts");

  // 4) Montaj: ses basta dengelenir, muzik kisik + konusmada ducking
  // Muzik yolu yalniz music/ klasorunun icinde olabilir.
  const musicRoot = path.join(process.cwd(), "music");
  const musicCandidate = spec.music ? path.resolve(musicRoot, spec.music) : "";
  const music = musicCandidate && musicCandidate.startsWith(musicRoot + path.sep) ? musicCandidate : "";
  const hasMusic = Boolean(music && fs.existsSync(music));
  const out = path.join(dirs.out, `${spec.slug}.mp4`);
  const voiceChain = `[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,loudnorm=I=-14:TP=-1.5:LRA=9,apad=whole_dur=${total.toFixed(3)}`;
  const audio = hasMusic
    ? `${voiceChain},asplit=2[voice][key];[2:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,loudnorm=I=-16:TP=-2:LRA=7,volume=0.25,afade=t=in:d=0.8[bgraw];[bgraw][key]sidechaincompress=threshold=0.05:ratio=3:attack=30:release=250[bg];[voice][bg]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.89:level=false,afade=t=out:st=${(total - 0.8).toFixed(3)}:d=0.8[a]`
    : `${voiceChain},alimiter=limit=0.89:level=false[a]`;
  await encodeVideo(
    [
      "-i", silent, "-i", voice, ...(hasMusic ? ["-stream_loop", "-1", "-i", music] : []),
      "-filter_complex", `[0:v]ass='${esc(assPath)}':fontsdir='${esc(fontsDir)}'[v];${audio}`,
      "-map", "[v]", "-map", "[a]", "-t", total.toFixed(3), "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart",
    ],
    out
  );
  fs.rmSync(work, { recursive: true, force: true });
  return out;
}

export async function startShortsRender(projectId: string, slugs?: string[]) {
  const existing = jobs.get(projectId);
  if (existing?.running) throw new Error("Shorts zaten uretiliyor");
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const lf = parseLongformSettings(longformSettingsSource(project as { longformSettings?: string; seriesHook?: string }));
  const summary = await shortsSummary(projectId);
  if (!summary.hasSpec) throw new Error("Once Shorts tarifini kaydedin");
  const queue = summary.shorts.filter((s) => !slugs?.length || slugs.includes(s.slug));
  const job: ShortsJob = { running: true, current: null, done: [], failed: {}, upload: null, runningSince: Date.now() };
  jobs.set(projectId, job);
  void (async () => {
    try {
      for (const spec of queue) {
        job.current = spec.slug;
        try {
          await renderShort(project, spec, lf.voiceStudio.tempo || 1);
          job.done.push(spec.slug);
        } catch (err) {
          job.failed[spec.slug] = err instanceof Error ? err.message.slice(0, 300) : String(err);
        }
      }
      await recordEvent({ projectId, step: "longform", message: `Shorts: ${job.done.length} hazir${Object.keys(job.failed).length ? `, ${Object.keys(job.failed).length} hata` : ""}` });
    } finally {
      job.running = false;
      job.current = null;
    }
  })();
  return shortsSummary(projectId);
}

/** Ana videonun YouTube adresi (yuklendiyse): output/publish/youtube.json › uploads[target=main]. */
export function mainVideoUrl(slug: string): string | null {
  try {
    const file = path.join(longformDirs(slug).output, "publish", "youtube.json");
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as { uploads?: Array<{ target: string; url: string }> };
    const main = [...(saved.uploads ?? [])].reverse().find((u) => u.target === "main" && u.url);
    return main?.url ?? null;
  } catch {
    return null;
  }
}

/** Short aciklamasinin ilk satirina ana videonun linki (Shorts'tan uzun videoya izleyici tasir). */
/** Zorunlu foto atfi (yalniz CC BY / CC BY-SA, tek satir; bos ise degismez) aciklamanin sonuna; zaten varsa eklenmez. */
export function withPhotoCredits(description: string, credits: string): string {
  if (!credits.trim() || description.includes(credits.trim())) return description;
  return `${description.trimEnd()}\n\n${credits.trim()}`.slice(0, 5000);
}

export function withMainVideoLink(description: string, url: string | null, language: string): string {
  if (!url || description.includes(url)) return description;
  const line = language.toLowerCase().startsWith("tr") ? `▶ Videonun tamamı: ${url}` : `▶ Full video: ${url}`;
  return `${line}\n\n${description}`.slice(0, 5000);
}

type UploadOpts = { privacy: "private" | "unlisted" | "public"; publishAt: string | null };

/** Tek Short'u yukler; bitene kadar bekler. Kanal bagli degilse hata. */
async function uploadOneShort(projectId: string, slug: string, opts: UploadOpts, job: ShortsJob): Promise<void> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = dirsOf(project.slug);
  const summary = await shortsSummary(projectId);
  const spec = summary.shorts.find((s) => s.slug === slug);
  const file = path.join(dirs.out, `${slug}.mp4`);
  if (!spec) throw new Error(`${slug} tarifte yok`);
  if (!fs.existsSync(file)) throw new Error(`${slug}.mp4 yok — once uretin`);
  if (!summary.youtube.connected || !summary.youtube.accountKey) {
    throw new Error("Bu anlatinin kanali YouTube'a bagli degil — Ayarlar › YouTube'da kanalin yanindaki Bagla'ya basin");
  }
  // Shorts <= 59 sn (Emre 29.10.2026)
  const durErr = shortsDurationError(await probeDurationSeconds(file).catch(() => 0));
  if (durErr) {
    job.failed[slug] = durErr;
    await recordEvent({ projectId, step: "publish", level: "error", message: `Short yuklenemedi (${slug}): ${durErr}` });
    throw new Error(durErr);
  }
  // 14.11 (Antigravity denetimi): panel Shorts yuklemesi yayin kapisini hic cagirmiyordu → yuklenecek DOSYA kalite-kapisi --yayin'dan gecmeli (ses akisi, son denetim, Gemini, elestirmen KRITIK)
  const { createHash } = await import("node:crypto");
  const parmak = createHash("sha1").update(fs.readFileSync(file)).digest("hex");
  // ayni dosya (bayt bayt) kalite-kapisi --yayin'dan GECTIYSE kayit data/kapi-gecen/<sha1>.json; yoksa kapi burada kosulur
  const betik = path.join(process.cwd(), "scripts", "hareket", "kalite-kapisi.cjs");
  // Açık sürüm: kalite kapısı betiği pakette yoksa bu adım atlanır.
  if (fs.existsSync(betik) && !fs.existsSync(path.join(process.cwd(), "data", "kapi-gecen", `${parmak}.json`))) {
    const { spawn } = await import("node:child_process");
    const sonuc = await new Promise<{ kod: number; cikti: string }>((resolve) => {
      const c = spawn(process.execPath, [betik, "--yayin", file], { windowsHide: true });
      let cikti = "";
      c.stdout.on("data", (d) => { cikti += String(d); });
      c.stderr.on("data", (d) => { cikti += String(d); });
      c.on("close", (kod) => resolve({ kod: kod ?? 1, cikti }));
      c.on("error", (e) => resolve({ kod: 1, cikti: String(e) }));
    });
    if (sonuc.kod !== 0) {
      const neden = `YAYIN KAPISI GECMEDI: ${sonuc.cikti.split("\n").filter((x) => x.startsWith("- ")).slice(0, 4).join(" ").slice(0, 400)}`;
      job.failed[slug] = neden;
      await recordEvent({ projectId, step: "publish", level: "error", message: `Short yuklenmedi (${slug}): ${neden}` });
      throw new Error(neden);
    }
  }
  // Ayni kanalda Shorts arasi >= 3 sa: istenen saat doluysa en yakin uygun saate it
  if (opts.publishAt) {
    const taken = await channelTakenShortSlots(projectId).catch(() => [] as string[]);
    const want = Date.parse(opts.publishAt);
    const ok = nudgeShortSlot(want, taken.map((x) => Date.parse(x)));
    if (ok !== want) {
      opts = { ...opts, publishAt: new Date(ok).toISOString() };
      await recordEvent({ projectId, step: "publish", message: `Short ${slug}: yayın saati 3 saat kuralı için ${opts.publishAt} olarak itildi` });
    }
  }
  job.upload = { slug, sentBytes: 0, totalBytes: fs.statSync(file).size };
  job.uploadSince = job.progressAt = Date.now();
  // Kategori ve video dili kanal profilinden (Sunrise Lands: 27 / en)
  const { channelProfileForProject } = await import("@/server/services/channel-setup");
  const { profile } = await channelProfileForProject(projectId).catch(() => ({ profile: null }));
  try {
    const title = /#shorts/i.test(spec.title) ? spec.title : `${spec.title} #shorts`.slice(0, 100);
    const res = await uploadYoutubeVideo({
      accountKey: summary.youtube.accountKey,
      filePath: file,
      title,
      // Atif (28.10.2026): kartin uzerinde yok; zorunlu lisanslar (CC BY*) aciklamada (photoCredits)
      description: withPhotoCredits(withMainVideoLink(spec.description, mainVideoUrl(project.slug), profile?.language ?? "en"), photoAttributionText(project.slug, profile?.language === "tr" ? "tr" : "en")),
      tags: spec.tags,
      privacy: opts.privacy,
      publishAt: opts.publishAt,
      ...(profile ? { categoryId: profile.youtubeCategoryId, language: profile.language } : {}),
      // 08.11 (Emre/Gemini plani): Shorts abonelere bildirim gondermez; gunun tek bildirimi uzun video
      notifySubscribers: false,
      onProgress: (sent, total) => {
        if (job.upload) {
          if (sent !== job.upload.sentBytes) job.progressAt = Date.now();
          job.upload.sentBytes = sent;
          job.upload.totalBytes = total;
        }
      },
    });
    const uploads = readUploads(dirs.uploadsFile);
    uploads[slug] = { ...res, at: new Date().toISOString(), publishAt: opts.publishAt };
    fs.writeFileSync(dirs.uploadsFile, JSON.stringify(uploads, null, 2), "utf8");
    await recordEvent({ projectId, step: "publish", message: `Short yuklendi (${slug}): ${res.url}` });
    // Kanalin Shorts oynatma listesine (youtube-ayarlari.json "autoPlaylists.shorts")
    {
      const { autoAddToPlaylist } = await import("@/server/services/youtube-tools");
      await autoAddToPlaylist(summary.youtube.accountKey!, "shorts", res.videoId);
    }
    notify({
      platform: "youtube",
      level: "info",
      title: opts.publishAt ? `YouTube Shorts planlandı · ${new Date(opts.publishAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" })}` : "YouTube Shorts yüklendi",
      detail: spec.title.replace(/#shorts/gi, "").trim(),
      projectId,
      actions: [{ label: "YouTube'da aç", href: res.url }],
    });
    // Emre 23.10.2026: kanal Instagram/TikTok'a bağlıysa Short orada da kendi düzeninde (günde 3) sıradaki boş saate planlanır
    await planShortsForSocial(projectId, { slugs: [slug] }).catch(() => {});
  } catch (err) {
    job.failed[slug] = err instanceof Error ? err.message.slice(0, 300) : String(err);
    await recordEvent({ projectId, step: "publish", level: "error", message: `Short yuklenemedi (${slug}): ${job.failed[slug]}` });
    throw err;
  } finally {
    job.upload = null;
  }
}

export async function startShortUpload(projectId: string, slug: string, opts: UploadOpts) {
  const job = jobs.get(projectId) ?? { running: false, current: null, done: [], failed: {}, upload: null };
  if (job.running || job.upload) throw new Error("Baska bir Shorts isi suruyor");
  // 29.10: ayni Short ikinci kez YUKLENMEZ (kuyruk yeniden denemesi Sunrise short6'yi 10 kez yukledi). Yeniden yukleme gerekiyorsa uploads.json'dan kaydi elle sil.
  {
    const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    const prev = readUploads(dirsOf(p.slug).uploadsFile)[slug];
    if (prev?.videoId) throw new Error(`Bu Short zaten yuklendi (${prev.videoId}); ikinci kez yuklenmez`);
  }
  jobs.set(projectId, job);
  // Hizli kontroller (tarif, dosya, kanal) hemen hata versin
  const summary = await shortsSummary(projectId);
  if (!summary.youtube.connected || !summary.youtube.accountKey) {
    throw new Error("Bu anlatinin kanali YouTube'a bagli degil — Ayarlar › YouTube'da kanalin yanindaki Bagla'ya basin");
  }
  const durErr = shortsDurationError(await probeDurationSeconds(path.join(dirsOf((await prisma.project.findUniqueOrThrow({ where: { id: projectId } })).slug).out, `${slug}.mp4`)).catch(() => 0));
  if (durErr) throw new Error(durErr);
  void uploadOneShort(projectId, slug, opts, job).catch(() => {});
  return shortsSummary(projectId);
}

/**
 * Yuklenmemis tum Shorts'lari sirayla planli (gizli + publishAt) yukler.
 * Spor kanali (match-review, Emre 22.10.2026): her gun 08:30 / 13:00 / 19:30 (Istanbul); ana videodan en az 1 saat sonraki
 * ilk saatten baslar (gece yarisi cikan video → ertesi gun uc saat).
 * Ingilizce spor kanali (Court Lore, kategori 17; Emre 24.10.2026 "spor kanalina gunde 1 neden?"): her gun 13:00 / 17:00 / 21:00 UTC
 * (ABD 09:00 / 13:00 / 17:00 ET), ana videodan en az 1 saat sonra.
 * Belgesel: ana videonun (yoksa bugunun) ertesi gununden her gun 20:00 (Istanbul).
 * taken: kanalin baska anlatilarinda zaten planli saatler (ayni saate ikinci Short konmaz).
 */
export type ShortsCadence = "match-review" | "sports-en" | "documentary";
const DAILY_SLOTS_UTC: Record<Exclude<ShortsCadence, "documentary">, Array<[number, number]>> = {
  // Istanbul UTC+3 sabit: 08:30 / 13:00 / 19:30 TR
  "match-review": [[5, 30], [10, 0], [16, 30]],
  "sports-en": [[13, 0], [17, 0], [21, 0]],
};

export function shortsScheduleSlots(
  count: number,
  opts: { format: ShortsCadence; startAt?: Date; now?: Date; taken?: Iterable<string> }
): string[] {
  const now = opts.now ?? new Date();
  const busy = [...(opts.taken ?? [])].map((s) => Date.parse(s)); // 29.10.2026: ayni kanalda Shorts arasi >= 3 sa (isGapOk)
  const slots: string[] = [];
  if (opts.format !== "documentary") {
    const earliest = Math.max((opts.startAt ?? now).getTime(), now.getTime()) + 60 * 60_000;
    const day0 = new Date(earliest - 3 * 3600_000); // Istanbul takvim gunu
    for (let d = 0; slots.length < count && d < 120; d++) {
      for (const [h, m] of DAILY_SLOTS_UTC[opts.format]) {
        const t = Date.UTC(day0.getUTCFullYear(), day0.getUTCMonth(), day0.getUTCDate() + d, h, m, 0);
        if (t >= earliest && slots.length < count && isGapOk(t, busy)) {
          slots.push(new Date(t).toISOString());
          busy.push(t);
        }
      }
    }
    return slots;
  }
  // Istanbul UTC+3 sabit: 20:00 TR = 17:00 UTC. Ana video planliysa Shorts onun ERTESI gununden baslar
  // (24.10.2026: Court Lore'da ilk Short ana videoyla ayni dakikaya dusuyordu)
  // (24.10.2026 "hazır videoyu bekletme": ana videodan en az 2 saat sonraki ilk 20:00 TR — ayni gun olabilir)
  const from = new Date(Math.max(now.getTime(), opts.startAt?.getTime() ?? 0));
  for (let d = 0; slots.length < count && d < 400; d++) {
    const t = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + d, 17, 0, 0);
    if (t >= from.getTime() + 2 * 3600_000 && isGapOk(t, busy)) {
      slots.push(new Date(t).toISOString());
      busy.push(t);
    }
  }
  return slots;
}

/** Kanalin planli Shorts saatleri (tum anlatilarin output/shorts/uploads.json'u, gelecektekiler) */
async function channelTakenShortSlots(projectId: string, opts: { excludeSelf?: boolean } = {}): Promise<string[]> {
  const { loadChannelStore } = await import("@/server/services/channels");
  const store = await loadChannelStore();
  const channelId = store.assignments[projectId]?.channelId;
  const ids = channelId ? Object.entries(store.assignments).filter(([, x]) => x.channelId === channelId).map(([id]) => id) : [projectId];
  const projects = await prisma.project.findMany({ where: { id: { in: ids.filter((id) => !opts.excludeSelf || id !== projectId) } }, select: { slug: true } });
  const out: string[] = [];
  for (const p of projects) {
    try {
      const up = JSON.parse(fs.readFileSync(path.join(longformDirs(p.slug).output, "shorts", "uploads.json"), "utf8")) as Record<string, { publishAt?: string | null; at?: string }>;
      // Planlilar + son 3 saatte yayinlananlar (publishAt yoksa yukleme ani = anlik yayin); 3 sa kurali icin
      for (const u of Object.values(up)) {
        const when = u.publishAt ?? u.at;
        if (when && Date.parse(when) > Date.now() - 3 * 3600_000) out.push(when);
      }
    } catch {
      /* yukleme yok */
    }
  }
  return out;
}

/**
 * Yuklu ama henuz yayinlanmamis (planli) Shorts'lari bastan dizer (24.10.2026: Emre ana videoyu erken yayinladi, Shorts'lar
 * ertesi gune diziliydi → "aylardir video yok, sacma planlama"). Simdiki kanal temposuyla, startAt'ten (vars. simdi) sonraki
 * bos saatlere, mevcut sirayi koruyarak. Yayinda olanlara dokunulmaz.
 */
export async function rescheduleShorts(projectId: string, opts: { startAt?: string | null } = {}): Promise<Array<{ slug: string; from: string | null; to: string; result: string }>> {
  const summary = await shortsSummary(projectId);
  if (!summary.youtube.connected || !summary.youtube.accountKey) throw new Error("Bu anlatinin kanali YouTube'a bagli degil");
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = dirsOf(project.slug);
  const uploads = readUploads(dirs.uploadsFile);
  const pending = Object.entries(uploads)
    .filter(([, u]) => u.publishAt && Date.parse(u.publishAt) > Date.now() + 5 * 60_000)
    .sort((a, b) => Date.parse(a[1].publishAt!) - Date.parse(b[1].publishAt!));
  if (!pending.length) return [];
  const { channelProfileForProject } = await import("@/server/services/channel-setup");
  const { profile } = await channelProfileForProject(projectId).catch(() => ({ profile: null }));
  const cadence: ShortsCadence =
    profile?.format === "match-review" ? "match-review" : profile?.youtubeCategoryId === "17" ? "sports-en" : "documentary";
  const start = opts.startAt ? new Date(opts.startAt) : new Date();
  // match-review/sports-en en erken startAt + 1 sa verir; "hemen" icin 1 sa geri al
  const slots = shortsScheduleSlots(pending.length, {
    format: cadence,
    startAt: new Date(start.getTime() - 55 * 60_000),
    taken: await channelTakenShortSlots(projectId, { excludeSelf: true }).catch(() => []),
  });
  const { rescheduleYoutubeVideo } = await import("@/server/services/youtube");
  const out: Array<{ slug: string; from: string | null; to: string; result: string }> = [];
  for (const [i, [slug, u]] of pending.entries()) {
    const to = slots[i];
    if (!to || to === u.publishAt) {
      out.push({ slug, from: u.publishAt, to: u.publishAt ?? "", result: "ayni" });
      continue;
    }
    try {
      const r = await rescheduleYoutubeVideo(summary.youtube.accountKey, u.videoId, to);
      if (r === "updated") uploads[slug] = { ...u, publishAt: to };
      out.push({ slug, from: u.publishAt, to, result: r });
    } catch (err) {
      out.push({ slug, from: u.publishAt, to, result: `hata: ${err instanceof Error ? err.message : String(err)}` });
    }
  }
  fs.writeFileSync(dirs.uploadsFile, JSON.stringify(uploads, null, 2), "utf8");
  await recordEvent({ projectId, step: "publish", message: `Shorts yeniden planlandı: ${out.filter((o) => o.result === "updated").length}/${out.length}` });
  return out;
}

export async function startScheduleAllShorts(projectId: string, opts: { startAt?: string | null } = {}) {
  const job = jobs.get(projectId) ?? { running: false, current: null, done: [], failed: {}, upload: null };
  if (job.running || job.upload) throw new Error("Baska bir Shorts isi suruyor");
  const summary = await shortsSummary(projectId);
  if (!summary.youtube.connected || !summary.youtube.accountKey) {
    throw new Error("Bu anlatinin kanali YouTube'a bagli degil — Ayarlar › YouTube'da kanalin yanindaki Bagla'ya basin");
  }
  const pending = summary.shorts.filter((s) => !summary.uploads[s.slug] && summary.files.find((f) => f.slug === s.slug)?.path);
  if (pending.length === 0) throw new Error("Yüklenecek hazır Short yok (önce üretin)");
  const { channelProfileForProject } = await import("@/server/services/channel-setup");
  const { profile } = await channelProfileForProject(projectId).catch(() => ({ profile: null }));
  const cadence: ShortsCadence =
    profile?.format === "match-review" ? "match-review" : profile?.youtubeCategoryId === "17" ? "sports-en" : "documentary";
  const slots = shortsScheduleSlots(pending.length, {
    format: cadence,
    taken: await channelTakenShortSlots(projectId).catch(() => []),
    ...(opts.startAt ? { startAt: new Date(opts.startAt) } : {}),
  });
  job.running = true;
  job.runningSince = Date.now();
  job.failed = {};
  jobs.set(projectId, job);
  void (async () => {
    try {
      for (const [i, spec] of pending.entries()) {
        job.current = spec.slug;
        try {
          await uploadOneShort(projectId, spec.slug, { privacy: "private", publishAt: slots[i] }, job);
        } catch {
          /* hata job.failed'a yazildi; siradakine gec */
        }
      }
      await recordEvent({ projectId, step: "publish", message: `Shorts planlandı: ${pending.length - Object.keys(job.failed).length}/${pending.length}` });
    } finally {
      job.running = false;
      job.current = null;
    }
  })();
  return shortsSummary(projectId);
}

/** Takılı Shorts kilidi denetimi (29.10): hangi projede running/upload bayrağı ne zamandır açık. */
export function shortsLockStatus(now = Date.now()) {
  return [...jobs.entries()]
    .filter(([, j]) => j.running || j.upload)
    .map(([projectId, j]) => ({
      projectId,
      running: j.running,
      current: j.current,
      runningSince: j.runningSince ?? null,
      upload: j.upload ? { slug: j.upload.slug, platform: j.upload.platform ?? "youtube", sentBytes: j.upload.sentBytes, totalBytes: j.upload.totalBytes } : null,
      uploadSince: j.uploadSince ?? null,
      progressAt: j.progressAt ?? null,
      ageMinutes: Math.round((now - Math.min(j.runningSince ?? now, j.uploadSince ?? now)) / 60000),
    }));
}

/**
 * Yalnız takılı bayrağı temizler: running/upload 30 dk'dan eskiyse VE upload.sentBytes son 5 dk'da değişmediyse.
 * Gerçekten süren yükleme (ilerleme var) ya da yeni başlamış iş dokunulmaz. Zaman damgası olmayan eski bayrak "yeni" sayılır.
 */
export function resetShortsLock(projectId?: string, now = Date.now()) {
  const cleared: string[] = [];
  const kept: { projectId: string; reason: string }[] = [];
  for (const [id, j] of jobs.entries()) {
    if (projectId && id !== projectId) continue;
    if (!j.running && !j.upload) continue;
    const since = Math.min(j.runningSince ?? now, j.uploadSince ?? now);
    if (now - since < 30 * 60000) { kept.push({ projectId: id, reason: "30 dk dolmadı" }); continue; }
    if (j.upload && j.progressAt && now - j.progressAt < 5 * 60000) { kept.push({ projectId: id, reason: "yükleme sürüyor (son 5 dk'da ilerleme)" }); continue; }
    j.running = false;
    j.current = null;
    j.upload = null;
    cleared.push(id);
  }
  return { cleared, kept };
}
