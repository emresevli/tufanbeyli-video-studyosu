import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { ensureProjectDirs } from "@/server/lib/paths";
import { recordEvent } from "@/server/lib/logger";
import {
  alignToSilences,
  imageNameKey,
  isUploadAudioName,
  isUploadMediaName,
  naturalCompare,
  safeUploadName,
  speechLeadAfter,
  speechWeight,
  splitSentences,
} from "@/lib/manual-assets";
import type { SentenceTimestamp } from "@/server/services/tts";

/**
 * Kendi sesim / kendi gorsellerim.
 * Dosyalar proje klasorunde durur:
 *   longform/my-voice/   01-voice1.wav, 02-voice2.mp3 ... (bu sirayla birlesir)
 *   longform/my-images/  S01.png, S01b.png, S02.jpg ...
 */

export interface UploadedFile {
  name: string;
  buffer: Buffer;
}

export function uploadDirs(slug: string) {
  const root = ensureProjectDirs(slug);
  const longform = path.join(root, "longform");
  const dirs = {
    longform,
    voice: path.join(longform, "my-voice"),
    voiceWork: path.join(longform, "my-voice", "_wav"),
    images: path.join(longform, "my-images"),
    output: path.join(root, "output"),
  };
  fs.mkdirSync(dirs.voice, { recursive: true });
  fs.mkdirSync(dirs.images, { recursive: true });
  return dirs;
}

function listFiles(dir: string, accept: (name: string) => boolean): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => accept(name) && fs.statSync(path.join(dir, name)).isFile())
    .sort(naturalCompare);
}

export function listUploadedVoice(slug: string): string[] {
  return listFiles(uploadDirs(slug).voice, isUploadAudioName);
}

export function listUploadedImages(slug: string): string[] {
  // Gorseller ve videolar (S03-Y1.mp4 yuz videosu, ara plan videosu) ayni klasorde.
  return listFiles(uploadDirs(slug).images, isUploadMediaName);
}

export function beatLeadsPath(slug: string): string {
  return path.join(uploadDirs(slug).longform, "beat-leads.json");
}

/** Kare no → konusmanin kare icinde basladigi an (sn). Kendi sesim yoksa bos. */
export function readBeatLeads(slug: string): Record<number, number> {
  try {
    return JSON.parse(fs.readFileSync(beatLeadsPath(slug), "utf8")) as Record<number, number>;
  } catch {
    return {};
  }
}

/** Beat sahne kodu: sceneDescription "[S01] ..." veya "[S01 · 2/3] ..." */
export function beatSceneCode(sceneDescription: string | null | undefined): string | null {
  const m = /^\[(S\d{2,3})\b/.exec(sceneDescription || "");
  return m ? m[1] : null;
}

/** Sonraki montaj yeni sesle / yeni karelerle yapilsin diye eski segmentleri ve finali gecersiz kilar. */
async function invalidateRender(projectId: string, slug: string): Promise<void> {
  await prisma.clip.updateMany({ where: { projectId, languageVariant: "primary" }, data: { videoPath: null } });
  fs.rmSync(path.join(uploadDirs(slug).output, "final.mp4"), { force: true });
}

export async function saveUploadedVoice(projectId: string, files: UploadedFile[]): Promise<{ files: string[] }> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const accepted = files.filter((f) => isUploadAudioName(f.name) && f.buffer.length > 0);
  if (accepted.length === 0) throw new Error("Ses dosyasi bulunamadi (wav, mp3, m4a, flac, ogg)");
  const dirs = uploadDirs(project.slug);
  fs.rmSync(dirs.voice, { recursive: true, force: true });
  fs.mkdirSync(dirs.voice, { recursive: true });
  // Panelde secilen sira korunur: dosya adinin basina sira numarasi eklenir.
  accepted.forEach((file, i) => {
    const name = `${String(i + 1).padStart(2, "0")}-${safeUploadName(file.name)}`;
    fs.writeFileSync(path.join(dirs.voice, name), file.buffer);
  });
  fs.rmSync(path.join(dirs.longform, "voice.wav"), { force: true });
  fs.rmSync(path.join(dirs.longform, "timestamps.json"), { force: true });
  await invalidateRender(projectId, project.slug);
  await recordEvent({
    projectId,
    step: "longform",
    message: `Kendi sesin yuklendi: ${accepted.length} dosya (${accepted.map((f) => f.name).join(", ")})`,
  });
  const beats = await prisma.clip.count({ where: { projectId, languageVariant: "primary" } });
  if (beats > 0) await alignUploadedVoice(projectId);
  return { files: listUploadedVoice(project.slug) };
}

export async function clearUploadedVoice(projectId: string): Promise<void> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = uploadDirs(project.slug);
  fs.rmSync(dirs.voice, { recursive: true, force: true });
  fs.mkdirSync(dirs.voice, { recursive: true });
  fs.rmSync(path.join(dirs.longform, "voice.wav"), { force: true });
  fs.rmSync(path.join(dirs.longform, "timestamps.json"), { force: true });
  await invalidateRender(projectId, project.slug);
}

/**
 * Yuklenen ses dosyalarini tek voice.wav yapar ve her beat'in suresini sesteki
 * sessizliklere gore hesaplar: kareler tam o cumle bitince degisir.
 */
export async function alignUploadedVoice(projectId: string): Promise<{
  voicePath: string;
  durationSeconds: number;
  timestamps: SentenceTimestamp[];
}> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = uploadDirs(project.slug);
  const files = listUploadedVoice(project.slug);
  if (files.length === 0) throw new Error("Kendi ses dosyani yukle (Seslendirme > Kendi sesim)");
  const clips = await prisma.clip.findMany({
    where: { projectId, languageVariant: "primary" },
    orderBy: { index: "asc" },
  });
  if (clips.length === 0) throw new Error("Once beat listesini uretin");

  const { convertToWav, concatAudioFiles, probeDurationSeconds, detectSilences } = await import(
    "@/server/services/ffmpeg"
  );
  fs.rmSync(dirs.voiceWork, { recursive: true, force: true });
  fs.mkdirSync(dirs.voiceWork, { recursive: true });
  const parts: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const out = path.join(dirs.voiceWork, `${String(i + 1).padStart(2, "0")}.wav`);
    // Kendi sesinde kalite dusmesin: 48 kHz mono.
    await convertToWav(path.join(dirs.voice, files[i]), out, undefined, 48000);
    parts.push(out);
  }
  const voicePath = path.join(dirs.longform, "voice.wav");
  await concatAudioFiles(parts, voicePath);
  const durationSeconds = await probeDurationSeconds(voicePath);
  const silences = await detectSilences(voicePath, durationSeconds);

  const sentences: Array<{ clipIndex: number; text: string }> = [];
  clips.forEach((clip, ci) => {
    const list = splitSentences(clip.dialogue || "");
    (list.length ? list : [clip.dialogue || "."]).forEach((text) => sentences.push({ clipIndex: ci, text }));
  });
  const bounds = alignToSilences({
    weights: sentences.map((s) => speechWeight(s.text)),
    totalSeconds: durationSeconds,
    silences,
  });
  const timestamps: SentenceTimestamp[] = sentences.map((s, i) => ({
    text: s.text,
    startSeconds: Math.round(bounds[i] * 1000) / 1000,
    endSeconds: Math.round(bounds[i + 1] * 1000) / 1000,
  }));
  const clipStart = new Array<number>(clips.length).fill(Number.NaN);
  const clipEnd = new Array<number>(clips.length).fill(0);
  sentences.forEach((s, i) => {
    if (Number.isNaN(clipStart[s.clipIndex])) clipStart[s.clipIndex] = bounds[i];
    clipEnd[s.clipIndex] = bounds[i + 1];
  });
  await prisma.$transaction(
    clips.map((clip, ci) =>
      prisma.clip.update({
        where: { id: clip.id },
        data: {
          actualDurationSeconds: Math.max(0.5, Math.round((clipEnd[ci] - clipStart[ci]) * 1000) / 1000),
          videoPath: null,
        },
      })
    )
  );
  fs.writeFileSync(path.join(dirs.longform, "timestamps.json"), JSON.stringify(timestamps, null, 2), "utf8");
  // Yuz videosu karelerinde konusma, kare sinirindaki sessizligin bitiminde baslar.
  const leads: Record<number, number> = {};
  clips.forEach((clip, ci) => {
    if (!Number.isNaN(clipStart[ci])) leads[clip.index] = Math.round(speechLeadAfter(clipStart[ci], silences) * 1000) / 1000;
  });
  fs.writeFileSync(beatLeadsPath(project.slug), JSON.stringify(leads, null, 2), "utf8");
  fs.rmSync(path.join(dirs.output, "final.mp4"), { force: true });
  const usable = silences.filter((s) => s.start > 0.05 && s.end < durationSeconds - 0.05).length;
  await recordEvent({
    projectId,
    step: "longform",
    message: `Kendi sesin hizalandi: ${Math.round(durationSeconds)} sn, ${sentences.length} cumle, ${clips.length} kare (${usable} duraklama bulundu)`,
  });
  return { voicePath, durationSeconds, timestamps };
}

export async function saveUploadedImages(
  projectId: string,
  files: UploadedFile[],
  options?: { replace?: boolean }
): Promise<{ saved: string[]; skipped: string[] }> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = uploadDirs(project.slug);
  if (options?.replace) {
    fs.rmSync(dirs.images, { recursive: true, force: true });
    fs.mkdirSync(dirs.images, { recursive: true });
  }
  const saved: string[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    if (!isUploadMediaName(file.name) || file.buffer.length === 0) {
      skipped.push(file.name);
      continue;
    }
    const name = safeUploadName(file.name);
    fs.writeFileSync(path.join(dirs.images, name), file.buffer);
    saved.push(name);
  }
  await recordEvent({
    projectId,
    step: "longform",
    message: `Kendi gorsellerin yuklendi: ${saved.length} dosya${skipped.length ? `, ${skipped.length} atlandi` : ""}`,
  });
  return { saved, skipped };
}

export async function clearUploadedImages(projectId: string): Promise<void> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = uploadDirs(project.slug);
  fs.rmSync(dirs.images, { recursive: true, force: true });
  fs.mkdirSync(dirs.images, { recursive: true });
  await prisma.clip.updateMany({
    where: { projectId, languageVariant: "primary" },
    data: { sceneImagePath: null, videoPath: null },
  });
  fs.rmSync(path.join(dirs.output, "final.mp4"), { force: true });
}

export interface ImageAssignment {
  assigned: number;
  missing: Array<{ index: number; expected: string }>;
  unused: string[];
}

/**
 * Yuklenen gorselleri beat'lere dagitir.
 * Sahne isaretli senaryoda: S01.png / S01a.png → [S01] sahnesinin parcalari (harf sirasiyla).
 * Duz metinde: dosyalar dogal sirayla 1., 2., 3. kareye.
 */
export async function assignUploadedImages(projectId: string): Promise<ImageAssignment> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dirs = uploadDirs(project.slug);
  const images = listUploadedImages(project.slug);
  const clips = await prisma.clip.findMany({
    where: { projectId, languageVariant: "primary" },
    orderBy: { index: "asc" },
  });
  const sceneMode = clips.some((c) => beatSceneCode(c.sceneDescription));
  const plan = new Map<string, string | null>();
  const missing: ImageAssignment["missing"] = [];
  const used = new Set<string>();

  if (sceneMode) {
    const byScene = new Map<string, string[]>();
    for (const name of images) {
      const key = imageNameKey(name);
      if (!key.scene) continue;
      byScene.set(key.scene, [...(byScene.get(key.scene) ?? []), name]);
    }
    const partCounter = new Map<string, number>();
    for (const clip of clips) {
      const code = beatSceneCode(clip.sceneDescription);
      if (!code) {
        plan.set(clip.id, null);
        missing.push({ index: clip.index, expected: "S??.png" });
        continue;
      }
      const part = partCounter.get(code) ?? 0;
      partCounter.set(code, part + 1);
      // Beat uretilirken planlanan dosya (yuz videosu / sahne gorseli) once denenir.
      const planned = /^upload:(.+)$/.exec(clip.imagePrompt || "")?.[1];
      const list = (byScene.get(code) ?? []).filter((name) => !imageNameKey(name).face);
      const pick = planned && images.includes(planned) ? planned : list[Math.min(part, list.length - 1)];
      if (pick) {
        plan.set(clip.id, pick);
        used.add(pick);
      } else {
        plan.set(clip.id, null);
        missing.push({ index: clip.index, expected: planned || `${code}.png` });
      }
    }
  } else {
    clips.forEach((clip, i) => {
      const pick = images[i];
      plan.set(clip.id, pick ?? null);
      if (pick) used.add(pick);
      else missing.push({ index: clip.index, expected: `${String(clip.index).padStart(3, "0")}.png` });
    });
  }

  const updates = clips
    .map((clip) => {
      const name = plan.get(clip.id) ?? null;
      const next = name ? path.join(dirs.images, name) : null;
      if ((clip.sceneImagePath || null) === next) return null;
      return prisma.clip.update({ where: { id: clip.id }, data: { sceneImagePath: next, videoPath: null } });
    })
    .filter((u): u is NonNullable<typeof u> => u !== null);
  if (updates.length > 0) {
    await prisma.$transaction(updates);
    fs.rmSync(path.join(dirs.output, "final.mp4"), { force: true });
  }
  return {
    assigned: clips.length - missing.length,
    missing,
    unused: images.filter((name) => !used.has(name)),
  };
}

export function uploadSummary(slug: string) {
  const images = listUploadedImages(slug);
  return {
    voiceFiles: listUploadedVoice(slug),
    imageFiles: images,
    // VoiceStudio'nun [Y] bolumleri icin cikardigi sesler (LatentSync'e verilecek)
    faceAudio: listFiles(path.join(uploadDirs(slug).longform, "yuz-sesleri"), (n) => /\.wav$/i.test(n)),
    faceAudioDir: path.join(uploadDirs(slug).longform, "yuz-sesleri"),
  };
}
