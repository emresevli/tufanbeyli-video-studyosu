import fs from "node:fs";
import { fallbackChannelName } from "@/server/services/channels";
import path from "node:path";
import { prisma } from "@/server/db";
import { recordEvent } from "@/server/lib/logger";
import { parseChapterHeading } from "@/lib/brand-overlay";
import { beatSceneCode } from "@/server/services/longform-uploads";
import { parseLongformSettings, longformSettingsSource } from "@/lib/longform-catalog";
import { buildLongformPublishPackage, chapterLabel, scriptTitle, type LongformPublishPackage, type PublishChapter } from "@/lib/longform-publish";
import { channelPublishStyle, channelTagline } from "@/lib/channel-setup";
import { buildMatchSeoPackage } from "@/lib/sports-seo";
import { buildDocumentarySeoPackage } from "@/lib/documentary-seo";
import { buildPreviewSeoPackage, previewShortsSeo } from "@/lib/preview-seo";
import { previewSchema, type MatchPreview } from "@/lib/preview-cards";
import type { SportsMatch } from "@/lib/sports-match";
import { documentaryShortsSeo, sportsShortsSeo, type ShortsSeo } from "@/lib/shorts-seo";
import { channelProfileForProject } from "@/server/services/channel-setup";
import { longformDirs } from "@/server/services/longform";
import { photoAttributionText } from "@/server/services/player-photos";
import { uploadYoutubeVideo, youtubeStatus, youtubeStatusForProject } from "@/server/services/youtube";

/**
 * Uzun form yayin paketi: otomatik taslak (senaryo + bolum kartlari + muzik) ve kullanicinin duzenledigi
 * hali output/publish/youtube.json'da. YouTube'a yukleme durumu da orada tutulur.
 */

export interface SavedPublish extends LongformPublishPackage {
  privacy: "private" | "unlisted" | "public";
  /** ISO; doluysa video ozel yuklenir ve bu saatte yayina girer */
  publishAt: string | null;
  /** Kullanici duzenledi mi (otomatik taslak uzerine yazilmasin) */
  edited: boolean;
  uploads: Array<{ target: string; videoId: string; url: string; at: string; note?: string }>;
}

export interface UploadJob {
  target: string;
  running: boolean;
  sentBytes: number;
  totalBytes: number;
  error: string | null;
  result: { videoId: string; url: string } | null;
  startedAt: string;
}

const g = globalThis as unknown as { youtubeUploadJobs?: Map<string, UploadJob> };
const jobs: Map<string, UploadJob> = g.youtubeUploadJobs ?? new Map();
if (!g.youtubeUploadJobs) g.youtubeUploadJobs = jobs;

function publishFile(slug: string): string {
  const dir = longformDirs(slug).publish;
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, "youtube.json");
}

function readSaved(slug: string): SavedPublish | null {
  try {
    return JSON.parse(fs.readFileSync(publishFile(slug), "utf8")) as SavedPublish;
  } catch {
    return null;
  }
}

function writeSaved(slug: string, data: SavedPublish): void {
  fs.writeFileSync(publishFile(slug), JSON.stringify(data, null, 2), "utf8");
}

/** Videodaki bolum zamanlari: montajdaki bolum kartlariyla ayni hesap (intro varsa kayar). */
async function chaptersOf(projectId: string, introSeconds: number, chapterWords = ""): Promise<{ chapters: PublishChapter[]; firstSceneTitle: string }> {
  const clips = await prisma.clip.findMany({ where: { projectId, languageVariant: "primary" }, orderBy: { index: "asc" } });
  const chapters: PublishChapter[] = [];
  let cursor = introSeconds;
  let lastScene = "";
  let firstSceneTitle = "";
  for (const clip of clips) {
    const code = beatSceneCode(clip.sceneDescription) ?? "";
    const title = (clip.sceneDescription || "").replace(/^\[[^\]]*\]\s*/, "");
    if (!firstSceneTitle && title) firstSceneTitle = title;
    if (code && code !== lastScene) {
      const heading = parseChapterHeading(title, chapterWords);
      if (heading) chapters.push({ seconds: cursor, label: chapterLabel(heading) });
    }
    if (code) lastScene = code;
    cursor += clip.actualDurationSeconds || clip.estimatedDurationSeconds || 0;
  }
  return { chapters, firstSceneTitle };
}

/** Montajda kullanilan muzik parcalari (atif icin). */
function musicTracksOf(musicEnabled: boolean, musicFileName: string): string[] {
  if (!musicEnabled) return [];
  const theme = /^tema:(.+)$/.exec(musicFileName || "")?.[1];
  const root = path.join(process.cwd(), "music");
  if (theme) {
    if (!/^[\p{L}\p{N} _-]{1,60}$/u.test(theme)) return [];
    const dir = path.join(root, theme);
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((n) => /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(n))
      .sort((a, b) => a.localeCompare(b, "tr"))
      .map((n) => n.replace(/\.[^.]+$/, ""));
  }
  return musicFileName ? [musicFileName.replace(/\.[^.]+$/, "")] : [];
}

export async function draftPublishPackage(projectId: string): Promise<LongformPublishPackage> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const lf = parseLongformSettings(longformSettingsSource(project as { longformSettings?: string; seriesHook?: string }));
  const story = await prisma.story.findUnique({ where: { projectId_languageVariant: { projectId, languageVariant: "primary" } } });
  const introSeconds = lf.branding.intro ? lf.branding.introSeconds : 0;
  // Dil, basliklar, kapanis cumlesi, hashtag'ler ve bolum kelimeleri kanal profilinden
  const channel = await channelProfileForProject(projectId);
  const { chapters, firstSceneTitle } = await chaptersOf(projectId, introSeconds, channel.profile.chapterWords);
  const channelName =
    channel.channelName ||
    (project as { channelName?: string }).channelName?.trim() ||
    (await fallbackChannelName());
  const style = channelPublishStyle(channel.profile);
  const base = buildLongformPublishPackage({
    script: story?.fullStory || "",
    fallbackTitle: project.title || project.name,
    chapters,
    firstSceneTitle,
    musicTracks: musicTracksOf(lf.musicEnabled, lf.musicFileName),
    photoCredits: photoAttributionText(project.slug, channelPublishStyle(channel.profile).language),
    channelName,
    channelTagline: channelTagline(channel.profile, channelName),
    style,
  });
  // Mac sonu: baslik/aciklama basi/etiketler arama odakli, mac verisinden (lib/sports-seo.ts)
  const match = readProjectMatch(project.slug);
  // Mac onu (onizleme.json): "kim kazanır / ne zaman / hangi kanalda / muhtemel 11" (lib/preview-seo.ts)
  const preview = match ? null : readPreview(project.slug);
  if (preview) {
    return buildPreviewSeoPackage(base, preview, { scriptTitle: scriptTitle(story?.fullStory || "") || base.title, channelName, baseTags: style.baseTags });
  }
  if (!match) {
    // Court Lore (tenis kartlari): belgesel SEO'su "ancient history / who was X" yaziyordu (24.10.2026) → yazarin basligi + genel taslak
    if (fs.existsSync(path.join(longformDirs(project.slug).longform, "tenis-kartlari.json"))) return base;
    // Belgesel: baslik/aciklama basi/etiketler aranan adla (lib/documentary-seo.ts)
    return style.format === "documentary" ? buildDocumentarySeoPackage(base, { script: story?.fullStory || "", channelName, style }) : base;
  }
  return buildMatchSeoPackage(base, match, { script: story?.fullStory || "", channelName, baseTags: style.baseTags });
}

/** longform/onizleme.json (mac onu videosu; sports-preview.ts yazar). */
function readPreview(slug: string): MatchPreview | null {
  try {
    const parsed = previewSchema.safeParse(JSON.parse(fs.readFileSync(path.join(longformDirs(slug).longform, "onizleme.json"), "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function readProjectMatch(slug: string): SportsMatch | null {
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(longformDirs(slug).longform, "mac.json"), "utf8")) as { match?: SportsMatch | null };
    return saved.match?.score ? saved.match : null;
  } catch {
    return null;
  }
}

/** Shorts metinleri icin SEO duzeni (lib/shorts-seo.ts): mac verisi varsa mac, belgeselde konu adi; yoksa null. */
export async function shortsSeoForProject(projectId: string): Promise<ShortsSeo | null> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const story = await prisma.story.findUnique({ where: { projectId_languageVariant: { projectId, languageVariant: "primary" } } });
  const script = story?.fullStory || "";
  const channel = await channelProfileForProject(projectId);
  const style = channelPublishStyle(channel.profile);
  const channelName = channel.channelName || (await fallbackChannelName());
  const { saved } = await getPublishState(projectId);
  const tr = style.language === "tr";
  const fullLine = tr ? `Videonun tamamı kanalda: ${saved.title} · ${channelName}` : `Full story: ${saved.title}, on ${channelName}.`;
  const original = scriptTitle(script) || project.title || project.name;
  const match = readProjectMatch(project.slug);
  if (match) return { ...sportsShortsSeo(match, script, original, style.baseTags), fullLine };
  const preview = readPreview(project.slug);
  if (preview) return { ...previewShortsSeo(preview, style.baseTags), fullLine };
  // Court Lore: belgesel Shorts SEO'su "#AncientHistory / | King X" yaziyordu → tenis tarifi oldugu gibi kalir
  if (fs.existsSync(path.join(longformDirs(project.slug).longform, "tenis-kartlari.json"))) return null;
  if (style.format === "documentary") return { ...documentaryShortsSeo(script, original, style.language, saved.tags), fullLine };
  return null;
}

export async function getPublishState(projectId: string): Promise<{
  saved: SavedPublish;
  draft: LongformPublishPackage;
  video: { path: string; sizeBytes: number; mtimeMs: number } | null;
  thumbnail: string | null;
  youtube: ReturnType<typeof youtubeStatus>;
  job: UploadJob | null;
}> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const draft = await draftPublishPackage(projectId);
  const prev = readSaved(project.slug);
  // Kullanici duzenlemediyse taslak her seferinde guncel senaryo/bolumlerden yeniden kurulur.
  const saved: SavedPublish =
    prev && prev.edited
      ? prev
      : { ...draft, privacy: prev?.privacy ?? "private", publishAt: prev?.publishAt ?? null, edited: false, uploads: prev?.uploads ?? [] };
  const dirs = longformDirs(project.slug);
  const videoPath = path.join(dirs.output, "final.mp4");
  const thumb = ["kapak.jpg", "kapak.png", "thumbnail.jpg", "thumbnail.png"].map((n) => path.join(dirs.publish, n)).find((p) => fs.existsSync(p)) ?? null;
  return {
    saved,
    draft,
    video: fs.existsSync(videoPath) ? { path: videoPath, sizeBytes: fs.statSync(videoPath).size, mtimeMs: fs.statSync(videoPath).mtimeMs } : null,
    thumbnail: thumb,
    youtube: await youtubeStatusForProject(projectId),
    job: jobs.get(`${projectId}:main`) ?? null,
  };
}

export async function savePublish(
  projectId: string,
  patch: Partial<Pick<SavedPublish, "title" | "description" | "tags" | "pinnedComment" | "privacy" | "publishAt">> & { reset?: boolean }
): Promise<SavedPublish> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const state = await getPublishState(projectId);
  if (patch.reset) {
    const fresh: SavedPublish = { ...state.draft, privacy: state.saved.privacy, publishAt: state.saved.publishAt, edited: false, uploads: state.saved.uploads };
    writeSaved(project.slug, fresh);
    return fresh;
  }
  const contentEdited = ["title", "description", "tags", "pinnedComment"].some((k) => k in patch);
  const next: SavedPublish = {
    ...state.saved,
    ...patch,
    tags: patch.tags ? patch.tags.map((t) => t.trim()).filter(Boolean) : state.saved.tags,
    edited: state.saved.edited || contentEdited,
  };
  writeSaved(project.slug, next);
  // Elle yukleme icin ayni bilgiler metin dosyasi olarak da yazilir.
  fs.writeFileSync(
    path.join(longformDirs(project.slug).publish, "youtube-yukleme.txt"),
    [`BASLIK:\n${next.title}`, `ACIKLAMA:\n${next.description}`, `ETIKETLER:\n${next.tags.join(", ")}`, `SABITLENECEK YORUM:\n${next.pinnedComment}`].join(
      "\n\n------------------------------------------------------------\n"
    ),
    "utf8"
  );
  return next;
}

/** Ana videoyu YouTube'a yukler (arka planda; ilerleme getPublishState().job). */
/** Yuklu ana videoya ilk yorumu (yayin paketindeki sabitlenecek yorum) gonderir; planli videoda yayina girince. */
export async function sendFirstComment(projectId: string) {
  const state = await getPublishState(projectId);
  const main = [...(state.saved.uploads ?? [])].reverse().find((u) => u.target === "main");
  if (!main) throw new Error("Ana video henüz yüklenmemiş");
  if (!state.youtube.accountKey) throw new Error("Bu anlatının kanalı YouTube'a bağlı değil");
  if (!state.saved.pinnedComment?.trim()) throw new Error("Yayın paketinde ilk yorum (sabitlenecek yorum) boş");
  const { queueVideoComment } = await import("@/server/services/youtube-comments");
  return queueVideoComment({ projectId, accountKey: state.youtube.accountKey, videoId: main.videoId, text: state.saved.pinnedComment, notBefore: state.saved.publishAt });
}

/** Secili kapagi (output/publish/kapak.*) yuklenmis ana videoya gonder: kapak yuklemeden sonra degisince. */
export async function pushMainThumbnail(projectId: string): Promise<{ videoId: string }> {
  const state = await getPublishState(projectId);
  const main = [...(state.saved.uploads ?? [])].reverse().find((u) => u.target === "main");
  if (!main) throw new Error("Ana video henüz yüklenmemiş");
  if (!state.youtube.accountKey) throw new Error("Bu anlatının kanalı YouTube'a bağlı değil");
  if (!state.thumbnail) throw new Error("Kapak yok");
  const { setYoutubeThumbnail } = await import("@/server/services/youtube");
  await setYoutubeThumbnail(state.youtube.accountKey, main.videoId, state.thumbnail);
  await recordEvent({ projectId, step: "publish", message: `Kapak YouTube'da güncellendi (${main.videoId})` });
  return { videoId: main.videoId };
}

export async function startMainUpload(projectId: string): Promise<UploadJob> {
  const key = `${projectId}:main`;
  const existing = jobs.get(key);
  if (existing?.running) throw new Error("Bu video zaten yukleniyor");
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const state = await getPublishState(projectId);
  if (!state.video) throw new Error("final.mp4 yok — once slayti render edin");
  if (!state.youtube.connected || !state.youtube.accountKey) {
    throw new Error("Bu anlatinin kanali YouTube'a bagli degil — Ayarlar › YouTube'da kanalin yanindaki Bagla'ya basin");
  }
  const accountKey = state.youtube.accountKey;
  const job: UploadJob = { target: "main", running: true, sentBytes: 0, totalBytes: state.video.sizeBytes, error: null, result: null, startedAt: new Date().toISOString() };
  jobs.set(key, job);
  const saved = state.saved;
  // Kategori ve video dili kanal profilinden (Sunrise Lands: 27 / en)
  const { profile } = await channelProfileForProject(projectId);
  void (async () => {
    await recordEvent({ projectId, step: "publish", message: `YouTube yuklemesi basladi: "${saved.title}" (${saved.publishAt ? `planli ${saved.publishAt}` : saved.privacy})` });
    try {
      const res = await uploadYoutubeVideo({
        accountKey,
        filePath: state.video!.path,
        title: saved.title,
        description: saved.description,
        tags: saved.tags,
        privacy: saved.privacy,
        publishAt: saved.publishAt,
        thumbnailPath: state.thumbnail,
        categoryId: profile.youtubeCategoryId,
        language: profile.language,
        onProgress: (sent, total) => {
          job.sentBytes = sent;
          job.totalBytes = total;
        },
      });
      job.result = res;
      const fresh = readSaved(project.slug) ?? saved;
      writeSaved(project.slug, { ...fresh, uploads: [...(fresh.uploads ?? []), { target: "main", ...res, at: new Date().toISOString() }] });
      await recordEvent({ projectId, step: "publish", message: `YouTube'a yuklendi: ${res.url}` });
      // Seri oynatma listesine (kanal youtube-ayarlari.json "autoPlaylists"; izleyici art arda izlesin)
      if (accountKey) {
        const { autoAddToPlaylist } = await import("@/server/services/youtube-tools");
        const kind = /^this week in tennis/i.test(saved.title || project.name) ? "weekly" : "main";
        const pl = await autoAddToPlaylist(accountKey, kind, res.videoId);
        if (pl) await recordEvent({ projectId, step: "publish", message: `Oynatma listesine eklendi: ${pl}` });
      }
      // Ilk yorum: acik videoda hemen, planlida yayina girince (youtube-comments.ts)
      if (saved.pinnedComment?.trim()) {
        try {
          const { queueVideoComment } = await import("@/server/services/youtube-comments");
          await queueVideoComment({ projectId, accountKey, videoId: res.videoId, text: saved.pinnedComment, notBefore: saved.publishAt });
        } catch (err) {
          await recordEvent({ projectId, step: "publish", message: `İlk yorum sıraya alınamadı: ${err instanceof Error ? err.message : err}`.slice(0, 300) });
        }
      }
      // 31.10: ana yüklemeden sonra otomatik Shorts planı KAPALI. Bu yol Shorts'u kapısız ve 30 fps yüklüyordu; Shorts artık kuyrukta
      // shorts-kes → eleştirmen → göz → yayın kapısı → yukle.cjs hattıyla gelir. Elle planlama (longform/shorts "schedule-all") duruyor.
      await recordEvent({ projectId, step: "publish", message: "Shorts otomatik planlanmadı: Shorts kuyruk hattında (kesim + kapı) yüklenir" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const videoId = (err as { videoId?: string }).videoId;
      if (videoId) {
        job.result = { videoId, url: `https://youtu.be/${videoId}` };
        const fresh = readSaved(project.slug) ?? saved;
        writeSaved(project.slug, { ...fresh, uploads: [...(fresh.uploads ?? []), { target: "main", videoId, url: job.result.url, at: new Date().toISOString(), note: message }] });
      }
      job.error = message;
      await recordEvent({ projectId, step: "publish", level: "error", message: `YouTube yuklemesi: ${message}`.slice(0, 300) });
    } finally {
      job.running = false;
    }
  })();
  return job;
}
