/**
 * Bitmis uzun videodan otomatik Shorts tarifi: en iyi 3 bolumu (30–55 sn) secer ve shorts.md metnini yazar.
 * Yapay zeka cagirmaz; secim kurallari:
 *  - pencere tek bolum (Chapter) icinde kalir, ardisik cumlelerdir;
 *  - sahne basinda baslayan, soru / sayi / "ilk, tek, en zengin" gibi carpici kelime iceren pencereler one cikar;
 *  - "It / He / And / Bu / O" gibi baglamsiz kelimeyle baslayan pencereler geri kalir;
 *  - secilenler cakismaz, mumkunse farkli bolumlerden gelir.
 */
export interface SuggestSentence {
  /** timestamps.json sirasi (0'dan) */
  i: number;
  text: string;
  seconds: number;
  /** Sahne kodu (S05) ve sahne/bolum basligi */
  scene: string;
  sceneTitle: string;
  chapter: string;
  sceneStart: boolean;
}

export interface SuggestOptions {
  /** Shorts'ta ses bu katsayiyla hizlanir (1.3 / anlatim temposu) */
  speedUp: number;
  minSeconds?: number;
  maxSeconds?: number;
  count?: number;
  language?: string;
  videoTitle: string;
  channelName: string;
  tags: string[];
  /** music/ altinda goreli yol listesi (ilk uygun olan kullanilir, sirayla dagitilir) */
  musicFiles: string[];
  musicCredit?: (file: string) => string;
  /** Ek Short önerisi (24.10.2026): zaten tarifte olan cümleler (yeni Short bunlarla çakışmaz) */
  excludeSentences?: number[];
  /** Slug numarası bu sayıdan başlar (mevcut short1..3 varsa 4) */
  startIndex?: number;
}

export interface SuggestedShort {
  slug: string;
  band: string;
  sentences: number[];
  seconds: number;
  title: string;
  score: number;
}

const WEAK_START = /^(it|he|she|they|this|that|these|those|and|but|so|then|there|his|her|its|their|o|bu|şu|ve|ama|fakat|sonra|onun|bunu|bunlar)\b/i;
const STRIKING =
  /\b(first|only|never|richest|greatest|last|oldest|secret|gold|death|died|killed|curse|oracle|tomb|nobody|everyone|ilk|tek|asla|en|gizli|altın|ölüm|öldü|kimse|herkes|şok|tarihi|rekor)\b/i;

function score(window: SuggestSentence[]): number {
  let s = 0;
  if (window[0].sceneStart) s += 3;
  if (WEAK_START.test(window[0].text.trim())) s -= 3;
  for (const w of window) {
    if (/\?/.test(w.text)) s += 2;
    if (/\d/.test(w.text)) s += 1;
    if (STRIKING.test(w.text)) s += 1.5;
  }
  const last = window[window.length - 1].text.trim().split(/\s+/).length;
  if (last <= 8) s += 1.5; // vurucu kapanis
  return s / Math.sqrt(window.length);
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/ı/g, "i")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "short"
  );
}

function band(title: string): string {
  const clean = title.replace(/^(Chapter|Bölüm)\s+[IVXLC\d]+\s*:\s*/i, "").replace(/^(Epilogue|Opening|Son söz)\s*:\s*/i, "").trim();
  const words = clean.split(/\s+/);
  if (clean.length <= 22 || words.length < 3) return clean;
  const mid = Math.ceil(words.length / 2);
  return `${words.slice(0, mid).join(" ")} | ${words.slice(mid).join(" ")}`;
}

function shortTitle(first: string): string {
  const t = first.replace(/\s+/g, " ").trim().replace(/[.,;:]$/, "");
  return t.length > 88 ? `${t.slice(0, 85).replace(/\s+\S*$/, "")}…` : t;
}

export function pickShorts(sentences: SuggestSentence[], opts: SuggestOptions): SuggestedShort[] {
  const min = opts.minSeconds ?? 30;
  const max = opts.maxSeconds ?? 55;
  const want = opts.count ?? 3;
  const cands: Array<{ from: number; to: number; seconds: number; score: number; chapter: string }> = [];
  for (let a = 0; a < sentences.length; a++) {
    let secs = 0;
    for (let b = a; b < sentences.length; b++) {
      if (sentences[b].chapter !== sentences[a].chapter) break;
      secs += sentences[b].seconds / opts.speedUp + 0.25;
      if (secs > max) break;
      if (secs >= min) cands.push({ from: a, to: b, seconds: secs, score: score(sentences.slice(a, b + 1)), chapter: sentences[a].chapter });
    }
  }
  cands.sort((x, y) => y.score - x.score);
  const kullanilan = new Set(opts.excludeSentences ?? []);
  if (kullanilan.size)
    for (let k = cands.length - 1; k >= 0; k--) {
      const c = cands[k];
      if (sentences.slice(c.from, c.to + 1).some((s) => kullanilan.has(s.i))) cands.splice(k, 1);
    }
  const picked: typeof cands = [];
  const overlaps = (c: (typeof cands)[number]) => picked.some((p) => !(c.to < p.from || c.from > p.to));
  // Once farkli bolumlerden, sonra kalan en iyiler
  for (const c of cands) {
    if (picked.length >= want) break;
    if (!overlaps(c) && !picked.some((p) => p.chapter === c.chapter)) picked.push(c);
  }
  for (const c of cands) {
    if (picked.length >= want) break;
    if (!overlaps(c)) picked.push(c);
  }
  picked.sort((x, y) => x.from - y.from);
  const used = new Set<string>();
  return picked.map((c, k) => {
    const first = sentences[c.from];
    let slug = `short${k + (opts.startIndex ?? 1)}-${slugify(first.sceneTitle.replace(/^(Chapter|Bölüm)\s+[IVXLC\d]+\s*:\s*/i, ""))}`;
    while (used.has(slug)) slug += "-2";
    used.add(slug);
    return {
      slug,
      band: band(first.sceneTitle || opts.videoTitle),
      sentences: sentences.slice(c.from, c.to + 1).map((s) => s.i),
      seconds: Math.round(c.seconds),
      title: shortTitle(first.text),
      score: Math.round(c.score * 10) / 10,
    };
  });
}

function ranges(nums: number[]): string {
  const out: string[] = [];
  let start = nums[0];
  let prev = nums[0];
  for (const n of [...nums.slice(1), Number.NaN]) {
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    out.push(start === prev ? String(start) : `${start}-${prev}`);
    start = n;
    prev = n;
  }
  return out.join(", ");
}

/** Secilen Shorts'lari panelin shorts.md bicimine yazar (Aciklama son alan). */
export function buildShortsSpec(shorts: SuggestedShort[], sentences: SuggestSentence[], opts: SuggestOptions): string {
  const tr = (opts.language || "en").startsWith("tr");
  const byIndex = new Map(sentences.map((s) => [s.i, s]));
  const tags = opts.tags.slice(0, 9).concat(tr ? ["kısa video"] : ["history shorts"]).join(", ");
  return shorts
    .map((s, k) => {
      const music = opts.musicFiles.length ? opts.musicFiles[k % opts.musicFiles.length] : "";
      const summary = s.sentences
        .slice(0, 3)
        .map((i) => byIndex.get(i)?.text ?? "")
        .join(" ")
        .trim();
      const full = tr ? `Videonun tamamı kanalda: ${opts.videoTitle} · ${opts.channelName}` : `Full story: ${opts.videoTitle}, on ${opts.channelName}.`;
      return [
        `### ${s.slug}`,
        `Bant: ${s.band}`,
        `Cümleler: ${ranges(s.sentences)}`,
        ...(music ? [`Müzik: ${music}`] : []),
        `Başlık: ${s.title} #shorts`,
        `Etiketler: ${tags}`,
        "Açıklama:",
        summary,
        "",
        full,
        ...(music && opts.musicCredit ? ["", opts.musicCredit(music)] : []),
        "",
      ].join("\n");
    })
    .join("\n");
}
