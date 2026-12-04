import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { recordEvent } from "@/server/lib/logger";
import { isUploadImageName, safeUploadName } from "@/lib/manual-assets";
import { parseFlowPromptFile, promptCodeFileName, type FlowPromptEntry } from "@/lib/flow-prompt-file";
import { readProjectFlowImageModel } from "@/server/lib/flow-image-model-store";
import { listUploadedImages, uploadDirs } from "@/server/services/longform-uploads";
import { lastFlowCredits, lastFlowSpend } from "@/server/automation/flow-new-ui";

/**
 * "Flow (kendi promptlarim)": kullanicinin prompts.md dosyasindaki her kod
 * (### S05a) Flow'da stil referansiyla uretilir ve my-images/S05a.png olarak
 * yazilir. Kareye eslesme ve montaj "kendi gorsellerim" ile aynidir.
 *
 * Klasor: longform/flow-prompts/
 *   prompts.md        istem dosyasi
 *   style-ref.<ext>   stil referans gorseli
 *   state.json        stil notu + basarisiz kodlar
 * Yeniden uretimde eski dosya my-images/_eski/ altina tasinir (silinmez).
 */

const DEFAULT_STYLE_NOTE =
  "Match the painting style, brushwork, palette and lighting of the attached reference image. Do not copy its composition, people or objects.";

interface FlowPromptsState {
  styleNote: string;
  failed: Record<string, { error: string; at: string }>;
  credits?: { value: number; at: string };
}

export interface FlowPromptsJob {
  running: boolean;
  current: string | null;
  queue: string[];
  done: string[];
  failed: string[];
  startedAt: string;
  finishedAt: string | null;
  stopRequested: boolean;
  /** Is basinda okunan Flow kredisi */
  creditsStart?: number | null;
  /** En son okunan Flow kredisi */
  creditsNow?: number | null;
  /** Gorsel basina harcanan kredi (okunabildiyse) */
  spentByCode?: Record<string, number>;
}

export interface FlowPromptItem {
  code: string;
  prompt: string;
  /** my-images'taki eslesen dosya (yoksa null) */
  file: string | null;
  filePath: string | null;
  mtimeMs: number | null;
  error: string | null;
}

export interface FlowPromptsSummary {
  hasPromptFile: boolean;
  promptText: string;
  warnings: string[];
  styleRef: { name: string; path: string; mtimeMs: number } | null;
  styleNote: string;
  items: FlowPromptItem[];
  missing: string[];
  job: FlowPromptsJob | null;
  /** Son okunan Flow kredisi (hesap menusu) */
  credits: { value: number; at: string } | null;
}

const globalForFlowPrompts = globalThis as unknown as { flowPromptJobs?: Map<string, FlowPromptsJob> };
const jobs: Map<string, FlowPromptsJob> = globalForFlowPrompts.flowPromptJobs ?? new Map();
if (!globalForFlowPrompts.flowPromptJobs) globalForFlowPrompts.flowPromptJobs = jobs;

function dirsOf(slug: string) {
  const base = uploadDirs(slug);
  const root = path.join(base.longform, "flow-prompts");
  fs.mkdirSync(root, { recursive: true });
  return { ...base, root, promptFile: path.join(root, "prompts.md"), stateFile: path.join(root, "state.json") };
}

function readState(slug: string): FlowPromptsState {
  try {
    const parsed = JSON.parse(fs.readFileSync(dirsOf(slug).stateFile, "utf8")) as Partial<FlowPromptsState>;
    return {
      styleNote: typeof parsed.styleNote === "string" ? parsed.styleNote : DEFAULT_STYLE_NOTE,
      failed: parsed.failed && typeof parsed.failed === "object" ? parsed.failed : {},
      ...(parsed.credits && typeof parsed.credits.value === "number" ? { credits: parsed.credits } : {}),
    };
  } catch {
    return { styleNote: DEFAULT_STYLE_NOTE, failed: {} };
  }
}

function writeState(slug: string, state: FlowPromptsState): void {
  fs.writeFileSync(dirsOf(slug).stateFile, JSON.stringify(state, null, 2), "utf8");
}

function styleRefPath(slug: string): string | null {
  const { root } = dirsOf(slug);
  const name = fs.readdirSync(root).find((n) => /^style-ref\./i.test(n) && isUploadImageName(n));
  return name ? path.join(root, name) : null;
}

/** 26.10.2026: flow-prompts/stil-yok.txt varsa stil referansi zorunlu degil (stil tamamen istemde yazili; cizgi anlati denemesi). */
function styleRefOptional(slug: string): boolean {
  return fs.existsSync(path.join(dirsOf(slug).root, "stil-yok.txt"));
}

/** 26.10.2026: flow-prompts/dikey.txt varsa görseller 9:16 üretilir (Shorts). */
function flowAspect(slug: string): "16:9" | "9:16" {
  return fs.existsSync(path.join(dirsOf(slug).root, "dikey.txt")) ? "9:16" : "16:9";
}

function readPrompts(slug: string): { text: string; entries: FlowPromptEntry[]; warnings: string[] } {
  const file = dirsOf(slug).promptFile;
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  return { text, ...parseFlowPromptFile(text) };
}

/** Kodun my-images'taki dosyasi: uzantidan bagimsiz, buyuk/kucuk harf duyarsiz (S05a.png, s05a.jpg). */
function existingFileFor(code: string, images: string[]): string | null {
  const want = code.toLowerCase();
  return images.find((name) => isUploadImageName(name) && name.replace(/\.[a-z0-9]+$/i, "").toLowerCase() === want) ?? null;
}

async function projectSlug(projectId: string): Promise<string> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { slug: true } });
  return project.slug;
}

export async function flowPromptsSummary(projectId: string): Promise<FlowPromptsSummary> {
  const slug = await projectSlug(projectId);
  const dirs = dirsOf(slug);
  const { text, entries, warnings } = readPrompts(slug);
  const state = readState(slug);
  const images = listUploadedImages(slug);
  const items: FlowPromptItem[] = entries.map((entry) => {
    const file = existingFileFor(entry.code, images);
    const filePath = file ? path.join(dirs.images, file) : null;
    return {
      code: entry.code,
      prompt: entry.prompt,
      file,
      filePath,
      mtimeMs: filePath ? fs.statSync(filePath).mtimeMs : null,
      error: file ? null : state.failed[entry.code]?.error ?? null,
    };
  });
  const ref = styleRefPath(slug);
  return {
    hasPromptFile: entries.length > 0,
    promptText: text,
    warnings,
    styleRef: ref ? { name: path.basename(ref), path: ref, mtimeMs: fs.statSync(ref).mtimeMs } : null,
    styleNote: state.styleNote,
    items,
    missing: items.filter((i) => !i.file).map((i) => i.code),
    job: jobs.get(projectId) ?? null,
    credits: lastFlowCredits() ?? state.credits ?? null,
  };
}

export async function saveFlowPromptFile(projectId: string, text: string): Promise<FlowPromptsSummary> {
  const slug = await projectSlug(projectId);
  const parsed = parseFlowPromptFile(text);
  if (parsed.entries.length === 0) {
    throw new Error('Istem dosyasinda kod bulunamadi. Her gorsel icin "### S05a" basligi ve altinda istem olmali.');
  }
  fs.writeFileSync(dirsOf(slug).promptFile, text, "utf8");
  await recordEvent({
    projectId,
    step: "longform",
    message: `Prompt dosyasi kaydedildi: ${parsed.entries.length} gorsel${parsed.warnings.length ? ` · ${parsed.warnings.length} uyari` : ""}`,
  });
  return flowPromptsSummary(projectId);
}

export async function saveFlowStyleReference(
  projectId: string,
  file: { name: string; buffer: Buffer }
): Promise<FlowPromptsSummary> {
  if (!isUploadImageName(file.name) || file.buffer.length === 0) throw new Error("Stil referansi png/jpg/webp olmali");
  const slug = await projectSlug(projectId);
  const { root } = dirsOf(slug);
  for (const name of fs.readdirSync(root)) {
    if (/^style-ref\./i.test(name)) fs.rmSync(path.join(root, name), { force: true });
  }
  const ext = path.extname(safeUploadName(file.name)).toLowerCase() || ".png";
  fs.writeFileSync(path.join(root, `style-ref${ext}`), file.buffer);
  return flowPromptsSummary(projectId);
}

export async function saveFlowStyleNote(projectId: string, styleNote: string): Promise<FlowPromptsSummary> {
  const slug = await projectSlug(projectId);
  const state = readState(slug);
  writeState(slug, { ...state, styleNote: styleNote.trim().slice(0, 1000) });
  return flowPromptsSummary(projectId);
}

export function stopFlowPromptsJob(projectId: string): void {
  const job = jobs.get(projectId);
  if (job?.running) job.stopRequested = true;
}

/**
 * Uretimi arka planda baslatir.
 * - codes verilmezse: dosyasi OLMAYAN tum kodlar (var olanin uzerine yazilmaz).
 * - regenerate=true + codes: yalnizca o kodlar yeniden uretilir; eski dosya _eski/ altina tasinir.
 */
export async function startFlowPromptsJob(
  projectId: string,
  options: { codes?: string[]; regenerate?: boolean } = {}
): Promise<FlowPromptsSummary> {
  const existing = jobs.get(projectId);
  if (existing?.running) throw new Error("Flow prompt uretimi zaten calisiyor");
  const { assertFlowImageIdle } = await import("@/server/services/flow-image");
  assertFlowImageIdle(projectId);

  const slug = await projectSlug(projectId);
  const { entries } = readPrompts(slug);
  if (entries.length === 0) throw new Error("Once prompt dosyasini yukle (### S05a basliklari)");
  if (!styleRefPath(slug) && !styleRefOptional(slug)) throw new Error("Once stil referans gorselini sec");
  const images = listUploadedImages(slug);

  let queue: string[];
  if (options.regenerate) {
    const wanted = new Set((options.codes || []).map((c) => c.trim()));
    queue = entries.map((e) => e.code).filter((code) => wanted.has(code));
    if (queue.length === 0) throw new Error("Yeniden uretilecek kod secilmedi");
  } else {
    const wanted = options.codes?.length ? new Set(options.codes) : null;
    queue = entries
      .map((e) => e.code)
      .filter((code) => (!wanted || wanted.has(code)) && !existingFileFor(code, images));
    if (queue.length === 0) throw new Error("Eksik gorsel yok — tum kodlarin dosyasi hazir");
  }

  const job: FlowPromptsJob = {
    running: true,
    current: null,
    queue,
    done: [],
    failed: [],
    startedAt: new Date().toISOString(),
    finishedAt: null,
    stopRequested: false,
  };
  jobs.set(projectId, job);
  void runJob(projectId, slug, job, Boolean(options.regenerate));
  return flowPromptsSummary(projectId);
}

async function runJob(projectId: string, slug: string, job: FlowPromptsJob, regenerate: boolean): Promise<void> {
  const { generateFlowImageBatch, generateFlowImageBuffer } = await import("@/server/services/flow-image");
  const dirs = dirsOf(slug);
  let added = false;
  try {
    const model = await readProjectFlowImageModel(projectId);
    await recordEvent({
      projectId,
      step: "longform",
      message: `Flow (kendi promptlarim): ${job.queue.length} gorsel uretilecek (${model})`,
    });
    /** Gorseli my-images'a yazar (eskisi _eski'ye), kredi/durum kaydini gunceller. */
    const saveImage = (code: string, buffer: Buffer) => {
      const current = existingFileFor(code, listUploadedImages(slug));
      if (current) {
        const archive = path.join(dirs.images, "_eski");
        fs.mkdirSync(archive, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        fs.renameSync(path.join(dirs.images, current), path.join(archive, `${stamp}-${current}`));
      } else {
        added = true;
      }
      fs.writeFileSync(path.join(dirs.images, promptCodeFileName(code)), buffer);
      const fresh = readState(slug);
      const seen = lastFlowCredits();
      if (seen) fresh.credits = seen;
      delete fresh.failed[code];
      writeState(slug, fresh);
      job.done.push(code);
    };
    const noteSpend = (codes: string[]) => {
      const spend = lastFlowSpend();
      if (!spend) return;
      if (job.creditsStart == null) job.creditsStart = spend.before;
      if (spend.after != null) job.creditsNow = spend.after;
      if (spend.before != null && spend.after != null && codes.length) {
        const each = (spend.before - spend.after) / codes.length;
        const next = { ...(job.spentByCode ?? {}) };
        for (const c of codes) next[c] = each;
        job.spentByCode = next;
      }
    };
    const fullPrompt = (prompt: string, styleNote: string) =>
      styleNote.trim() ? `${prompt.trim()}\n\n${styleNote.trim()}` : prompt;

    // 1) Toplu: yeni Flow arayuzunde istemler ayni anda uretilir. 24.10.2026 (Emre: "hizlandiramaz misin"): 4 → 8; her turda
    // proje/ayar/referans hazirligi ~2 dk suruyordu, tur sayisi yariya iner. Kabul edilmeyenler sonra tek tek denenir.
    // TUFANBEYLI_FLOW_BATCH ile degistirilebilir (2-12).
    const pending = job.queue.filter((code) => regenerate || !existingFileFor(code, listUploadedImages(slug)));
    for (const code of job.queue) if (!pending.includes(code)) job.done.push(code);
    const BATCH = Math.min(12, Math.max(2, Number(process.env.TUFANBEYLI_FLOW_BATCH) || 8));
    let batchSupported = true;
    for (let i = 0; i < pending.length && batchSupported && !job.stopRequested; i += BATCH) {
      const ref = styleRefPath(slug);
      const state = readState(slug);
      const entries = readPrompts(slug).entries;
      const chunk = pending
        .slice(i, i + BATCH)
        .map((code) => ({ code, entry: entries.find((e) => e.code === code) }))
        .filter((c): c is { code: string; entry: FlowPromptEntry } => Boolean(c.entry));
      if ((!ref && !styleRefOptional(slug)) || chunk.length === 0) break;
      job.current = chunk.map((c) => c.code).join(", ");
      try {
        const result = await generateFlowImageBatch({
          projectId,
          items: chunk.map((c) => ({ code: c.code, prompt: fullPrompt(c.entry.prompt, state.styleNote) })),
          aspect: flowAspect(slug),
          step: "longform",
          label: `Toplu ${chunk[0].code}-${chunk[chunk.length - 1].code}`,
          referenceImagePaths: ref ? [ref] : [],
          onImage: async (code, buffer) => saveImage(code, buffer),
        });
        if (!result) {
          batchSupported = false;
          await recordEvent({ projectId, step: "longform", level: "warning", message: "Flow yeni arayuzu algilanmadi; gorseller tek tek uretilecek" });
        } else noteSpend(result.done);
      } catch (err) {
        await recordEvent({
          projectId,
          step: "longform",
          level: "warning",
          message: `Toplu uretim hatasi, kalanlar tek tek uretilecek: ${err instanceof Error ? err.message.slice(0, 160) : err}`,
        });
        batchSupported = false;
      }
    }

    // 2) Tek tek: eski arayuz, ya da topluda eslenemeyen / hata alan gorseller.
    // Ust uste iki hizli hata (Flow oturumu yok / sayfa acilmiyor) olursa durulur: yoksa bot her gorselde
    // giris ekranina gidip kullanicinin girisini bozuyordu.
    let quickFails = 0;
    for (const code of pending) {
      if (job.stopRequested) break;
      if (job.done.includes(code)) continue;
      job.current = code;
      // Her adimda guncel dosya/istem okunur: kullanici arada dosyayi degistirmis olabilir.
      const entry = readPrompts(slug).entries.find((e) => e.code === code);
      const ref = styleRefPath(slug);
      const state = readState(slug);
      if (!entry || (!ref && !styleRefOptional(slug))) {
        job.failed.push(code);
        state.failed[code] = { error: !entry ? "Kod prompt dosyasinda yok" : "Stil referansi yok", at: new Date().toISOString() };
        writeState(slug, state);
        continue;
      }
      const startedAt = Date.now();
      try {
        const buffer = await generateFlowImageBuffer({
          projectId,
          prompt: fullPrompt(entry.prompt, state.styleNote),
          aspect: flowAspect(slug),
          step: "longform",
          label: `Gorsel ${code}`,
          referenceImagePaths: ref ? [ref] : [],
        });
        saveImage(code, buffer);
        noteSpend([code]);
        quickFails = 0;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        job.failed.push(code);
        const fresh = readState(slug);
        fresh.failed[code] = { error: message.slice(0, 400), at: new Date().toISOString() };
        writeState(slug, fresh);
        // Flow'u baska bir is aldiysa siradakiler de basarisiz olur — erken dur.
        if (/calisiyor \(ayni Flow sekmesi/.test(message)) break;
        quickFails = Date.now() - startedAt < 20_000 ? quickFails + 1 : 0;
        if (quickFails >= 2) {
          await recordEvent({
            projectId,
            step: "longform",
            level: "error",
            message:
              "Flow ust uste hemen hata verdi; Flow girisi gerekli olabilir. Botun Chrome penceresinde Google hesabiyla giris yapin, 'Yeni proje' gorununce yeniden baslatin.",
          });
          break;
        }
      }
    }
  } finally {
    job.running = false;
    job.current = null;
    job.finishedAt = new Date().toISOString();
    await recordEvent({
      projectId,
      step: "longform",
      level: job.failed.length ? "warning" : "info",
      message: `Flow (kendi promptlarim) bitti: ${job.done.length} hazir${job.failed.length ? `, ${job.failed.length} basarisiz (${job.failed.slice(0, 8).join(", ")})` : ""}${job.stopRequested ? " · durduruldu" : ""}`,
    }).catch(() => {});
    if (added) {
      // Yeni sahne parcalari (S05b) kare planini degistirir — "kendi gorsellerim" yuklemesiyle ayni yenileme.
      const { refreshAfterImageUpload } = await import("@/server/services/longform");
      await refreshAfterImageUpload(projectId).catch(async (err) => {
        await recordEvent({
          projectId,
          step: "longform",
          level: "warning",
          message: `Gorseller karelere dagitilamadi: ${err instanceof Error ? err.message : String(err)}`.slice(0, 280),
        }).catch(() => {});
      });
    }
  }
}
