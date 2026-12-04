/**
 * Kendi senaryo / kendi ses / kendi gorsel modu — saf yardimcilar (sunucu ve test ortak).
 *
 * Senaryo bicimi (The Sunrise Lands script.md):
 *   ## [S01] Opening: the golden river
 *   Cumle. Cumle.
 *   [Y] Kameraya okunan cumle.
 *   Kaynak: Herodotus 5.101
 * Ilk sahne isaretinden onceki her sey (baslik, aciklama) okunmaz; "Kaynak:" satirlari
 * ve [Y] / [H] gibi kisa etiketler seslendirmeye girmez.
 */

export interface ScriptLine {
  text: string;
  /** [Y] ile isaretli: kameraya anlatim (yuz videosu varsa ayri kare olur). */
  face: boolean;
}

export interface ScriptScene {
  /** Normalize sahne kodu: "S01", "S12" */
  code: string;
  title: string;
  narration: string;
  lines: ScriptLine[];
}

const SCENE_MARKER = /^\s*(?:#{1,6}\s*)?\[\s*S\s*0*(\d{1,3})\s*\]\s*[:.\-–—]?\s*(.*)$/i;
const SOURCE_LINE = /^\s*(?:kaynak(?:lar)?|source(?:s)?|not|note)\s*:/i;
/** [Y], [H], [Y/H] gibi satir ici etiketler; sahne isaretleri (S01) burada yakalanmaz. */
const INLINE_TAG = /\[\s*[A-Z](?:\s*[/,]\s*[A-Z])*\s*\]/g;
/** [Y], [Y/H], [H/Y]: satir kameraya okunur. */
const FACE_TAG = /\[\s*(?:[A-Z]\s*[/,]\s*)*Y(?:\s*[/,]\s*[A-Z])*\s*\]/;

export function sceneCode(num: number): string {
  return `S${String(num).padStart(2, "0")}`;
}

export function hasSceneMarkers(text: string): boolean {
  return text.split(/\r?\n/).some((line) => SCENE_MARKER.test(line));
}

function cleanNarrationLine(line: string): string {
  return line
    .replace(INLINE_TAG, " ")
    .replace(/^\s*[-*>]\s+/, "")
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Sahne isaretli senaryoyu sahnelere ayirir; isaret yoksa null. */
export function parseSceneScript(text: string): ScriptScene[] | null {
  if (!hasSceneMarkers(text)) return null;
  const scenes: ScriptScene[] = [];
  let current: { code: string; title: string; lines: ScriptLine[] } | null = null;
  const flush = () => {
    if (!current) return;
    const narration = current.lines
      .map((l) => l.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (narration) scenes.push({ code: current.code, title: current.title, narration, lines: current.lines });
    current = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const marker = SCENE_MARKER.exec(raw);
    if (marker) {
      flush();
      current = { code: sceneCode(Number(marker[1])), title: marker[2].replace(/#+$/, "").trim(), lines: [] };
      continue;
    }
    // Isaretsiz baslik ("## Kaynaklar") sahneyi kapatir: altindaki liste okunmaz.
    if (/^\s*#{1,6}\s/.test(raw)) {
      flush();
      continue;
    }
    if (!current) continue;
    if (SOURCE_LINE.test(raw)) continue;
    const line = cleanNarrationLine(raw);
    if (line) current.lines.push({ text: line, face: FACE_TAG.test(raw) });
  }
  flush();
  return scenes;
}

/** Seslendirilecek duz metin: isaretli senaryoda sahneler birlesir; duz metin aynen kalir. */
export function spokenTextFromScript(text: string): string {
  const scenes = parseSceneScript(text);
  if (!scenes) return text;
  return scenes.map((s) => s.narration).join("\n\n");
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Bir sahneyi n parcaya (gorsel sayisi) cumle sinirinda, kelime sayisi dengeli boler. */
export function splitIntoParts(narration: string, parts: number): string[] {
  const sentences = splitSentences(narration);
  const n = Math.max(1, Math.min(parts, sentences.length));
  if (n === 1) return [sentences.join(" ")];
  const total = sentences.reduce((sum, s) => sum + wordCount(s), 0);
  const out: string[][] = [];
  let bucket: string[] = [];
  let acc = 0;
  for (let i = 0; i < sentences.length; i++) {
    bucket.push(sentences[i]);
    acc += wordCount(sentences[i]);
    const bucketsAfter = n - out.length - 1;
    const sentencesAfter = sentences.length - i - 1;
    const target = (total * (out.length + 1)) / n;
    // Kalan her parcaya en az bir cumle kalsin.
    if (bucketsAfter > 0 && (acc >= target || sentencesAfter === bucketsAfter)) {
      out.push(bucket);
      bucket = [];
    }
  }
  if (bucket.length) out.push(bucket);
  return out.map((b) => b.join(" "));
}

export interface ImageNameKey {
  /** "S01" — dosya adinda sahne kodu yoksa null */
  scene: string | null;
  /** Ayni sahnede sira: "a", "b", "2" ... yuz videosunda "y1", "y2" */
  sub: string;
  /** S01-Y.mp4 / S01-Y2.mp4: sahnedeki 1. / 2. [Y] bolumunun yuz videosu (LatentSync) */
  face?: number;
}

/**
 * "S01a.png", "s1-b.jpg", "S01_2.webp" → { scene: "S01", sub: "a" | "b" | "2" }
 * "S03-Y.mp4" / "S03-Y2.mp4" → sahnenin 1. / 2. [Y] bolumunun yuz videosu.
 */
export function imageNameKey(fileName: string): ImageNameKey {
  const base = fileName.replace(/\.[a-z0-9]+$/i, "");
  const face = /^\s*s\s*0*(\d{1,3})\s*[-_ .]\s*y(\d{0,2})\s*$/i.exec(base);
  if (face && isUploadVideoName(fileName)) {
    const n = Math.max(1, Number(face[2] || 1));
    return { scene: sceneCode(Number(face[1])), sub: `y${n}`, face: n };
  }
  const m = /^\s*s\s*0*(\d{1,3})\s*[-_ .]?\s*([a-z]|\d{1,2})?\b/i.exec(base);
  if (!m) return { scene: null, sub: "" };
  return { scene: sceneCode(Number(m[1])), sub: (m[2] || "").toLowerCase() };
}

/** Dogal siralama: S2 < S10, S01a < S01b */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

export function isUploadImageName(name: string): boolean {
  return /\.(png|jpe?g|webp)$/i.test(name);
}

export function isUploadVideoName(name: string): boolean {
  return /\.(mp4|mov|webm|mkv|m4v)$/i.test(name);
}

/** Kendi gorsellerim klasorune girebilen dosyalar: gorsel + video (yuz videosu, ara plan). */
export function isUploadMediaName(name: string): boolean {
  return isUploadImageName(name) || isUploadVideoName(name);
}

export function isUploadAudioName(name: string): boolean {
  return /\.(wav|mp3|m4a|aac|flac|ogg)$/i.test(name);
}

/** Yuklenen dosya adini diske yazilabilir hale getirir (yol karakteri yok). */
export function safeUploadName(name: string): string {
  const ext = (/\.[a-z0-9]{2,5}$/i.exec(name)?.[0] || "").toLowerCase();
  const stem = name
    .slice(0, name.length - ext.length)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${stem || "dosya"}${ext}`;
}

export interface SilenceSpan {
  start: number;
  end: number;
}

/** ffmpeg silencedetect stderr ciktisini okur. */
export function parseSilenceDetect(stderr: string, totalSeconds: number): SilenceSpan[] {
  const spans: SilenceSpan[] = [];
  const re = /silence_(start|end):\s*(-?\d+(?:\.\d+)?)/g;
  let open: number | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stderr)) !== null) {
    const t = Math.max(0, Number(m[2]));
    if (m[1] === "start") open = t;
    else if (open !== null) {
      spans.push({ start: open, end: t });
      open = null;
    }
  }
  if (open !== null) spans.push({ start: open, end: totalSeconds });
  return spans;
}

/**
 * Cumle sinirlarini kendi sesindeki sessizliklere oturtur.
 *
 * weights: her cumlenin agirligi (harf sayisi). Doner: n+1 sinir (0 ... total).
 * Her sinir once kalan sureye orantili tahmin edilir, sonra pencere icindeki
 * en yakin sessizlik ortasina kaydirilir; boylece kayma birikmez.
 */
export function alignToSilences(input: {
  weights: number[];
  totalSeconds: number;
  silences: SilenceSpan[];
}): number[] {
  const total = Math.max(0, input.totalSeconds);
  const weights = input.weights.map((w) => Math.max(1, w));
  const n = weights.length;
  if (n === 0) return [0, total];
  // Bas/son sessizlik sinir adayi degil.
  const candidates = input.silences
    .filter((s) => s.start > 0.05 && s.end < total - 0.05)
    .map((s) => (s.start + s.end) / 2)
    .sort((a, b) => a - b);
  const bounds = [0];
  let remainingWeight = weights.reduce((a, b) => a + b, 0);
  let cursorCandidate = 0;
  for (let i = 0; i < n - 1; i++) {
    const prev = bounds[bounds.length - 1];
    const remainingTime = total - prev;
    const share = weights[i] / remainingWeight;
    const estimate = prev + remainingTime * share;
    const span = remainingTime * share;
    const window = Math.max(1.2, Math.min(4, span * 0.45));
    let best: number | null = null;
    for (let c = cursorCandidate; c < candidates.length; c++) {
      const t = candidates[c];
      if (t <= prev + 0.3) continue;
      if (t > estimate + window) break;
      if (Math.abs(t - estimate) <= window && (best === null || Math.abs(t - estimate) < Math.abs(best - estimate))) {
        best = t;
      }
    }
    const minNext = prev + 0.3;
    const maxNext = total - 0.3 * (n - 1 - i);
    const chosen = Math.min(maxNext, Math.max(minNext, best ?? estimate));
    bounds.push(chosen);
    while (cursorCandidate < candidates.length && candidates[cursorCandidate] <= chosen) cursorCandidate++;
    remainingWeight -= weights[i];
  }
  bounds.push(total);
  return bounds;
}

export function speechWeight(sentence: string): number {
  return sentence.replace(/[^\p{L}\p{N}]/gu, "").length;
}

export interface PlannedBeat {
  narration: string;
  /** Bu kareye konacak yuklu dosya (yoksa null = eksik). */
  media: string | null;
  /** Yuz videosu karesi mi ([Y] satirlari) */
  face: boolean;
  /** Panelde gorunen etiket: "S01", "S01 · Y1", "S01 · 2/3" */
  label: string;
}

/**
 * Bir sahneyi yuklu dosyalara gore karelere boler.
 * - [Y] satirlarinin ardisik her bolumu, videosu (S01-Y1.mp4) yuklenmisse kendi karesi olur.
 *   Videosu olmayan [Y] satirlari normal anlatim gibi gorsele duser.
 * - Kalan anlatim, sahnenin gorsel sayisi kadar parcaya (cumle sinirinda) bolunur;
 *   gorseller ad sirasiyla (S01a, S01b ...) dagitilir.
 */
export function planSceneBeats(scene: ScriptScene, mediaNames: string[]): PlannedBeat[] {
  const keyed = mediaNames.map((name) => ({ name, key: imageNameKey(name) })).filter((m) => m.key.scene === scene.code);
  const faceVideos = new Map<number, string>();
  for (const m of keyed) if (m.key.face && !faceVideos.has(m.key.face)) faceVideos.set(m.key.face, m.name);
  const stills = keyed
    .filter((m) => !m.key.face)
    .map((m) => m.name)
    .sort(naturalCompare);

  // Ardisik satirlari "yuz" / "anlatim" bolumlerine ayir.
  type Run = { face: boolean; faceNo: number; text: string };
  const runs: Run[] = [];
  let faceCount = 0;
  for (const line of scene.lines.length ? scene.lines : [{ text: scene.narration, face: false }]) {
    const last = runs[runs.length - 1];
    if (last && last.face === line.face) {
      last.text = `${last.text} ${line.text}`;
      continue;
    }
    if (line.face) faceCount += 1;
    runs.push({ face: line.face, faceNo: line.face ? faceCount : 0, text: line.text });
  }
  // Videosu olmayan yuz bolumu anlatima katilir; komsu anlatim bolumleriyle birlesir.
  const merged: Run[] = [];
  for (const run of runs) {
    const isFace = run.face && faceVideos.has(run.faceNo);
    const prev = merged[merged.length - 1];
    if (!isFace && prev && !prev.face) {
      prev.text = `${prev.text} ${run.text}`;
      continue;
    }
    merged.push({ ...run, face: isFace });
  }

  const narrativeRuns = merged.filter((r) => !r.face);
  const n = stills.length;
  const m = narrativeRuns.length;
  const partsFor = new Map<Run, number>();
  if (m > 0) {
    const extra = Math.max(0, n - m);
    const words = narrativeRuns.map((r) => wordCount(r.text));
    const totalWords = words.reduce((a, b) => a + b, 0) || 1;
    let given = 0;
    narrativeRuns.forEach((r, i) => {
      const share = i === m - 1 ? extra - given : Math.floor((extra * words[i]) / totalWords);
      given += share;
      partsFor.set(r, 1 + share);
    });
  }

  const narrativeParts: Array<{ run: Run; text: string }> = [];
  for (const run of narrativeRuns) {
    for (const text of splitIntoParts(run.text, partsFor.get(run) ?? 1)) narrativeParts.push({ run, text });
  }
  const totalParts = narrativeParts.length;
  const out: PlannedBeat[] = [];
  let partIndex = 0;
  for (const run of merged) {
    if (run.face) {
      out.push({
        narration: run.text,
        media: faceVideos.get(run.faceNo) ?? null,
        face: true,
        label: `${scene.code} · Y${run.faceNo}`,
      });
      continue;
    }
    const own = narrativeParts.filter((p) => p.run === run);
    for (const part of own) {
      const media = n > 0 ? stills[Math.min(n - 1, Math.floor((partIndex * n) / Math.max(1, totalParts)))] : null;
      out.push({
        narration: part.text,
        media,
        face: false,
        label: totalParts > 1 ? `${scene.code} · ${partIndex + 1}/${totalParts}` : scene.code,
      });
      partIndex += 1;
    }
  }
  return out;
}

/**
 * Sinir bir sessizligin ortasina dustuyse, konusmanin baslamasina kalan sure.
 * Yuz videosu (konusmayla baslar) bu kadar gecikmeli baslatilir: dudak tam oturur.
 */
export function speechLeadAfter(bound: number, silences: SilenceSpan[]): number {
  const hit = silences.find((s) => s.start - 0.01 <= bound && bound <= s.end + 0.01);
  if (!hit) return 0;
  return Math.max(0, Math.min(1.5, hit.end - bound));
}

/** [H], [Y/H]: satir huzunlu profille okunur. */
const SAD_TAG = /\[\s*(?:[A-Z]\s*[/,]\s*)*H(?:\s*[/,]\s*[A-Z])*\s*\]/;

export interface ScriptSentence {
  text: string;
  /** [H]: huzun profili */
  sad: boolean;
  /** [Y]: kameraya anlatim */
  face: boolean;
  /** Sahne kodu (isaretli senaryoda), yoksa "" */
  scene: string;
  /** Sahne icinde kacinci [Y] bolumu (yuz degilse 0) */
  faceRun: number;
}

/**
 * Seslendirilecek cumleler, senaryodaki sirayla; her cumle hangi profille
 * okunacagini ([H]) ve hangi [Y] bolumune ait oldugunu bilir.
 */
export function scriptSentences(text: string): ScriptSentence[] {
  const out: ScriptSentence[] = [];
  const marked = hasSceneMarkers(text);
  let scene = "";
  let inScene = !marked;
  let faceRun = 0;
  let prevFace = false;
  for (const raw of text.split(/\r?\n/)) {
    const marker = SCENE_MARKER.exec(raw);
    if (marker) {
      scene = sceneCode(Number(marker[1]));
      inScene = true;
      faceRun = 0;
      prevFace = false;
      continue;
    }
    if (marked && /^\s*#{1,6}\s/.test(raw)) {
      inScene = false;
      continue;
    }
    if (!inScene || SOURCE_LINE.test(raw)) continue;
    const line = cleanNarrationLine(raw);
    if (!line) continue;
    const face = FACE_TAG.test(raw);
    const sad = SAD_TAG.test(raw);
    if (face && !prevFace) faceRun += 1;
    prevFace = face;
    for (const sentence of splitSentences(line)) {
      out.push({ text: sentence, sad, face, scene, faceRun: face ? faceRun : 0 });
    }
  }
  return out;
}

/** "Croesus = Krisus" satirlarini okur; bos, yorum (#) ve bozuk satirlar atlanir. */
export function parsePronunciations(text: string): Array<{ word: string; say: string }> {
  const out: Array<{ word: string; say: string }> = [];
  for (const line of (text || "").split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw || raw.startsWith("#")) continue;
    const m = raw.match(/^(.+?)\s*(?:=|->|→)\s*(.+)$/);
    if (!m || !m[1].trim() || !m[2].trim()) continue;
    out.push({ word: m[1].trim(), say: m[2].trim() });
  }
  // Uzun ifade once denenir ("Lydian", "Lydia"dan once)
  return out.sort((a, b) => b.word.length - a.word.length);
}

/**
 * Seslendirmeye giden metinde isimleri okunus yazimiyla degistirir: tam kelime,
 * buyuk/kucuk harf duyarsiz, Turkce harfler de kelime sayilir. Senaryo ve altyazi degismez.
 */
export function applyPronunciations(text: string, list: Array<{ word: string; say: string }>): string {
  if (!list.length) return text;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Kok girdisi (Emre, 23.10.2026): "gol* = gool*" golü, golcü, gollerin gibi ekli bicimleri de kapsar (kokten sonraki harfler korunur).
  const stems = list.filter((p) => p.word.endsWith("*") && p.word.length > 2);
  const words = list.filter((p) => !p.word.endsWith("*"));
  let out = text;
  if (words.length) {
    // kesme işaretinden sonraki ek sözlük kelimesi sayılmaz ("Angola'dan" + "Dan = Den" → "Angola'Den" oluyordu, 28.10.2026)
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}'’])(?:${words.map((p) => esc(p.word)).join("|")})(?![\\p{L}\\p{N}])`, "giu");
    const map = new Map(words.map((p) => [p.word.toLowerCase(), p.say]));
    out = out.replace(pattern, (hit) => map.get(hit.toLowerCase()) ?? hit);
  }
  for (const p of stems) {
    const stem = p.word.slice(0, -1);
    const say = p.say.replace(/\*$/, "");
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}'’])${esc(stem)}(?=[\\p{L}]*)`, "giu"), (hit) =>
      /^\p{Lu}/u.test(hit) ? say.charAt(0).toLocaleUpperCase("tr-TR") + say.slice(1) : say
    );
  }
  return out;
}

export function normalizeSentenceKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Duygusal es (Emre, 22.10.2026): yazar noktalamayla esi yonetir; temel cumle esi (Emre'nin ayari) en az olarak kalir.
 *   "…" ya da "..." ile biten cumle → dramatik es (gerilim, "ve sonra…")
 *   "?" ile biten cumle            → izleyiciye dusunme payi
 *   ":" ile biten cumle (duyuru)    → kisa bekleyis
 * Sahne sonu esi bunlardan uzunsa o kullanilir.
 */
export function sentencePauseHint(text: string, sentencePause: number): number {
  const t = (text || "").trim();
  if (/(…|\.\.\.)["'”’)]*$/.test(t)) return Math.max(sentencePause, 0.9);
  if (/\?["'”’)]*$/.test(t)) return Math.max(sentencePause, 0.6);
  if (/:["'”’)]*$/.test(t)) return Math.max(sentencePause, 0.5);
  return sentencePause;
}

/**
 * Sese giden metni TTS'i zorlamayacak bicime getirir (altyazi degismez). Chatterbox'ta uzatma/takilma yapan isaretler:
 * uc nokta (sonda sesi uzatiyor) → nokta; harf arasi tire ("iki-dört") → bosluk; uzun tire/yarim tire → virgul;
 * tirnak ve parantez atilir; ust uste noktalama sadelesir. Telaffuz sozlugu bundan once uygulanir.
 */
const TR_NUM = ["sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz", "on"];

/**
 * Sonuc skoru buyuk sayi once okunur (Emre, 23.10.2026: "Barcelona'ya 1-4 diyor, 4-1 demesi lazım"):
 * "Barcelona'ya bir-dört kaybetti" → "Barcelona'ya dört-bir kaybetti". Yalniz arkasindan sonuc fiili gelen (kaybetti, yenildi, kazandı,
 * yendi, geçti, mağlup…) ekSIZ skorlar; mac ici ara skor ("skor iki-üç oldu", ev sahibi once) ve ekli bicimler ("dört-ikiye") degismez.
 */
export function fixScoreOrder(text: string): { text: string; fixed: number } {
  let fixed = 0;
  const num = TR_NUM.join("|");
  const re = new RegExp(`(?<![\\p{L}])(${num})-(${num})(?=\\s+(?:\\p{L}+\\s+)?(?:kaybett|yenil|kazan|yendi|yenmiş|geçti|geçmiş|mağlup|kaybed))`, "giu");
  const out = (text || "").replace(re, (m, a: string, b: string) => {
    const x = TR_NUM.indexOf(a.toLocaleLowerCase("tr-TR"));
    const y = TR_NUM.indexOf(b.toLocaleLowerCase("tr-TR"));
    if (x < 0 || y < 0 || x >= y) return m;
    fixed++;
    const first = /^\p{Lu}/u.test(a) ? b.charAt(0).toLocaleUpperCase("tr-TR") + b.slice(1).toLocaleLowerCase("tr-TR") : b.toLocaleLowerCase("tr-TR");
    return `${first}-${a.toLocaleLowerCase("tr-TR")}`;
  });
  return { text: out, fixed };
}

/**
 * Cumleye gore tempo carpani (Emre, 23.10.2026: "tempoyu hızlandırıp yavaşlatman lazım, çok tekdüze"): temel tempo (Emre'nin ayari) ile carpilir.
 * Kisa unlemli vurgu hizlanir, uzun bilgi cumlesi hafif hizlanir, soru ve "…" ile biten gerilim cumlesi yavaslar, kisa duz cumle hafif yavas.
 */
export function sentenceTempoFactor(text: string): number {
  const t = (text || "").trim();
  const words = t.split(/\s+/).filter(Boolean).length;
  if (/(…|\.\.\.)["'”’)]*$/.test(t)) return 0.92;
  if (/\?["'”’)]*$/.test(t)) return 0.96;
  if (/!["'”’)]*$/.test(t)) return words <= 8 ? 1.07 : 1.04;
  if (words >= 16) return 1.04;
  if (words <= 6) return 0.97;
  return 1;
}

export function ttsSpokenText(text: string, language = ""): string {
  let t = text || "";
  if (language.toLowerCase().startsWith("tr")) {
    t = fixScoreOrder(t).text;
    // Turkcede olmayan harfler sadelesir (sozlukte olmayan isimler icin); tamami buyuk harfli sesli kelime
    // ("RAMS", "DÖRT") harf harf okunmasin diye normal yazima iner; sessizler (TFF) kisaltma olarak kalir.
    const fold: Record<string, string> = { ñ: "ny", Ñ: "Ny", ł: "l", Ł: "L", ć: "ç", Ć: "Ç", č: "ç", Č: "Ç", š: "ş", Š: "Ş", ž: "j", Ž: "J", ř: "rj", ß: "s", ø: "ö", Ø: "Ö", å: "o", æ: "e", ä: "e", Ä: "E" };
    t = t.replace(/[ñÑłŁćĆčČšŠžŽřßøØåæäÄ]/g, (c) => fold[c] ?? c);
    // Aksanli unluler (ö ü Turkce oldugu icin dokunulmaz)
    const plain: Record<string, string> = { á: "a", à: "a", â: "a", ã: "a", é: "e", è: "e", ê: "e", ë: "e", í: "i", ì: "i", ï: "i", ó: "o", ò: "o", ô: "o", õ: "o", ú: "u", ù: "u", ý: "y", Á: "A", É: "E", Í: "İ", Ó: "O", Ú: "U" };
    t = t.replace(/[áàâãéèêëíìïóòôõúùýÁÉÍÓÚ]/g, (c) => plain[c] ?? c);
    t = t.replace(/(?<![\p{L}])(\p{Lu}{2,})(?![\p{L}])/gu, (w) =>
      /[AEIİOÖUÜ]/.test(w) ? w.charAt(0) + w.slice(1).toLocaleLowerCase("tr-TR") : w
    );
  }
  return t
    .replace(/…|\.{3,}/g, ".")
    .replace(/(?<=\p{L})-(?=\p{L})/gu, " ")
    .replace(/\s+[–—]\s+/g, ", ")
    .replace(/["“”«»()\[\]]/g, "")
    .replace(/([!?.])[!?.]+/g, "$1")
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export interface SentenceLayoutInput {
  /** Her kare icin, sirayla cumlelerinin ses sureleri (sn); texts verilirse es noktalamadan ayarlanir (sentencePauseHint) */
  beats: Array<{ durations: number[]; sceneEnd: boolean; texts?: string[] }>;
  sentencePause: number;
  scenePause: number;
}

/**
 * Cumle cumle uretilen sesi yan yana dizer: her cumleden sonra kisa es,
 * sahne bitiminde uzun es. Esler kareye dahildir; boylece bir sonraki kare
 * tam konusma basladigi an acilir (yuz videosu icin bekleme gerekmez).
 */
export function layoutSentenceAudio(input: SentenceLayoutInput): {
  beatDurations: number[];
  sentences: Array<{ start: number; end: number; pauseAfter: number }>;
  total: number;
} {
  let cursor = 0;
  const beatDurations: number[] = [];
  const sentences: Array<{ start: number; end: number; pauseAfter: number }> = [];
  input.beats.forEach((beat, bi) => {
    const beatStart = cursor;
    const isLastBeat = bi === input.beats.length - 1;
    beat.durations.forEach((d, si) => {
      const lastInBeat = si === beat.durations.length - 1;
      const hinted = sentencePauseHint(beat.texts?.[si] ?? "", input.sentencePause);
      const pauseAfter =
        lastInBeat && isLastBeat ? 0 : lastInBeat && beat.sceneEnd ? Math.max(input.scenePause, hinted) : hinted;
      sentences.push({ start: cursor, end: cursor + d, pauseAfter });
      cursor += d + pauseAfter;
    });
    beatDurations.push(Math.round((cursor - beatStart) * 1000) / 1000);
  });
  return { beatDurations, sentences, total: cursor };
}
