import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { prisma } from "@/server/db";
import { recordEvent } from "@/server/lib/logger";
import { getSettings } from "@/server/services/settings";
import { runFfmpeg, probeDurationSeconds } from "@/server/services/ffmpeg";
import {
  assertLongformContinuing,
  longformAbortSignal,
  updateLongformJob,
} from "@/server/services/longform-jobs";
import { beatLeadsPath, beatSceneCode, uploadDirs } from "@/server/services/longform-uploads";
import { appendLanguageLexicon, readLanguageLexicon } from "@/server/services/pronunciation-lexicon";
import { autoLexiconEntries, looksForeign } from "@/lib/pronunciation-lexicon";
import { compareHeard, foldTr, needsRetake, normalizeForCompare, stretchedWords } from "@/lib/pronunciation-check";
import { transcribeFiles, whisperTool } from "@/server/services/pronunciation-check";
import {
  applyPronunciations,
  layoutSentenceAudio,
  parsePronunciations,
  normalizeSentenceKey,
  scriptSentences,
  splitSentences,
  ttsSpokenText,
  sentenceTempoFactor,
  type ScriptSentence,
} from "@/lib/manual-assets";
import {
  accentFixKey,
  chatterboxSamplingKey,
  longformSettingsSource,
  parseLongformSettings,
  type VoiceStudioSettings,
} from "@/lib/longform-catalog";

/** Chatterbox'in yerlesik (anadili Ingilizce) sesi: aksan duzeltmede once bununla okunur. */
const NATIVE_VOICE = "__native__";
import type { SentenceTimestamp } from "@/server/services/tts";

/**
 * VoiceStudio (yerel masaustu uygulamasi) ile seslendirme.
 * VoiceStudio kendi bilgisayarinda 127.0.0.1:3900'de OpenAI uyumlu bir API acar;
 * yerelden gelen istek sifre istemez. Senaryo cumle cumle okutulur:
 *  - [H] satirlari huzun profiliyle,
 *  - her cumle onbellege yazilir (metin + profil + hiz): bir cumleyi duzeltip
 *    yeniden uretince yalnizca degisen cumle VoiceStudio'ya gider,
 *  - her [Y] bolumunun sesi ayrica yuz-sesleri/S01-Y1.wav olarak cikar (LatentSync icin).
 */

export interface VoiceStudioProfile {
  id: string;
  name: string;
  language: string;
}

function voiceStudioError(url: string, err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err);
  if (/ECONNREFUSED|fetch failed|ENOTFOUND|connect/i.test(msg)) {
    return new Error(
      `Yerel ses sunucusu (Chatterbox, ${url}) çalışmıyor. Masaüstü uygulamasında Sistem sayfasından bileşenlerin (Python + ses sunucuları) ve ses modellerinin indiğini kontrol edip sunucuyu başlatın; kaynaktan çalıştırıyorsanız KUR.cmd ile ses araçlarını kurun. Yerel ses istemiyorsanız Ayarlar'dan ElevenLabs ya da OpenAI seçin.`
    );
  }
  return new Error(`Chatterbox hatasi: ${msg}`);
}

async function vsFetch(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? 10_000);
  const outer = init?.signal;
  const onAbort = () => controller.abort();
  outer?.addEventListener("abort", onAbort);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener("abort", onAbort);
  }
}

export async function listVoiceStudio(url: string): Promise<{ profiles: VoiceStudioProfile[]; engines: string[]; activeEngine: string }> {
  const base = url.replace(/\/+$/, "");
  try {
    const [profilesRes, enginesRes] = await Promise.all([vsFetch(`${base}/profiles`), vsFetch(`${base}/engines/tts`)]);
    if (!profilesRes.ok) throw new Error(`/profiles HTTP ${profilesRes.status}`);
    const raw = (await profilesRes.json()) as Array<{ id: string; name: string; language?: string; is_demo?: number }>;
    let engines: string[] = [];
    let activeEngine = "";
    if (enginesRes.ok) {
      const e = (await enginesRes.json()) as {
        active?: string;
        backends?: Array<{ id: string; available?: boolean }>;
        tts?: { active?: string; backends?: Array<{ id: string; available?: boolean }> };
      };
      const block = e.tts ?? e;
      activeEngine = block.active || "";
      engines = (block.backends || []).filter((b) => b.available !== false).map((b) => b.id);
    }
    return {
      profiles: raw.filter((p) => !p.is_demo).map((p) => ({ id: p.id, name: p.name, language: p.language || "" })),
      engines,
      activeEngine,
    };
  } catch (err) {
    throw voiceStudioError(base, err);
  }
}

async function ffmpegBin(): Promise<string> {
  const settings = await getSettings();
  return settings.ffmpegPath || "ffmpeg";
}

function cacheKey(vs: VoiceStudioSettings, profileId: string, text: string): string {
  return crypto
    .createHash("sha1")
    .update(
      [
        vs.engine,
        profileId,
        vs.speed,
        vs.numStep,
        vs.language,
        text.trim(),
        // Chatterbox ayarlari degisince cumle yeniden okunur; CosyVoice anahtarlari eskisi gibi kalir.
        ...(vs.engine === "chatterbox" ? [`cb${vs.exaggeration}/${vs.cfgWeight}/${vs.temperature}/${vs.seed}`] : []),
        // Aksan duzeltme acikken anahtar ayrisir (kapaliyken eski anahtarlar aynen kalir).
        ...(vs.accentFix ? [accentFixKey(vs)] : []),
        // Gelismis ornekleme yalniz varsayilandan farkliysa (eski anahtarlar korunur).
        ...(chatterboxSamplingKey(vs) ? [chatterboxSamplingKey(vs)] : []),
      ].join("\u0001")
    )
    .digest("hex")
    .slice(0, 20);
}

/** "azure:tr-TR-AhmetNeural" → "tr-TR-AhmetNeural"; Azure kaynagi degilse null. */
export function azureSourceVoice(sourceVoice: string): string | null {
  const m = /^azure:([a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+Neural)$/.exec(sourceVoice.trim());
  return m ? m[1] : null;
}

/**
 * Cumle tipine gore Azure perdesi (yariton): unlem coskulu (+2; kisa unlem +3), soru hafif yukselen (+1), "…" alcak/dusunceli (-1),
 * duz cumle 0. Hiz farki ayrica `tempoVariation` (atempo) ile verilir; ikisi ust uste binmesin diye burada yalniz perde.
 */
export function azurePitchFor(text: string): number {
  const t = text.trim();
  if (/(\.\.\.|…)$/.test(t)) return -1;
  if (/!$/.test(t)) return t.split(/\s+/).length <= 6 ? 3 : 2;
  if (/\?$/.test(t)) return 1;
  return 0;
}

/** Aksan duzeltmenin kaynagi Azure ise cumleyi Azure okur (Ayarlar › TTS'teki anahtar + bolge). Doner: 24 kHz mono wav. */
async function azureSourceSpeech(voiceName: string, text: string, workDir: string): Promise<Buffer> {
  const { synthesizeChunkWithProvider } = await import("@/server/services/tts-providers");
  const languageCode = voiceName.split("-").slice(0, 2).join("-");
  const result = await synthesizeChunkWithProvider({
    voice: {
      id: `azure:${voiceName}`,
      provider: "azure",
      name: voiceName,
      label: voiceName,
      languageCode,
      languageTag: languageCode.slice(0, 2),
      gender: "male",
      tier: "premium",
      supportsRate: true,
      supportsPitch: true,
    },
    text,
    speed: 1,
    pitchSemitones: azurePitchFor(text),
    settings: await getSettings(),
    workDir,
    fileStem: `azure-${crypto.randomBytes(5).toString("hex")}`,
  });
  try {
    return fs.readFileSync(result.wavPath);
  } finally {
    fs.rmSync(result.wavPath, { force: true });
  }
}

/** Bir cumleyi VoiceStudio'ya okutur; onbellekte varsa dokunmaz. Doner: temiz (bas/son sessizligi kirpilmis) wav. */
async function synthesizeSentence(input: {
  vs: VoiceStudioSettings;
  profileId: string;
  text: string;
  cacheDir: string;
  signal?: AbortSignal;
}): Promise<{ path: string; cached: boolean }> {
  const key = cacheKey(input.vs, input.profileId, input.text);
  const clean = path.join(input.cacheDir, `${key}.wav`);
  if (fs.existsSync(clean) && fs.statSync(clean).size > 1000) return { path: clean, cached: true };
  const raw = path.join(input.cacheDir, `${key}.raw.wav`);
  if (input.vs.accentFix) {
    // Yerlesik sesle okunan ham cumle ayrica saklanir: Seed-VC ayari degisince Chatterbox yeniden okumaz.
    // Telaffuz sesi: secildiyse o referans (ör. Turkcede "ahmet-a"), yoksa Chatterbox'in yerlesik sesi
    // "azure:tr-TR-AhmetNeural": telaffuzu ana dili Turkce Azure sesi okur (Chatterbox Turkcede Ingiliz aksani yapiyor, 23.10.2026)
    const sourceVoice = input.vs.sourceVoice || NATIVE_VOICE;
    const nativeVs = { ...input.vs, accentFix: false };
    const native = path.join(input.cacheDir, `${cacheKey(nativeVs, sourceVoice, input.text)}.native.wav`);
    if (!(fs.existsSync(native) && fs.statSync(native).size > 1000)) {
      const azureVoice = azureSourceVoice(sourceVoice);
      fs.writeFileSync(
        native,
        azureVoice
          ? await azureSourceSpeech(azureVoice, input.text, input.cacheDir)
          : await chatterboxSpeech(nativeVs, sourceVoice, input.text, input.signal)
      );
    }
    fs.writeFileSync(raw, await seedVcConvert(input.vs, input.profileId, fs.readFileSync(native), input.text, input.signal));
  } else {
    fs.writeFileSync(raw, await chatterboxSpeech(input.vs, input.profileId, input.text, input.signal));
  }
  // Bas/son sessizligi kirp: cumle arasi esleri bot kendisi koyar, tempo esit olur.
  const trim = "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.03";
  await runFfmpeg(
    ["-y", "-i", raw, "-af", `${trim},areverse,${trim},areverse`, "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", clean],
    120_000,
    await ffmpegBin(),
    { signal: input.signal }
  );
  fs.rmSync(raw, { force: true });
  return { path: clean, cached: false };
}

// ---------------------------------------------------------------------------
// Turkce telaffuz denetimi (Emre, 23.10.2026): Whisper duyulani senaryoyla karsilastirir; bozuk cumle 2 tur baska tohumla okunur.
// Kayit longform/telaffuz-denetimi.json (cumle anahtari → secilen tohum + sonuc): sonraki uretimde ayni cumle yeniden denetlenmez.
// Rapor longform/telaffuz-raporu.md (duzelmeyenler; Emre sozluge/yazima bakar).

interface TakeMemo {
  [key: string]: { seed: number; wer: number; heard: string; issues: string[]; bad?: boolean; rounds?: number; checkedAt: string };
}
interface TakeState {
  memo: TakeMemo;
  sentences: Array<{ spoken: string; profileId: string; tempo: number }>;
}

function readTakeMemo(longformDir: string): TakeMemo {
  try {
    return JSON.parse(fs.readFileSync(path.join(longformDir, "telaffuz-denetimi.json"), "utf8")) as TakeMemo;
  } catch {
    return {};
  }
}

async function pronunciationPass(input: {
  projectId: string;
  vs: VoiceStudioSettings;
  cacheDir: string;
  longformDir: string;
  flat: string[];
  takes: TakeState;
  files: string[];
  durations: number[];
  pronunciations: Array<{ word: string; say: string }>;
  signal?: AbortSignal;
}): Promise<void> {
  const { projectId, vs, cacheDir, flat, takes, files, durations, signal } = input;
  // Sozlukten gelen okunuslar ve yabanci isimler yeniden okutma sebebi sayilmaz (Whisper isim yazimi guvenilmez)
  const lenient = new Set<string>();
  for (const p of input.pronunciations) for (const w of normalizeForCompare(p.say)) lenient.add(foldTr(w));
  const judge = (i: number, heard: string) => {
    const c = compareHeard(takes.sentences[i].spoken, heard);
    const own = new Set(normalizeForCompare(flat[i]).filter((w) => looksForeign(w)).map(foldTr));
    const real = c.mismatches.filter((m) => !(m.expected && (lenient.has(m.expected) || own.has(m.expected))));
    // Uzayan ünlü ("Dağvinson") isimde de sorun: hoşgörüye takılmaz, tek başına yeniden okutma sebebi ve hata sayısına girer
    const stretched = stretchedWords(takes.sentences[i].spoken, heard);
    const words = Math.max(1, normalizeForCompare(takes.sentences[i].spoken).length);
    const filtered = { wer: (real.filter((m) => m.expected).length + stretched.length) / words, mismatches: real };
    return {
      ...filtered,
      bad: needsRetake(filtered) || stretched.length > 0,
      issues: [...real.map((m) => `${m.expected || "∅"}→${m.heard || "∅"}`), ...stretched.map((w) => `${w} uzuyor`)],
    };
  };
  const keyOf = (i: number) => cacheKey(vs, takes.sentences[i].profileId, takes.sentences[i].spoken);
  // Emre: "katı olsun, uzun sürsün sorun yok": sorunlu cumle en cok TAKE_ROUNDS kez baska tohumla okunur; kayitta kalan tur sayisi tutulur,
  // sonraki uretim kaldigi turdan devam eder (yeni cumleler bastan dinlenir).
  const TAKE_ROUNDS = 5;
  const best = new Map<number, { seed: number; wer: number; heard: string; issues: string[]; bad: boolean; rounds: number }>();
  const fresh: number[] = [];
  for (let i = 0; i < flat.length; i++) {
    const m = takes.memo[keyOf(i)];
    if (!m) fresh.push(i);
    else if (m.bad !== false && m.issues.length && (m.rounds ?? 2) < TAKE_ROUNDS) best.set(i, { ...m, bad: true, rounds: m.rounds ?? 2 });
  }
  if (!fresh.length && !best.size) return;
  const work = path.join(cacheDir, "denetim");
  if (fresh.length) {
    updateLongformJob(projectId, { phase: "tts", message: `Telaffuz denetimi: ${fresh.length} cumle dinleniyor (Whisper)` });
    const heard = await transcribeFiles(fresh.map((i) => ({ id: String(i), wav: files[i] })), work, signal);
    for (const i of fresh) {
      const h = heard.get(String(i));
      if (h === undefined) continue;
      const r = judge(i, h);
      best.set(i, { seed: vs.seed, wer: r.wer, heard: h, issues: r.issues, bad: r.bad, rounds: 0 });
    }
  }
  let retaken = 0;
  for (;;) {
    assertLongformContinuing(projectId);
    const bad = [...best.entries()].filter(([, v]) => v.bad && v.rounds < TAKE_ROUNDS).map(([i]) => i);
    if (!bad.length) break;
    const round = Math.min(...bad.map((i) => best.get(i)!.rounds)) + 1;
    updateLongformJob(projectId, { phase: "tts", message: `Telaffuz denetimi: ${bad.length} cumle yeniden okunuyor (tur ${round}/${TAKE_ROUNDS})` });
    const trial = new Map<number, { wav: string; seed: number }>();
    for (const [n, i] of bad.entries()) {
      // Panel donmus gibi gorunmesin: tur icinde cumle cumle ilerleme
      updateLongformJob(projectId, { phase: "tts", message: `Telaffuz denetimi (tur ${round}/${TAKE_ROUNDS}): cumle ${n + 1}/${bad.length} yeniden okunuyor` });
      const s = takes.sentences[i];
      const entry = best.get(i)!;
      entry.rounds += 1;
      const seed = vs.seed + entry.rounds;
      const out = await synthesizeSentence({ vs: { ...vs, seed }, profileId: s.profileId, text: s.spoken, cacheDir, signal });
      trial.set(i, { wav: await applyTempo(out.path, s.tempo, signal, vs.language.toLowerCase().startsWith("tr")), seed });
      retaken++;
    }
    updateLongformJob(projectId, { phase: "tts", message: `Telaffuz denetimi (tur ${round}/${TAKE_ROUNDS}): ${trial.size} cumle dinleniyor (Whisper)` });
    const heard2 = await transcribeFiles([...trial.entries()].map(([i, t]) => ({ id: String(i), wav: t.wav })), work, signal);
    for (const [i, t] of trial) {
      const h = heard2.get(String(i));
      if (h === undefined) continue;
      const r = judge(i, h);
      const prev = best.get(i)!;
      if (r.wer < prev.wer) {
        best.set(i, { seed: t.seed, wer: r.wer, heard: h, issues: r.issues, bad: r.bad, rounds: prev.rounds });
        files[i] = t.wav;
        durations[i] = await probeDurationSeconds(t.wav);
      }
    }
  }
  const now = new Date().toISOString();
  for (const [i, v] of best)
    takes.memo[keyOf(i)] = { seed: v.seed, wer: Math.round(v.wer * 1000) / 1000, heard: v.heard, issues: v.issues, bad: v.bad, rounds: v.rounds, checkedAt: now };
  fs.writeFileSync(path.join(input.longformDir, "telaffuz-denetimi.json"), JSON.stringify(takes.memo, null, 1), "utf8");
  const fixedCount = [...best.values()].filter((v) => v.seed !== vs.seed).length;
  const remaining = [...best.entries()].filter(([, v]) => v.bad);
  const report = [
    `# Telaffuz raporu (${now.slice(0, 16).replace("T", " ")})`,
    "",
    `Dinlenen: ${best.size} cümle · yeniden okunan: ${retaken} · başka tohumla düzelen: ${fixedCount} · hâlâ sorunlu: ${remaining.length}`,
    "",
    ...remaining.map(([i, v]) => `- [${i + 1}] ${flat[i]}\n  duyulan: ${v.heard}\n  sorun: ${v.issues.join(", ")}`),
  ].join("\n");
  fs.writeFileSync(path.join(input.longformDir, "telaffuz-raporu.md"), report, "utf8");
  await recordEvent({
    projectId,
    step: "voice",
    message: `Telaffuz denetimi: ${best.size} cümle dinlendi, ${fixedCount} cümle yeniden okunarak düzeldi, ${remaining.length} cümlede sorun kaldı (longform/telaffuz-raporu.md)`,
  });
}

/** Chatterbox'a tek cumle okutur; ham wav doner. */
function mergePronunciations(own: Array<{ word: string; say: string }>, common: Array<{ word: string; say: string }>) {
  const mine = new Set(own.map((p) => p.word.toLocaleLowerCase("tr-TR")));
  return [...own, ...common.filter((p) => !mine.has(p.word.toLocaleLowerCase("tr-TR")))].sort((a, b) => b.word.length - a.word.length);
}

export async function chatterboxSpeech(vs: VoiceStudioSettings, voice: string, text: string, signal?: AbortSignal): Promise<Buffer> {
  let res: Response;
  try {
    res = await vsFetch(`${vs.url}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: vs.engine,
        input: text,
        voice,
        speed: vs.speed,
        num_step: vs.numStep,
        response_format: "wav",
        language: vs.language,
        ...(vs.engine === "chatterbox"
          ? {
              exaggeration: vs.exaggeration,
              cfg_weight: vs.cfgWeight,
              temperature: vs.temperature,
              seed: vs.seed,
              repetition_penalty: vs.cbRepetitionPenalty,
              min_p: vs.cbMinP,
              top_p: vs.cbTopP,
            }
          : {}),
      }),
      timeoutMs: 15 * 60_000,
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw voiceStudioError(vs.url, err);
  }
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`Chatterbox ${res.status}: ${body || res.statusText} — cumle: "${text.slice(0, 80)}"`);
  }
  return Buffer.from(await res.arrayBuffer());
}

/** Seed-VC v2 (3902): sesin rengini referansa cevirir; ham wav doner. */
export async function seedVcConvert(vs: VoiceStudioSettings, target: string, source: Buffer, text: string, signal?: AbortSignal): Promise<Buffer> {
  const q = new URLSearchParams({
    target,
    diffusion_steps: String(vs.vcSteps),
    length_adjust: String(vs.vcLengthAdjust),
    intelligibility_cfg: String(vs.vcIntelligibilityCfg),
    similarity_cfg: String(vs.vcSimilarityCfg),
    top_p: String(vs.vcTopP),
    temperature: String(vs.vcTemperature),
    repetition_penalty: String(vs.vcRepetitionPenalty),
    convert_style: vs.vcConvertStyle ? "1" : "0",
    anonymization_only: vs.vcAnonymize ? "1" : "0",
  });
  let res: { status: number; body: Buffer } | undefined;
  // Sunucunun bekcisi takilan donusumde sunucuyu kapatir, bat dosyasi ~30 sn'de yeniden acar:
  // baglanti koparsa sunucu geri gelene kadar bekleyip bir kez daha denenir.
  for (let attempt = 0; !res; attempt++) {
    try {
      res = await postLong(`${vs.seedVcUrl}/v1/convert?${q}`, source, "audio/wav", 15 * 60_000, signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      const code = (err as NodeJS.ErrnoException)?.code ?? "";
      const msg = err instanceof Error ? err.message : String(err);
      const dropped = code === "ECONNRESET" || code === "ECONNREFUSED" || code === "EPIPE";
      if (dropped && attempt === 0 && (await waitSeedVcHealthy(vs.seedVcUrl, 120_000, signal))) continue;
      if (code === "ECONNREFUSED") {
        throw new Error(`Seed-VC aksan duzeltme sunucusuna ulasilamadi (${vs.seedVcUrl}). Seslendirme bolumunden sunucuyu baslatin.`);
      }
      throw new Error(`Seed-VC hatasi (${code || "baglanti"}): ${msg}`);
    }
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Seed-VC ${res.status}: ${res.body.toString("utf8").slice(0, 300)} — cumle: "${text.slice(0, 80)}"`);
  }
  return res.body;
}

/** Seed-VC /health yanit verene kadar bekler; sure dolarsa false. */
async function waitSeedVcHealthy(url: string, maxMs: number, signal?: AbortSignal): Promise<boolean> {
  const until = Date.now() + maxMs;
  while (Date.now() < until && !signal?.aborted) {
    try {
      const r = await vsFetch(`${url}/health`, { timeoutMs: 3000, signal });
      if (r.ok) return true;
    } catch {
      // sunucu henuz acilmadi
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  return false;
}

/**
 * Uzun suren POST (Seed-VC). fetch (undici) 5 dk icinde yanit basligi gelmezse baglantiyi keser;
 * sunucu tek kilitle sirayla calistigi icin bu sure kolayca asilir. node:http'de bu sinir yok.
 */
function postLong(
  url: string,
  body: Buffer,
  contentType: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      url,
      { method: "POST", headers: { "Content-Type": contentType, "Content-Length": body.length }, signal },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
        res.on("error", reject);
      }
    );
    req.setTimeout(timeoutMs, () => req.destroy(Object.assign(new Error(`${Math.round(timeoutMs / 60_000)} dk icinde yanit gelmedi`), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.end(body);
  });
}

/**
 * Cumleyi perdesi degismeden hizlandirir (atempo); sonuc onbellege "<anahtar>.t1.15.wav" olarak yazilir.
 * Tempo 1 ise dosya oldugu gibi doner.
 */
/**
 * Cumle ici uzun bosluklari kisaltir (Emre, 23.10.2026: "takim ismi soylerken es veriyor duruyor"): Chatterbox ozel isimlerin
 * onunde/arkasinda 0,2-0,35 sn duraksama birakiyor (Besiktas sesinde ~40-90 adet, -36 dB'de olculdu). 0,18 sn'den uzun cumle ici
 * duraksama 0,1 sn'ye iner; patlamali sessiz harflerin kapanmasi (< 0,1 sn) etkilenmez. Cumleler arasi esler
 * (sentencePause/scenePause) ayrica eklendigi icin degismez.
 */
export const TIGHT_PAUSES_FILTER = "silenceremove=stop_periods=-1:stop_duration=0.18:stop_threshold=-36dB:stop_silence=0.1";

async function applyTempo(file: string, tempo: number | undefined, signal?: AbortSignal, tightPauses = false): Promise<string> {
  const t = Number(tempo) || 1;
  if (Math.abs(t - 1) < 0.005 && !tightPauses) return file;
  const out = file.replace(/.wav$/i, `${tightPauses ? ".sk" : ""}.t${t.toFixed(2)}.wav`);
  if (fs.existsSync(out) && fs.statSync(out).size > 1000) return out;
  const chain = [...(tightPauses ? [TIGHT_PAUSES_FILTER] : []), ...(Math.abs(t - 1) >= 0.005 ? [`atempo=${t.toFixed(3)}`] : [])].join(",");
  await runFfmpeg(
    ["-y", "-i", file, "-af", chain, "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", out],
    120_000,
    await ffmpegBin(),
    { signal }
  );
  return out;
}

async function silenceFile(dir: string, seconds: number): Promise<string> {
  const ms = Math.round(seconds * 1000);
  const file = path.join(dir, `sil-${ms}.wav`);
  if (!fs.existsSync(file)) {
    await runFfmpeg(
      ["-y", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", (ms / 1000).toFixed(3), "-c:a", "pcm_s16le", file],
      60_000,
      await ffmpegBin()
    );
  }
  return file;
}

async function concatWavs(parts: string[], output: string, workDir: string): Promise<void> {
  const list = path.join(workDir, `${path.basename(output)}.list.txt`);
  fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"), "utf8");
  await runFfmpeg(
    ["-y", "-f", "concat", "-safe", "0", "-i", list, "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", output],
    600_000,
    await ffmpegBin()
  );
  fs.rmSync(list, { force: true });
}

/** Kare cumlelerini senaryodaki cumlelerle sirayla eslestirir ([H] / [Y] bilgisi icin). */
function matchSentences(beatSentences: string[], script: ScriptSentence[]): Array<ScriptSentence | null> {
  let j = 0;
  return beatSentences.map((text) => {
    const key = normalizeSentenceKey(text);
    for (let k = j; k < Math.min(script.length, j + 8); k++) {
      if (normalizeSentenceKey(script[k].text) === key) {
        j = k + 1;
        return script[k];
      }
    }
    return null;
  });
}

export async function synthesizeLongformWithVoiceStudio(projectId: string): Promise<{
  voicePath: string;
  durationSeconds: number;
  timestamps: SentenceTimestamp[];
}> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const lf = parseLongformSettings(longformSettingsSource(project));
  const vs = lf.voiceStudio;
  if (!vs.profileId) throw new Error("Chatterbox referans sesi secilmedi (Stüdyo > Seslendirme > Ana ses)");
  const clips = await prisma.clip.findMany({
    where: { projectId, languageVariant: "primary" },
    orderBy: { index: "asc" },
  });
  if (clips.length === 0) throw new Error("Once beat listesini uretin");
  const story = await prisma.story.findUnique({
    where: { projectId_languageVariant: { projectId, languageVariant: "primary" } },
  });
  const script = scriptSentences(story?.fullStory || "");
  const dirs = uploadDirs(project.slug);
  const cacheDir = path.join(dirs.longform, "voicestudio-cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const signal = longformAbortSignal(projectId);

  const plan = clips.map((clip) => {
    const sentences = splitSentences(clip.dialogue || "");
    return { clip, sentences: sentences.length ? sentences : [clip.dialogue || "."] };
  });
  const flat = plan.flatMap((p) => p.sentences);
  const moods = matchSentences(flat, script);
  const total = flat.length;
  let done = 0;
  let generated = 0;
  const files: string[] = [];
  const durations: number[] = [];
  const started = Date.now();
  // Ortak dil sozlugu (data/telaffuz/<dil>.txt, ör. "Lille = Lil") + projenin listesi; ayni kelimede proje kazanir.
  // Projede elle girilen okunuslar sozluge de eklenir: sonraki anlatilarda kendiliginden gecerli (Emre: "sürekli ekle").
  appendLanguageLexicon(vs.language, parsePronunciations(vs.pronunciations), `proje ${projectId}`);
  // Turkcede sozlukte olmayan yabanci isimler: kural tabanli okunus uretilir ve "kontrol et" notuyla sozluge yazilir
  if (vs.language.toLowerCase().startsWith("tr")) {
    const auto = autoLexiconEntries(flat, `${readLanguageLexicon(vs.language)}\n${vs.pronunciations}`);
    const added = appendLanguageLexicon(vs.language, auto, `otomatik, kontrol et (proje ${projectId})`);
    if (added.length) {
      await recordEvent({ projectId, step: "voice", message: `Telaffuz sözlüğüne otomatik ${added.length} isim: ${added.map((e) => `${e.word}→${e.say}`).join(", ")}`.slice(0, 300) });
    }
  }
  const pronunciations = mergePronunciations(parsePronunciations(vs.pronunciations), parsePronunciations(readLanguageLexicon(vs.language)));
  const takes: TakeState = { memo: readTakeMemo(dirs.longform), sentences: [] };
  for (let i = 0; i < flat.length; i++) {
    assertLongformContinuing(projectId);
    const sad = moods[i]?.sad === true;
    const profileId = sad && vs.sadProfileId ? vs.sadProfileId : vs.profileId;
    const eta =
      generated > 0 ? ` · kalan ~${Math.ceil((((Date.now() - started) / generated) * (total - done)) / 60_000)} dk` : "";
    updateLongformJob(projectId, {
      phase: "tts",
      message: `${vs.accentFix ? "Chatterbox + Seed-VC" : "Chatterbox"}: cumle ${i + 1}/${total}${sad ? " (huzun)" : ""}${eta}`,
    });
    // Telaffuz listesi yalnizca VoiceStudio'ya giden metni degistirir; altyazi senaryodaki yazimi kullanir.
    const spoken = ttsSpokenText(applyPronunciations(flat[i], pronunciations), vs.language);
    // Telaffuz denetiminin daha once sectigi tohum (bozuk okunan cumle baska tohumla duzelmisse)
    const memoSeed = takes.memo[cacheKey(vs, profileId, spoken)]?.seed;
    const useVs = memoSeed !== undefined && memoSeed !== vs.seed ? { ...vs, seed: memoSeed } : vs;
    const out = await synthesizeSentence({ vs: useVs, profileId, text: spoken, cacheDir, signal });
    if (!out.cached) generated += 1;
    done += 1;
    // Cumleye gore tempo (futbol): temel tempo × cumle turu carpani
    const tempo = vs.tempoVariation ? Math.round(vs.tempo * sentenceTempoFactor(flat[i]) * 100) / 100 : vs.tempo;
    // Turkcede cumle ici uzun bosluklar kisalir (isimlerdeki duraksama)
    const finalPath = await applyTempo(out.path, tempo, signal, vs.language.toLowerCase().startsWith("tr"));
    files.push(finalPath);
    durations.push(await probeDurationSeconds(finalPath));
    takes.sentences.push({ spoken, profileId, tempo });
  }

  // Turkce telaffuz denetimi (Whisper): bozuk okunan cumle baska tohumla yeniden okunur, en iyisi secilir
  if (vs.pronunciationCheck && vs.language.toLowerCase().startsWith("tr") && whisperTool()) {
    await pronunciationPass({ projectId, vs, cacheDir, longformDir: dirs.longform, flat, takes, files, durations, pronunciations, signal });
  }

  // Yerlesim: cumle arasi kisa es, sahne sonunda uzun es.
  let cursor = 0;
  const beats = plan.map((p, bi) => {
    const own = durations.slice(cursor, cursor + p.sentences.length);
    cursor += p.sentences.length;
    const scene = beatSceneCode(p.clip.sceneDescription);
    const nextScene = bi + 1 < plan.length ? beatSceneCode(plan[bi + 1].clip.sceneDescription) : null;
    return { durations: own, sceneEnd: Boolean(scene && nextScene && scene !== nextScene), texts: p.sentences };
  });
  const layout = layoutSentenceAudio({ beats, sentencePause: vs.sentencePause, scenePause: vs.scenePause });

  updateLongformJob(projectId, { phase: "tts", message: "Chatterbox: ses birlestiriliyor" });
  const parts: string[] = [];
  for (let i = 0; i < files.length; i++) {
    parts.push(files[i]);
    const pause = layout.sentences[i].pauseAfter;
    if (pause > 0.005) parts.push(await silenceFile(cacheDir, pause));
  }
  const voicePath = path.join(dirs.longform, "voice.wav");
  await concatWavs(parts, voicePath, cacheDir);
  const durationSeconds = await probeDurationSeconds(voicePath);

  const timestamps: SentenceTimestamp[] = flat.map((text, i) => ({
    text,
    startSeconds: Math.round(layout.sentences[i].start * 1000) / 1000,
    endSeconds: Math.round(layout.sentences[i].end * 1000) / 1000,
  }));
  await prisma.$transaction(
    plan.map((p, bi) =>
      prisma.clip.update({
        where: { id: p.clip.id },
        data: { actualDurationSeconds: Math.max(0.5, layout.beatDurations[bi]), videoPath: null },
      })
    )
  );
  fs.writeFileSync(path.join(dirs.longform, "timestamps.json"), JSON.stringify(timestamps, null, 2), "utf8");
  // Her kare konusmayla baslar: yuz videosu icin bekleme yok.
  fs.rmSync(beatLeadsPath(project.slug), { force: true });
  fs.rmSync(path.join(dirs.output, "final.mp4"), { force: true });

  // [Y] bolumlerinin sesleri: LatentSync'e verilecek dosyalar.
  const faceDir = path.join(dirs.longform, "yuz-sesleri");
  fs.rmSync(faceDir, { recursive: true, force: true });
  const runs = new Map<string, number[]>();
  moods.forEach((m, i) => {
    if (!m?.face || !m.scene) return;
    const name = `${m.scene}-Y${m.faceRun}`;
    runs.set(name, [...(runs.get(name) ?? []), i]);
  });
  if (runs.size > 0) {
    fs.mkdirSync(faceDir, { recursive: true });
    for (const [name, idx] of runs) {
      const runParts: string[] = [];
      for (let k = 0; k < idx.length; k++) {
        runParts.push(files[idx[k]]);
        if (k < idx.length - 1) runParts.push(await silenceFile(cacheDir, vs.sentencePause));
      }
      await concatWavs(runParts, path.join(faceDir, `${name}.wav`), cacheDir);
    }
  }

  await recordEvent({
    projectId,
    step: "longform",
    message: `Chatterbox seslendirme hazir: ${Math.round(durationSeconds)} sn, ${total} cumle (${generated} yeni, ${total - generated} onbellekten)${
      runs.size ? `, ${runs.size} yuz sesi longform/yuz-sesleri klasorunde` : ""
    }`,
  });
  return { voicePath, durationSeconds, timestamps };
}
