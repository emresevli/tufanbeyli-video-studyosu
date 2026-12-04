import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { prisma } from "@/server/db";
import { APP_ROOT, slugify } from "@/server/lib/paths";
import { HttpError } from "@/server/lib/api";
import { logger } from "@/server/lib/logger";
import { engineStatus } from "@/server/automation/engine";
import { getLongformJob } from "@/server/services/longform-jobs";
import { uploadDirs } from "@/server/services/longform-uploads";
import { persistProjectFlowImageModel, readProjectFlowImageModel } from "@/server/lib/flow-image-model-store";
import { channelProjectIds, type ChannelStore } from "@/lib/channels";
import {
  CHANNEL_ASSET_FILE,
  CHANNEL_ASSET_KINDS,
  CHANNEL_ASSET_LABEL,
  CHANNEL_ASSET_SIZE,
  CHANNEL_CANDIDATE_COUNT,
  mergeChannelProfile,
  parseChannelProfile,
  type ChannelAssetKind,
  type ChannelProfile,
  type ChannelVoiceDefaults,
} from "@/lib/channel-setup";

/**
 * Kanal kurulumu: profil, stil referansi / logo / banner adaylari (Flow), secim ve
 * yeni anlatilara kanal varsayilanlari. Dosyalar: data/kanallar/<kanalId>/
 *   profil.json · style-ref.png · logo.png · banner.png · adaylar/<tur>-<n>.png
 */

export const CHANNEL_SETUP_TEMPLATE = "channel_setup";
const IMAGE_RE = /\.(png|jpe?g|webp)$/i;

export function channelDir(channelId: string): string {
  if (!/^[a-z0-9-]+$/i.test(channelId)) throw new HttpError(400, "Gecersiz kanal");
  const dir = path.join(APP_ROOT, "data", "kanallar", channelId);
  fs.mkdirSync(path.join(dir, "adaylar"), { recursive: true });
  return dir;
}

export function readChannelProfile(channelId: string): ChannelProfile {
  try {
    return parseChannelProfile(JSON.parse(fs.readFileSync(path.join(channelDir(channelId), "profil.json"), "utf8")));
  } catch {
    return parseChannelProfile(null);
  }
}

function writeChannelProfile(channelId: string, profile: ChannelProfile): ChannelProfile {
  fs.writeFileSync(path.join(channelDir(channelId), "profil.json"), `${JSON.stringify(profile, null, 2)}\n`, "utf8");
  return profile;
}

export function saveChannelProfile(channelId: string, patch: Partial<ChannelProfile>): ChannelProfile {
  return writeChannelProfile(channelId, mergeChannelProfile(readChannelProfile(channelId), patch));
}

/** Secili gorselin yolu (yoksa null). */
export function channelAssetPath(channelId: string, kind: ChannelAssetKind): string | null {
  const file = path.join(channelDir(channelId), CHANNEL_ASSET_FILE[kind]);
  return fs.existsSync(file) ? file : null;
}

export function listCandidates(channelId: string, kind: ChannelAssetKind): string[] {
  const dir = path.join(channelDir(channelId), "adaylar");
  return fs
    .readdirSync(dir)
    .filter((n) => n.startsWith(`${kind}-`) && IMAGE_RE.test(n))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** Panelde gosterilecek dosya: secili gorsel (style-ref.png …) ya da aday (adaylar/logo-2.png). */
export function resolveChannelFile(channelId: string, name: string): string | null {
  const dir = channelDir(channelId);
  // filigran.png: video filigrani (kanal kimligi betigi yazar; YouTube'a gonderilir)
  const isSelected = (Object.values(CHANNEL_ASSET_FILE) as string[]).includes(name) || name === "filigran.png";
  const isCandidate = /^adaylar\/(style|logo|banner)-\d+\.png$/.test(name);
  if (!isSelected && !isCandidate) return null;
  const file = path.join(dir, ...name.split("/"));
  return fs.existsSync(file) ? file : null;
}

// --- Flow uretimi ---

export interface ChannelSetupJob {
  channelId: string;
  kind: ChannelAssetKind;
  total: number;
  done: number;
  current: string | null;
  errors: string[];
  running: boolean;
  stopRequested: boolean;
  startedAt: string;
  finishedAt: string | null;
}

const globalForSetup = globalThis as unknown as { channelSetupJobs?: Map<string, ChannelSetupJob> };
const jobs: Map<string, ChannelSetupJob> = globalForSetup.channelSetupJobs ?? new Map();
if (!globalForSetup.channelSetupJobs) globalForSetup.channelSetupJobs = jobs;

export function channelSetupJob(channelId: string): ChannelSetupJob | null {
  return jobs.get(channelId) ?? null;
}

export function stopChannelSetupJob(channelId: string): void {
  const job = jobs.get(channelId);
  if (job?.running) job.stopRequested = true;
}

/**
 * Flow tek Chrome sekmesini paylasir: baska bir Flow isi (otomasyon, gorsel slayt,
 * "kendi promptlarim" uretimi, baska kanal kurulumu) calisirken kurulum baslamaz.
 */
export async function assertFlowFree(): Promise<void> {
  if (engineStatus().runningProjectIds.length > 0) throw new HttpError(409, "Flow otomasyonu calisiyor; bitince tekrar deneyin");
  const promptJobs = (globalThis as unknown as { flowPromptJobs?: Map<string, { running?: boolean }> }).flowPromptJobs;
  if (promptJobs && [...promptJobs.values()].some((j) => j.running)) {
    throw new HttpError(409, "Flow (kendi promptlarim) uretimi calisiyor; bitince tekrar deneyin");
  }
  if ([...jobs.values()].some((j) => j.running)) throw new HttpError(409, "Baska bir kanal kurulumu Flow'da calisiyor");
  const projects = await prisma.project.findMany({ select: { id: true } });
  for (const { id } of projects) {
    const job = getLongformJob(id);
    if (job && !job.finishedAt && !["failed", "cancelled", "done"].includes(job.phase)) {
      throw new HttpError(409, "Bir anlatinin gorsel slayt uretimi calisiyor; bitince tekrar deneyin");
    }
  }
}

async function uniqueSlug(base: string): Promise<string> {
  const root = slugify(base);
  let slug = root;
  for (let i = 2; await prisma.project.findUnique({ where: { slug }, select: { id: true } }); i += 1) slug = `${root}-${i}`;
  return slug;
}

/** generateFlowImageBuffer proje ister: kanal icin listelerde gorunmeyen bir kurulum projesi tutulur. */
async function ensureSetupProject(channelId: string, channelName: string, store: ChannelStore): Promise<string> {
  const profile = readChannelProfile(channelId);
  if (profile.setupProjectId) {
    const exists = await prisma.project.findUnique({ where: { id: profile.setupProjectId }, select: { id: true } });
    if (exists) return exists.id;
  }
  // Gorsel modeli kanalin son anlatisindan (yoksa Nano Banana Pro)
  const last = channelProjectIds(store, channelId).at(-1);
  const model = last ? await readProjectFlowImageModel(last.projectId).catch(() => "") : "";
  const project = await prisma.project.create({
    data: {
      name: `Kanal kurulumu · ${channelName}`.slice(0, 120),
      slug: await uniqueSlug(`kanal-kurulumu-${channelName}`),
      templateType: CHANNEL_SETUP_TEMPLATE,
      aspectRatio: "16:9",
      genre: "kanal",
    },
  });
  await persistProjectFlowImageModel(project.id, model || "Nano Banana Pro");
  writeChannelProfile(channelId, { ...profile, setupProjectId: project.id });
  return project.id;
}

/** Ham Flow karesini ture gore hazirlar: logo kare kirpilir, banner 2560x1440 olur. */
export async function finishChannelImage(kind: ChannelAssetKind, buffer: Buffer): Promise<Buffer> {
  const size = CHANNEL_ASSET_SIZE[kind];
  const image = sharp(buffer);
  return size ? image.resize(size.width, size.height, { fit: "cover", position: "centre" }).png().toBuffer() : image.png().toBuffer();
}

export async function startChannelSetupJob(
  channelId: string,
  channelName: string,
  store: ChannelStore,
  kind: ChannelAssetKind
): Promise<ChannelSetupJob> {
  const profile = readChannelProfile(channelId);
  const prompts =
    kind === "style"
      ? profile.prompts.style.map((p) => p.trim()).filter(Boolean)
      : Array.from({ length: CHANNEL_CANDIDATE_COUNT[kind] }, () => profile.prompts[kind].trim()).filter(Boolean);
  if (prompts.length === 0) throw new HttpError(400, `${CHANNEL_ASSET_LABEL[kind]} promptu bos — once promptu yazin veya Bot onersin'e basin`);
  if (kind !== "style" && !channelAssetPath(channelId, "style")) {
    throw new HttpError(400, "Once kanal stilini secin: logo ve banner stil referansiyla uretilir");
  }
  await assertFlowFree();
  const projectId = await ensureSetupProject(channelId, channelName, store);

  // Yeni tur eski adaylarin yerine gecer (secilen gorsel ayri dosyada, korunur)
  const dir = channelDir(channelId);
  for (const name of listCandidates(channelId, kind)) fs.rmSync(path.join(dir, "adaylar", name), { force: true });

  const job: ChannelSetupJob = {
    channelId,
    kind,
    total: prompts.length,
    done: 0,
    current: null,
    errors: [],
    running: true,
    stopRequested: false,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
  jobs.set(channelId, job);
  void runJob(job, projectId, prompts);
  return job;
}

async function runJob(job: ChannelSetupJob, projectId: string, prompts: string[]): Promise<void> {
  const { generateFlowImageBuffer } = await import("@/server/services/flow-image");
  const dir = channelDir(job.channelId);
  const styleRef = channelAssetPath(job.channelId, "style");
  try {
    for (let i = 0; i < prompts.length; i += 1) {
      if (job.stopRequested) break;
      const label = `${CHANNEL_ASSET_LABEL[job.kind]} ${i + 1}/${prompts.length}`;
      job.current = label;
      try {
        const raw = await generateFlowImageBuffer({
          projectId,
          prompt: prompts[i],
          aspect: "16:9",
          step: "publish",
          label: `Kanal ${label}`,
          referenceImagePaths: job.kind !== "style" && styleRef ? [styleRef] : [],
        });
        fs.writeFileSync(path.join(dir, "adaylar", `${job.kind}-${i + 1}.png`), await finishChannelImage(job.kind, raw));
      } catch (err) {
        job.errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300));
      }
      job.done += 1;
    }
  } catch (err) {
    job.errors.push(err instanceof Error ? err.message : String(err));
    logger.error({ err, channelId: job.channelId }, "Kanal kurulumu uretimi durdu");
  } finally {
    job.running = false;
    job.current = null;
    job.finishedAt = new Date().toISOString();
  }
}

/** Adayi kanalin secili gorseli yapar. */
export function selectCandidate(channelId: string, kind: ChannelAssetKind, candidate: string): void {
  if (!listCandidates(channelId, kind).includes(candidate)) throw new HttpError(404, "Aday bulunamadi");
  const dir = channelDir(channelId);
  fs.copyFileSync(path.join(dir, "adaylar", candidate), path.join(dir, CHANNEL_ASSET_FILE[kind]));
}

/** Kendi gorselini yukler (stil referansi, logo veya banner). */
export async function uploadChannelAsset(channelId: string, kind: ChannelAssetKind, buffer: Buffer): Promise<void> {
  if (buffer.length === 0) throw new HttpError(400, "Dosya bos");
  let png: Buffer;
  try {
    png = await finishChannelImage(kind, buffer);
  } catch {
    throw new HttpError(400, "Gorsel okunamadi (png / jpg / webp olmali)");
  }
  fs.writeFileSync(path.join(channelDir(channelId), CHANNEL_ASSET_FILE[kind]), png);
}

// --- Projeden stil alma ve yeni anlatiya varsayilanlar ---

function projectFlowPromptsDir(slug: string): string {
  return path.join(uploadDirs(slug).longform, "flow-prompts");
}

function projectStyleRef(slug: string): string | null {
  const root = projectFlowPromptsDir(slug);
  if (!fs.existsSync(root)) return null;
  const name = fs.readdirSync(root).find((n) => /^style-ref\./i.test(n) && IMAGE_RE.test(n));
  return name ? path.join(root, name) : null;
}

/** Bir anlatinin "Flow (kendi promptlarim)" stil referansini ve stil notunu kanala alir. */
export async function adoptProjectStyle(channelId: string, projectId: string): Promise<boolean> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { slug: true } });
  if (!project) throw new HttpError(404, "Anlati bulunamadi");
  const ref = projectStyleRef(project.slug);
  if (!ref) return false;
  await uploadChannelAsset(channelId, "style", fs.readFileSync(ref));
  try {
    const state = JSON.parse(fs.readFileSync(path.join(projectFlowPromptsDir(project.slug), "state.json"), "utf8")) as {
      styleNote?: unknown;
    };
    if (typeof state.styleNote === "string" && state.styleNote.trim() && !readChannelProfile(channelId).styleNote.trim()) {
      saveChannelProfile(channelId, { styleNote: state.styleNote });
    }
  } catch {
    // stil notu yoksa yalnizca gorsel alinir
  }
  return true;
}

/** Ilk kurulum: kanalin en yeni stil referansli anlatisinin stili kanal stili olur (Midas → The Sunrise Lands). */
export async function adoptNewestProjectStyle(channelId: string, store: ChannelStore): Promise<void> {
  if (channelAssetPath(channelId, "style")) return;
  for (const { projectId } of [...channelProjectIds(store, channelId)].reverse()) {
    if (await adoptProjectStyle(channelId, projectId).catch(() => false)) return;
  }
}

/**
 * Kanala yeni baglanan anlatiya kanal stilini koyar: stil referansi ve stil notu
 * "Flow (kendi promptlarim)" klasorune yazilir. Anlatida zaten varsa dokunulmaz.
 */
export async function applyChannelDefaults(channelId: string, projectId: string): Promise<void> {
  const profile = readChannelProfile(channelId);
  const style = channelAssetPath(channelId, "style");
  if (!profile.defaults.applyStyleRef || !style) return;
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { slug: true } });
  if (!project || projectStyleRef(project.slug)) return;
  const root = projectFlowPromptsDir(project.slug);
  fs.mkdirSync(root, { recursive: true });
  fs.copyFileSync(style, path.join(root, "style-ref.png"));
  const stateFile = path.join(root, "state.json");
  if (profile.styleNote.trim() && !fs.existsSync(stateFile)) {
    fs.writeFileSync(stateFile, JSON.stringify({ styleNote: profile.styleNote.trim(), failed: {} }, null, 2), "utf8");
  }
}

// --- Bot onerisi (OpenAI) ---

const suggestionSchema = z.object({
  styleNote: z.string(),
  stylePrompts: z.array(z.string()).min(1),
  logoPrompt: z.string(),
  bannerPrompt: z.string(),
});

const SUGGESTION_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    styleNote: {
      type: "string",
      description: "One short English style note (1-2 sentences) appended to every image prompt of the channel's videos.",
    },
    stylePrompts: {
      type: "array",
      items: { type: "string" },
      description: `Exactly ${CHANNEL_CANDIDATE_COUNT.style} English image prompts. Each shows a different typical scene of the channel in the SAME visual style.`,
    },
    logoPrompt: { type: "string", description: "English prompt for a simple emblem logo with the channel name." },
    bannerPrompt: { type: "string", description: "English prompt for a wide YouTube banner with the channel name centered." },
  },
  required: ["styleNote", "stylePrompts", "logoPrompt", "bannerPrompt"],
};

export async function suggestChannelPrompts(channelName: string, profile: ChannelProfile): Promise<ChannelProfile> {
  const { structuredCall } = await import("@/server/services/openai");
  const result = await structuredCall({
    system: [
      "You are an art director setting up the visual identity of a YouTube channel.",
      "Write prompts for Google Flow (Nano Banana image model). English only, concrete and visual, each under 90 words.",
      "Never name real living people or brands. No watermarks.",
      `Style prompts: ${CHANNEL_CANDIDATE_COUNT.style} different scenes typical for the channel, all in one consistent visual style (medium, palette, light, texture). No text in these images.`,
      "Logo: one bold iconic symbol plus the channel name in clean legible lettering, centered on a plain background, wide empty margins left and right (it will be cropped to a square).",
      "Banner: panoramic 16:9 scene, channel name large in the exact center, important content only in the central area.",
    ].join("\n"),
    user: [
      `Channel name: ${channelName}`,
      `Topic / niche: ${profile.topic || "(not given)"}`,
      `Video language: ${profile.language === "tr" ? "Turkish" : "English"}`,
      `Narration tone: ${profile.tone || "(not given)"}`,
      `Wanted visual theme (may be Turkish): ${profile.styleTheme || "(not given — propose one that fits the topic)"}`,
    ].join("\n"),
    schemaName: "channel_setup_prompts",
    jsonSchema: SUGGESTION_JSON_SCHEMA,
    zodSchema: suggestionSchema,
    reasoningEffort: "low",
    maxOutputTokens: 3_000,
    timeoutMs: 90_000,
  });
  return {
    ...profile,
    styleNote: result.styleNote.trim(),
    prompts: {
      style: result.stylePrompts.map((p) => p.trim()).filter(Boolean).slice(0, CHANNEL_CANDIDATE_COUNT.style),
      logo: result.logoPrompt.trim(),
      banner: result.bannerPrompt.trim(),
    },
  };
}

/** Kurulum ekraninin tum durumu. */
export function channelSetupSummary(channelId: string) {
  const assets = Object.fromEntries(
    CHANNEL_ASSET_KINDS.map((kind) => {
      const file = channelAssetPath(channelId, kind);
      return [kind, file ? { name: CHANNEL_ASSET_FILE[kind], mtimeMs: fs.statSync(file).mtimeMs } : null];
    })
  ) as Record<ChannelAssetKind, { name: string; mtimeMs: number } | null>;
  const candidates = Object.fromEntries(
    CHANNEL_ASSET_KINDS.map((kind) => [
      kind,
      listCandidates(channelId, kind).map((name) => ({
        name,
        mtimeMs: fs.statSync(path.join(channelDir(channelId), "adaylar", name)).mtimeMs,
      })),
    ])
  ) as Record<ChannelAssetKind, Array<{ name: string; mtimeMs: number }>>;
  const { setupProjectId: _hidden, ...profile } = readChannelProfile(channelId);
  return { profile, assets, candidates, job: channelSetupJob(channelId) };
}

/**
 * Anlatinin kanal stili (kapak gibi tek kareler icin): kanalin stil referansi ve stil notu.
 * Anlati bir kanala bagli degilse ya da kanalin stili yoksa null.
 */
export async function channelStyleForProject(projectId: string): Promise<{ ref: string; note: string } | null> {
  const { loadChannelStore } = await import("@/server/services/channels");
  const assignment = (await loadChannelStore()).assignments[projectId];
  if (!assignment) return null;
  const ref = channelAssetPath(assignment.channelId, "style");
  return ref ? { ref, note: readChannelProfile(assignment.channelId).styleNote.trim() } : null;
}

/** Kapak istemine kanal stilini ekler; referans gorsel listesinin sonuna stil referansi girer. */
export function withChannelStyle(
  prompt: string,
  refs: string[],
  style: { ref: string; note: string } | null
): { prompt: string; refs: string[] } {
  if (!style) return { prompt, refs };
  const note = style.note ? ` ${style.note}` : "";
  return {
    prompt: `${prompt}\nVisual style: match the channel style reference image (medium, palette, light, texture).${note}`,
    refs: [...refs, style.ref],
  };
}

/**
 * Anlatinin kanali ve kanal profili. Kanala bagli olmayan anlati The Sunrise Lands varsayilanlarini
 * (Ingilizce, kategori 27, bugunku aciklama kalibi) kullanir.
 */
export async function channelProfileForProject(
  projectId: string
): Promise<{ channelId: string | null; channelName: string | null; profile: ChannelProfile }> {
  const { loadChannelStore } = await import("@/server/services/channels");
  const store = await loadChannelStore();
  const channelId = store.assignments[projectId]?.channelId ?? null;
  const channel = channelId ? store.channels.find((c) => c.id === channelId) ?? null : null;
  return {
    channelId: channel?.id ?? null,
    channelName: channel?.name ?? null,
    profile: channel ? readChannelProfile(channel.id) : parseChannelProfile(null),
  };
}

/** Kanalin ilk anlatisi icin ses varsayilanlari: profil + dilin referans sesi (data/ses-profilleri.json). */
export async function channelVoiceDefaults(channelId: string): Promise<ChannelVoiceDefaults> {
  const profile = readChannelProfile(channelId);
  const { readLanguageVoices } = await import("@/server/services/voice-lab");
  const lang = readLanguageVoices()[profile.voiceLanguage];
  return {
    language: profile.voiceLanguage,
    tempo: profile.voiceTempo,
    settings: profile.voiceSettings,
    voice: lang?.voice ?? "",
    languageSettings: lang?.settings ?? {},
  };
}
