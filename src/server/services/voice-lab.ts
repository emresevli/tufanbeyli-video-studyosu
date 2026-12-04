import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { getSettings } from "@/server/services/settings";
import { probeDurationSeconds, runFfmpeg } from "@/server/services/ffmpeg";
import { chatterboxSpeech, seedVcConvert } from "@/server/services/voicestudio";
import { findToolFolder } from "@/server/services/voice-servers";
import { parseVoiceStudioSettings, type VoiceStudioSettings } from "@/lib/longform-catalog";

/**
 * Ses Stüdyosu: referans sesler (Chatterbox'in sesler/ klasoru, Seed-VC de ayni klasoru kullanir),
 * referans temizleme ve deneme okuma. Sunucular kapaliyken de referanslar yonetilebilir.
 */
export interface ReferenceVoice {
  id: string;
  file: string;
  bytes: number;
  seconds: number | null;
  updatedAt: string;
}

const AUDIO_EXT = [".wav", ".mp3", ".flac"];
const MAX_REFERENCE_BYTES = 60 * 1024 * 1024;

export function referenceDir(): string {
  const tool = findToolFolder("chatterbox-tts-ui");
  if (!tool) throw new Error("Chatterbox kurulu degil (chatterbox-tts-ui klasoru bulunamadi). Rehber > Sifirdan kurulum.");
  const dir = [tool, "sesler"].join(path.sep);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function safeVoiceName(raw: string): string {
  const name = String(raw || "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  if (!name) throw new Error("Ad gerekli (harf, rakam, tire)");
  return name;
}

function referenceFile(id: string): string | null {
  const dir = referenceDir();
  for (const ext of AUDIO_EXT) {
    const file = [dir, `${id}${ext}`].join(path.sep);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

export async function listReferenceVoices(): Promise<ReferenceVoice[]> {
  const dir = referenceDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => AUDIO_EXT.includes(path.extname(f).toLowerCase()))
    .sort((a, b) => a.localeCompare(b));
  return Promise.all(
    files.map(async (f) => {
      const full = [dir, f].join(path.sep);
      const stat = fs.statSync(full);
      const seconds = await probeDurationSeconds(full).catch(() => null);
      return {
        id: path.basename(f, path.extname(f)),
        file: f,
        bytes: stat.size,
        seconds: seconds ? Math.round(seconds * 10) / 10 : null,
        updatedAt: stat.mtime.toISOString(),
      };
    })
  );
}

function audioExt(buffer: Buffer): string | null {
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WAVE") return ".wav";
  if (buffer.subarray(0, 3).toString("latin1") === "ID3" || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) return ".mp3";
  if (buffer.subarray(0, 4).toString("latin1") === "fLaC") return ".flac";
  return null;
}

/** Ayni adli eskisinin uzerine yazar (uzanti farkli olsa bile). */
export async function saveReferenceVoice(name: string, buffer: Buffer): Promise<ReferenceVoice[]> {
  const id = safeVoiceName(name);
  if (buffer.length < 1000 || buffer.length > MAX_REFERENCE_BYTES) throw new Error("Dosya bos ya da 60 MB'tan buyuk");
  const ext = audioExt(buffer);
  if (!ext) throw new Error("wav, mp3 ya da flac olmali");
  const dir = referenceDir();
  for (const e of AUDIO_EXT) fs.rmSync([dir, `${id}${e}`].join(path.sep), { force: true });
  fs.writeFileSync([dir, `${id}${ext}`].join(path.sep), buffer);
  return listReferenceVoices();
}

export async function deleteReferenceVoice(rawId: string): Promise<ReferenceVoice[]> {
  const id = safeVoiceName(rawId);
  const file = referenceFile(id);
  if (!file) throw new Error(`Referans yok: ${id}`);
  fs.rmSync(file, { force: true });
  return listReferenceVoices();
}

export function readReferenceVoice(rawId: string): { buffer: Buffer; contentType: string } {
  const id = safeVoiceName(rawId);
  const file = referenceFile(id);
  if (!file) throw new Error(`Referans yok: ${id}`);
  const ext = path.extname(file).toLowerCase();
  return {
    buffer: fs.readFileSync(file),
    contentType: ext === ".mp3" ? "audio/mpeg" : ext === ".flac" ? "audio/flac" : "audio/wav",
  };
}

async function ffmpegBin(): Promise<string> {
  return (await getSettings()).ffmpegPath || "ffmpeg";
}

function tempFile(ext: string): string {
  return [os.tmpdir(), `tvs-ses-${crypto.randomBytes(6).toString("hex")}${ext}`].join(path.sep);
}

/**
 * Referansi temizler ve yeni adla kaydeder: dusuk ugultu kesilir, gurultu azaltilir, bas/son sessizlik kirpilir,
 * ses seviyesi dengelenir (-18 LUFS), 24 kHz mono. Chatterbox ilk ~10 sn'yi kullandigi icin 20 sn ile sinirlanir.
 */
export async function cleanReferenceVoice(rawId: string, newName?: string): Promise<{ id: string; voices: ReferenceVoice[] }> {
  const id = safeVoiceName(rawId);
  const src = referenceFile(id);
  if (!src) throw new Error(`Referans yok: ${id}`);
  const outId = safeVoiceName(newName || `${id}-temiz`);
  if (outId === id) throw new Error("Temiz surume farkli bir ad verin (eski kayitli cumleler karismasin)");
  const out = [referenceDir(), `${outId}.wav`].join(path.sep);
  const trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.1";
  await runFfmpeg(
    [
      "-y",
      "-i",
      src,
      "-af",
      `highpass=f=80,lowpass=f=12000,afftdn=nf=-25,${trim},areverse,${trim},areverse,loudnorm=I=-18:TP=-2:LRA=11`,
      "-t",
      "20",
      "-ac",
      "1",
      "-ar",
      "24000",
      "-c:a",
      "pcm_s16le",
      out,
    ],
    120_000,
    await ffmpegBin()
  );
  return { id: outId, voices: await listReferenceVoices() };
}

/**
 * Dil basina tek ses (Emre'nin istegi: "Ingilizce icin bir ses, Turkce icin bir ses").
 * data/ses-profilleri.json: { en: { voice, settings, updatedAt }, tr: {...} }
 */
export type VoiceLanguage = "en" | "tr";

export interface LanguageVoice {
  voice: string;
  settings: Partial<VoiceStudioSettings>;
  updatedAt: string;
}

const PROFILES_FILE = path.join(process.cwd(), "data", "ses-profilleri.json");

/** Ilk acilista: Ingilizce = Midas'ta kullanilan Seed-VC ile duzeltilmis kayit (varsa). */
const INITIAL: Partial<Record<VoiceLanguage, LanguageVoice>> = {
  en: {
    voice: "emre-anlatim",
    settings: { language: "en", tempo: 0.85, cfgWeight: 0.3, exaggeration: 0.5, temperature: 0.7, seed: 12345, sentencePause: 0.5, scenePause: 1.2 },
    updatedAt: new Date(0).toISOString(),
  },
};

export function readLanguageVoices(): Partial<Record<VoiceLanguage, LanguageVoice>> {
  try {
    const raw = JSON.parse(fs.readFileSync(PROFILES_FILE, "utf8")) as Partial<Record<VoiceLanguage, LanguageVoice>>;
    return { en: raw.en, tr: raw.tr };
  } catch {
    return { ...INITIAL };
  }
}

export function saveLanguageVoice(lang: VoiceLanguage, patch: { voice?: string; settings?: Partial<VoiceStudioSettings> }) {
  const all = readLanguageVoices();
  const cur = all[lang];
  const voice = patch.voice ? safeVoiceName(patch.voice) : cur?.voice;
  if (!voice) throw new Error("Ses secilmedi");
  if (!referenceFile(voice)) throw new Error(`Referans yok: ${voice}`);
  all[lang] = {
    voice,
    settings: { ...(cur?.settings ?? {}), ...(patch.settings ?? {}), language: lang },
    updatedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(PROFILES_FILE), { recursive: true });
  fs.writeFileSync(PROFILES_FILE, JSON.stringify(all, null, 2), "utf8");
  return all;
}

/**
 * Ses duzeltme (Seed-VC): kaynak kaydin telaffuzu/aksani korunur, sesin rengi hedef referansa cevrilir.
 * Ornek: dogru Ingilizce okunmus bir kayit (ttsmp3 vb.) + Emre'nin ham kaydi → Emre'nin sesiyle aksansiz kayit.
 */
export async function convertWithSeedVc(input: {
  source: Buffer;
  target: string;
  settings: Partial<VoiceStudioSettings>;
}): Promise<{ wav: Buffer; seconds: number }> {
  const target = safeVoiceName(input.target);
  if (!referenceFile(target)) throw new Error(`Hedef ses yok: ${target}`);
  const ext = audioExt(input.source);
  if (!ext) throw new Error("Kaynak wav, mp3 ya da flac olmali");
  if (input.source.length > 30 * 1024 * 1024) throw new Error("Kaynak en fazla 30 MB");
  const bin = await ffmpegBin();
  const src = tempFile(ext);
  const wav = tempFile(".wav");
  const out = tempFile(".wav");
  try {
    fs.writeFileSync(src, input.source);
    // Seed-VC wav ister: once 22.05 kHz mono wav'a cevrilir.
    await runFfmpeg(["-y", "-i", src, "-ac", "1", "-ar", "22050", "-c:a", "pcm_s16le", wav], 120_000, bin);
    const vs = parseVoiceStudioSettings({ ...input.settings, accentFix: true });
    const converted = await seedVcConvert(vs, target, fs.readFileSync(wav), "ses duzeltme");
    fs.writeFileSync(out, converted);
    return { wav: converted, seconds: await probeDurationSeconds(out) };
  } finally {
    for (const f of [src, wav, out]) fs.rmSync(f, { force: true });
  }
}

export interface VoiceTestInput {
  text: string;
  voice: string;
  settings: Partial<VoiceStudioSettings>;
}

/** Deneme okuma: Chatterbox (+ istege bagli Seed-VC) + tempo; wav doner. Onbellege yazmaz. */
export async function synthesizeVoiceTest(input: VoiceTestInput): Promise<{ wav: Buffer; seconds: number; words: number }> {
  const text = input.text.replace(/\s+/g, " ").trim();
  if (!text) throw new Error("Deneme metni bos");
  if (text.length > 1200) throw new Error("Deneme metni en fazla 1200 karakter");
  const vs = parseVoiceStudioSettings({ ...input.settings, profileId: input.voice });
  const voice = safeVoiceName(input.voice);
  // Uzun metni cumle cumle oku (Chatterbox tek seferde kisa metinde daha temiz)
  const sentences = text.match(/[^.!?…]+[.!?…]+["')\]]*|[^.!?…]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [text];
  const parts: string[] = [];
  const bin = await ffmpegBin();
  try {
    for (const sentence of sentences) {
      const raw = vs.accentFix
        ? await seedVcConvert(vs, voice, await chatterboxSpeech(vs, "__native__", sentence), sentence)
        : await chatterboxSpeech(vs, voice, sentence);
      const file = tempFile(".wav");
      fs.writeFileSync(file, raw);
      parts.push(file);
    }
    const out = tempFile(".wav");
    const args: string[] = ["-y"];
    for (const p of parts) args.push("-i", p);
    const trim = "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.03";
    const pause = Math.max(0, Math.min(3, vs.sentencePause));
    const tempo = Math.max(0.5, Math.min(2, Number(vs.tempo) || 1));
    let graph = "";
    parts.forEach((_, i) => {
      const pad = i < parts.length - 1 ? `,apad=pad_dur=${pause}` : "";
      graph += `[${i}:a]aresample=24000,${trim},areverse,${trim},areverse${pad}[a${i}];`;
    });
    graph += `${parts.map((_, i) => `[a${i}]`).join("")}concat=n=${parts.length}:v=0:a=1${Math.abs(tempo - 1) > 0.005 ? `,atempo=${tempo.toFixed(3)}` : ""}[o]`;
    args.push("-filter_complex", graph, "-map", "[o]", "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", out);
    await runFfmpeg(args, 180_000, bin);
    parts.push(out);
    const seconds = await probeDurationSeconds(out);
    return { wav: fs.readFileSync(out), seconds, words: text.split(/\s+/).length };
  } finally {
    for (const p of parts) fs.rmSync(p, { force: true });
  }
}
