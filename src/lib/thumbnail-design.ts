import { esc, inkOn } from "@/lib/sports-cards";
import { otherSide, teamOf, type Side, type SportsMatch, type SportsTeam } from "@/lib/sports-match";

/**
 * YouTube kapaklari (saf; sunucu Playwright ile 1280x720 ekran goruntusu alir).
 *
 * Kurallar: 3-5 kelime, dev ve kalin yazi (kalin kontur + golge), yuksek kontrast, tek odak,
 * sag alt kose bos (YouTube sure etiketi). Spor kapaklarinda arma / logo / oyuncu fotografi YOK:
 * yalniz takim renkleri, skor ve metin.
 */

export const THUMB_WIDTH = 1280;
export const THUMB_HEIGHT = 720;
/** YouTube kapak siniri */
export const THUMB_MAX_BYTES = 2 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Yazi tipleri

export type FontRole = "condensed" | "heavy";

export interface BundledFont {
  family: string;
  /** "400" ya da degisken yazi tipi icin "100 900" */
  weight: string;
  role: FontRole;
  fileName: string;
}

/** Bilinen ucretsiz (OFL) kapak yazi tipleri; sira = tercih sirasi. */
const KNOWN_FONTS: Array<{ re: RegExp; family: string; role: FontRole }> = [
  { re: /^anton\b/i, family: "Anton", role: "condensed" },
  { re: /^bebas\s?neue/i, family: "Bebas Neue", role: "condensed" },
  { re: /^oswald/i, family: "Oswald", role: "condensed" },
  { re: /^barlow\s?condensed/i, family: "Barlow Condensed", role: "condensed" },
  { re: /^archivo\s?black/i, family: "Archivo Black", role: "heavy" },
  { re: /^montserrat/i, family: "Montserrat", role: "heavy" },
];

const WEIGHT_WORDS: Array<[RegExp, number]> = [
  [/extra\s?black|ultra\s?black/i, 950],
  [/extra\s?bold|ultra\s?bold/i, 800],
  [/semi\s?bold|demi\s?bold/i, 600],
  [/extra\s?light|ultra\s?light/i, 200],
  [/black|heavy/i, 900],
  [/bold/i, 700],
  [/medium/i, 500],
  [/light/i, 300],
  [/thin|hairline/i, 100],
];

/**
 * fonts/ klasorundeki dosya adindan aile + kalinlik: "BarlowCondensed-ExtraBold.ttf" → Barlow Condensed 800,
 * "Montserrat[wght].ttf" → Montserrat 100 900. Italik ya da yazi tipi olmayan dosya → null.
 */
export function fontFromFileName(fileName: string): BundledFont | null {
  if (!/\.(ttf|otf|woff2?)$/i.test(fileName)) return null;
  const stem = fileName.replace(/\.[^.]+$/, "");
  if (/italic/i.test(stem)) return null;
  const spaced = stem
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[-_]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  const variable = /\[[^\]]*wght[^\]]*\]|variable|\bVF\b/i.test(stem);
  const known = KNOWN_FONTS.find((k) => k.re.test(spaced) || k.re.test(stem));
  let family: string;
  let style = "";
  if (known) {
    family = known.family;
    style = spaced.replace(known.re, "").trim();
  } else {
    // "SomeFont-Bold" → "Some Font"
    const parts = stem.split(/[-_[]/);
    family = parts[0].replace(/([a-z])([A-Z])/g, "$1 $2").trim();
    style = parts.slice(1).join(" ");
  }
  family = family.replace(/[^\p{L}\p{N} ]/gu, "").trim();
  if (!family) return null;
  let weight = "400";
  if (variable) weight = "100 900";
  else {
    const hit = WEIGHT_WORDS.find(([re]) => re.test(style));
    if (hit) weight = String(Math.min(hit[1], 900));
  }
  const role: FontRole = known ? known.role : /condensed|narrow|compressed/i.test(spaced) ? "condensed" : "heavy";
  return { family, weight, role, fileName };
}

function quoteFamily(name: string): string {
  return `"${name.replace(/["\\]/g, "")}"`;
}

/** Paketlenen yazi tiplerini bilinen tercih sirasina dizer (bilinmeyenler sonda). */
function orderedFamilies(fonts: BundledFont[], role: FontRole): string[] {
  const rank = (f: string) => {
    const i = KNOWN_FONTS.findIndex((k) => k.family === f);
    return i < 0 ? 99 : i;
  };
  return Array.from(new Set(fonts.filter((f) => f.role === role).map((f) => f.family))).sort((a, b) => rank(a) - rank(b));
}

export interface ThumbFontStacks {
  /** Dar ve uzun (Anton / Bebas / Impact): dev basliklar */
  condensed: string;
  /** Genis ve cok kalin (Archivo Black / Montserrat Black / Arial Black): skor, kisa manset */
  heavy: string;
  /** Kucuk etiketler */
  ui: string;
}

/**
 * CSS font-family listeleri. fonts/ klasorundeki dosyalar once gelir; yoksa bu Windows'ta hazir olanlar:
 * Impact, Arial Black, Segoe UI Black, Bahnschrift ("TVS Sans" olarak gomulu). Hepsi Turkce karakterleri icerir.
 */
export function thumbnailFontStacks(fonts: BundledFont[] = []): ThumbFontStacks {
  const cond = orderedFamilies(fonts, "condensed").map(quoteFamily);
  const heavy = orderedFamilies(fonts, "heavy").map(quoteFamily);
  const uiPref = ["Barlow Condensed", "Oswald", "Montserrat"].filter((f) => fonts.some((x) => x.family === f)).map(quoteFamily);
  return {
    condensed: [...cond, '"Impact"', '"TVS Sans"', '"Haettenschweiler"', '"Arial Narrow"', "sans-serif"].join(","),
    heavy: [...heavy, '"Arial Black"', '"Segoe UI Black"', '"Segoe UI"', "sans-serif"].join(","),
    ui: [...uiPref, '"TVS Sans"', '"Bahnschrift"', '"Segoe UI"', '"Arial"', "sans-serif"].join(","),
  };
}

/** @font-face kurallari; src her dosya icin data: URL (sunucu verir). */
export function fontFaceCss(fonts: Array<BundledFont & { src: string }>): string {
  return fonts
    .map((f) => {
      const format = /\.woff2$/i.test(f.fileName) ? "woff2" : /\.woff$/i.test(f.fileName) ? "woff" : /\.otf$/i.test(f.fileName) ? "opentype" : "truetype";
      return `@font-face{font-family:${quoteFamily(f.family)};src:url(${f.src}) format("${format}");font-weight:${f.weight};font-style:normal;font-display:block}`;
    })
    .join("\n");
}

// ---------------------------------------------------------------------------
// Metin: buyuk harf, satir bolme, punto

export type CoverLanguage = "tr" | "en";

/** Turkcede i → İ, Ingilizcede i → I (Midas → MIDAS, Lille → LİLLE). */
export function coverUpper(text: string, language: CoverLanguage): string {
  return text.toLocaleUpperCase(language === "tr" ? "tr-TR" : "en-US");
}

/** Bosluklari toplar, tirnak/emoji disi temizlik; en fazla `maxWords` kelime. */
export function normalizeCoverText(text: string, maxWords = 8): string {
  return text
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, maxWords)
    .join(" ");
}

/** Buyuk harf metnin yaklasik genisligi (em). Gercek olcum sayfada yapilir; bu yalniz baslangic puntosu icin. */
export function estimateWidthEm(text: string, role: FontRole): number {
  const narrow = role === "condensed" ? 0.3 : 0.42;
  const wide = role === "condensed" ? 0.62 : 0.98;
  const base = role === "condensed" ? 0.47 : 0.78;
  let em = 0;
  for (const ch of text) {
    if (ch === " ") em += role === "condensed" ? 0.22 : 0.3;
    else if (/[IİıJ1!'’.,:;|]/.test(ch)) em += narrow;
    else if (/[MWŞĞÖÜmw@%]/.test(ch)) em += wide;
    else if (/[0-9]/.test(ch)) em += role === "condensed" ? 0.5 : 0.72;
    else em += base;
  }
  return em;
}

/** Kelimeleri `lines` satira, en uzun satir en kisa olacak sekilde boler (kelime sirasi korunur). */
export function balanceLines(words: string[], lines: number, role: FontRole): string[] {
  const n = words.length;
  if (n === 0) return [];
  const k = Math.max(1, Math.min(lines, n));
  if (k === 1) return [words.join(" ")];
  let best: string[] = [words.join(" ")];
  let bestScore = Infinity;
  const walk = (start: number, left: number, acc: string[]) => {
    if (left === 1) {
      const all = [...acc, words.slice(start).join(" ")];
      const widths = all.map((l) => estimateWidthEm(l, role));
      // en uzun satir once; esitlikte satirlar birbirine yakin olsun
      const score = Math.max(...widths) * 1000 + (Math.max(...widths) - Math.min(...widths));
      if (score < bestScore) {
        bestScore = score;
        best = all;
      }
      return;
    }
    for (let end = start + 1; end <= n - (left - 1); end++) walk(end, left - 1, [...acc, words.slice(start, end).join(" ")]);
  };
  walk(0, k, []);
  return best;
}

export interface TextLayout {
  lines: string[];
  fontSize: number;
}

/**
 * Kutuya en buyuk puntoyla sigan satir duzeni: 1..maxLines satir dener, puntosu en buyuk olani secer.
 * Sayfa ayrica gercek olcumle kuculterek dogrular (FIT_SCRIPT).
 */
export function layoutText(
  text: string,
  box: { width: number; height: number; maxLines?: number; lineHeight?: number; role: FontRole; maxSize?: number; minSize?: number }
): TextLayout {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return { lines: [], fontSize: box.minSize ?? 20 };
  const lh = box.lineHeight ?? 0.92;
  const maxLines = Math.max(1, Math.min(box.maxLines ?? 3, words.length));
  let best: TextLayout = { lines: [words.join(" ")], fontSize: 0 };
  for (let k = 1; k <= maxLines; k++) {
    const lines = balanceLines(words, k, box.role);
    const widest = Math.max(...lines.map((l) => estimateWidthEm(l, box.role)));
    const size = Math.min(box.width / Math.max(widest, 0.1), box.height / (k * lh), box.maxSize ?? Infinity);
    // ayni puntoda daha az satir daha iyi okunur: yalniz belirgin buyume icin satir ekle
    if (size > best.fontSize * 1.08) best = { lines, fontSize: size };
  }
  best.fontSize = Math.max(box.minSize ?? 20, Math.floor(best.fontSize));
  return best;
}

// ---------------------------------------------------------------------------
// Belgesel kancasi: baslik → kisa kapak yazisi

export interface CoverHook {
  /** Dev yazi (1-4 kelime) */
  main: string;
  /** Ust/alt kucuk satir (bos olabilir) */
  sub: string;
}

const EN_STOP = new Set(["the", "a", "an", "of", "in", "on", "at", "to", "from", "and", "or", "for", "with", "who", "that", "how", "why", "when", "what"]);
const CUT_WORDS = new Set(["in", "of", "on", "at", "from", "to", "who", "that", "and", "with", "for", "before", "after", "during", "ile", "ve", "için"]);

function wordsOf(s: string): string[] {
  return s.split(/\s+/).filter(Boolean);
}

/** "The Richest Man in the Ancient World" → "The Richest Man" (2. kelimeden sonraki ilk edat/baglacta keser). */
export function shortenPhrase(phrase: string, maxWords = 4): string {
  const words = wordsOf(phrase);
  if (words.length <= maxWords) return words.join(" ");
  for (let i = 2; i < Math.min(words.length, maxWords + 1); i++) {
    if (CUT_WORDS.has(words[i].toLowerCase())) return words.slice(0, i).join(" ");
  }
  // Ozel adin ortasinda ("…the Gordian | Knot") ya da edatta bitmesin
  let end = maxWords;
  while (end > 1 && (EN_STOP.has(words[end - 1].toLowerCase()) || (/^\p{Lu}/u.test(words[end - 1]) && /^\p{Lu}/u.test(words[end] ?? "")))) end--;
  return words.slice(0, end).join(" ");
}

/**
 * Yayin basliklarindan kapak kancalari. "The Golden King: Midas of Phrygia" →
 *   { main: "Midas", sub: "The Golden King" }, { main: "The Golden King", sub: "Midas of Phrygia" }
 * Kanal adi ve parantezli ekler ("(Calm History)") atilir.
 */
export function documentaryHooks(titles: string[], channelName = ""): CoverHook[] {
  const segments: string[] = [];
  const channel = channelName.trim().toLowerCase();
  for (const raw of titles) {
    const clean = raw.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
    for (const seg of clean.split(/\s*(?:[:|–—]|\s-\s)\s*/)) {
      const s = seg.replace(/[!?.,;]+$/g, "").trim();
      if (!s || (channel && s.toLowerCase() === channel)) continue;
      if (!segments.some((x) => x.toLowerCase() === s.toLowerCase())) segments.push(s);
    }
  }
  if (segments.length === 0) return [];
  // Ad kalibi: "Croesus of Lydia" / "Midas" (kisa, buyuk harfle baslayan)
  const isNameSeg = (s: string) => {
    const w = wordsOf(s);
    return w.length <= 4 && /^\p{Lu}/u.test(w[0]) && w.filter((x) => !EN_STOP.has(x.toLowerCase())).every((x) => /^\p{Lu}/u.test(x));
  };
  const nameSeg = segments.find((s) => isNameSeg(s) && !/^the\b/i.test(s)) ?? null;
  const name = nameSeg ? (wordsOf(nameSeg).find((w) => !EN_STOP.has(w.toLowerCase())) ?? "").replace(/['’]s$/i, "") : "";
  const phraseSeg = segments.find((s) => s !== nameSeg) ?? null;
  // "Alexander and the Gordian Knot" → { main: "the Gordian Knot", sub: "Alexander" } (yarida kesilmesin)
  const pair = segments[0].match(/^(.{2,40}?)\s+(?:and|&)\s+(the\s+.+)$/i);
  const phrase = phraseSeg ? shortenPhrase(phraseSeg) : "";

  const hooks: CoverHook[] = [];
  const push = (main: string, sub: string) => {
    main = main.trim();
    if (!main || hooks.some((h) => h.main.toLowerCase() === main.toLowerCase())) return;
    hooks.push({ main, sub: sub.trim() });
  };
  if (pair && wordsOf(pair[2]).length <= 4) push(pair[2], pair[1]);
  if (name) push(name, phrase || (nameSeg && nameSeg !== name ? nameSeg : ""));
  if (phrase) push(phrase, nameSeg ?? "");
  if (nameSeg && nameSeg !== name) push(nameSeg, phrase);
  if (hooks.length === 0) push(shortenPhrase(segments[0]), segments[1] ? shortenPhrase(segments[1]) : "");
  return hooks;
}

/** Kullanicinin yazdigi "ANA YAZI | kucuk satir" → kanca. */
export function parseCoverText(text: string): CoverHook | null {
  const [main, ...rest] = text.split("|");
  const m = normalizeCoverText(main ?? "");
  if (!m) return null;
  return { main: m, sub: normalizeCoverText(rest.join(" "), 10) };
}

// ---------------------------------------------------------------------------
// Spor: heyecan cumlesi (mac verisinden; Turkce)

const NUMBER_WORDS_TR = ["SIFIR", "BİR", "İKİ", "ÜÇ", "DÖRT", "BEŞ", "ALTI", "YEDİ", "SEKİZ", "DOKUZ", "ON"];

export function numberWordTr(n: number): string {
  return NUMBER_WORDS_TR[n] ?? String(n);
}

/** Bulunma eki: "LİLLE" → "LİLLE'DE", "GALATASARAY" → "GALATASARAY'DA", "PARİS" → "PARİS'TE". Rakamla bitiyorsa null. */
export function trLocative(word: string): string | null {
  const w = word.trim();
  if (!w || /\d$/.test(w)) return null;
  const vowels = w.toLocaleLowerCase("tr-TR").match(/[aeıioöuü]/g);
  if (!vowels) return null;
  const last = vowels[vowels.length - 1];
  const front = "eiöü".includes(last);
  const hard = /[fstkçşhp]$/i.test(w.toLocaleLowerCase("tr-TR"));
  const suffix = `${hard ? "T" : "D"}${front ? "E" : "A"}`;
  return `${w}'${suffix}`;
}

interface GoalTimeline {
  /** odak takimi bir ara geride kaldi mi */
  focusTrailed: boolean;
  /** odak takimi bir ara one gecti mi */
  focusLed: boolean;
  /** son golun dakikasi ve takimi */
  lastGoal: { minute: number; side: Side } | null;
  /** son golden onceki skor esit miydi */
  levelBeforeLast: boolean;
}

function minuteNum(minute: string): number {
  const m = /^(\d+)(?:\s*\+\s*(\d+))?/.exec(minute.replace(/'/g, ""));
  return m ? Number(m[1]) + (m[2] ? Number(m[2]) / 100 : 0) : 0;
}

function timelineOf(match: SportsMatch): GoalTimeline {
  const f = match.focus;
  let h = 0;
  let a = 0;
  let focusTrailed = false;
  let focusLed = false;
  let levelBeforeLast = false;
  let lastGoal: GoalTimeline["lastGoal"] = null;
  const goals = match.goals.slice().sort((x, y) => minuteNum(x.minute) - minuteNum(y.minute));
  for (const g of goals) {
    levelBeforeLast = h === a;
    if (g.team === "home") h += 1;
    else a += 1;
    const fs = f === "home" ? h : a;
    const os = f === "home" ? a : h;
    if (fs < os) focusTrailed = true;
    if (fs > os) focusLed = true;
    lastGoal = { minute: minuteNum(g.minute), side: g.team };
  }
  return { focusTrailed, focusLed, lastGoal, levelBeforeLast };
}

export function teamUpper(team: SportsTeam): string {
  return coverUpper(team.name, "tr");
}

/**
 * Mac verisinden kisa, buyuk harfli heyecan cumleleri (ilki varsayilan). Hepsi duzenlenebilir.
 * Ornek: Lille 2-4 Galatasaray (odak GS) → "LİLLE'DE DÖRT GOL!", "DEPLASMANDA ZAFER!", "GOL YAĞMURU!" ...
 */
export function sportsHypeOptions(match: SportsMatch): string[] {
  const f = match.focus;
  const o = otherSide(f);
  const fs = match.score[f];
  const os = match.score[o];
  const total = fs + os;
  const focus = teamUpper(teamOf(match, f));
  const home = teamUpper(match.home);
  const t = timelineOf(match);
  const late = !!t.lastGoal && t.lastGoal.minute >= 85;
  const out: string[] = [];
  const add = (s: string | null) => {
    if (s && !out.includes(s)) out.push(s);
  };
  if (fs > os) {
    const margin = fs - os;
    if (t.focusTrailed) add("MÜTHİŞ GERİ DÖNÜŞ!");
    if (late && t.lastGoal?.side === f && t.levelBeforeLast) add("SON DAKİKA ZAFERİ!");
    if (f === "away" && fs >= 3) {
      const loc = trLocative(home);
      add(loc ? `${loc} ${numberWordTr(fs)} GOL!` : `DEPLASMANDA ${numberWordTr(fs)} GOL!`);
    }
    if (margin >= 3) add(fs >= 4 ? `${numberWordTr(fs)} GOLLÜ ŞOV!` : "FARKLI ZAFER!");
    if (f === "away") add("DEPLASMANDA ZAFER!");
    if (total >= 5) add("GOL YAĞMURU!");
    add(`${focus} KAZANDI!`);
    add("DEV GALİBİYET!");
  } else if (fs === os) {
    if (late && t.lastGoal?.side === f) add("SON DAKİKA KURTARIŞI!");
    if (late && t.lastGoal?.side === o) add("SON DAKİKA ŞOKU!");
    if (t.focusLed) add("GALİBİYET KAÇTI!");
    if (total >= 4) add("GOL DÜELLOSU!");
    if (total === 0) add("GOL SESİ ÇIKMADI");
    add("PUANLAR PAYLAŞILDI");
    add("NEFES KESEN MAÇ!");
  } else {
    if (os - fs >= 3) add("AĞIR YENİLGİ!");
    if (late && t.lastGoal?.side === o && t.levelBeforeLast) add("SON DAKİKA KABUSU!");
    if (t.focusLed) add("ÜSTÜNLÜK KAÇTI!");
    if (total >= 5) add("GOL YAĞMURU!");
    add(`${focus} YIKILDI!`);
    add("ACI YENİLGİ");
  }
  return out;
}

// ---------------------------------------------------------------------------
// Renk yardimcilari

function luminance(hexColor: string): number {
  const h = hexColor.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(h)) return 0;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Koyu zeminde gorunen takim rengi */
export function visibleTeamColor(team: SportsTeam): string {
  if (luminance(team.primary) > 0.05) return team.primary;
  if (luminance(team.secondary) > 0.05) return team.secondary;
  return "#C9D1DC";
}

function safeColor(c: string | undefined, fallback: string): string {
  return c && /^#[0-9a-f]{6}$/i.test(c) ? c : fallback;
}

// ---------------------------------------------------------------------------
// HTML

export interface ThumbRenderContext {
  fonts: ThumbFontStacks;
  /** @font-face css (gomulu yazi tipleri) */
  fontCss: string;
}

export const DOC_LAYOUTS = ["sol-blok", "merkez", "cerceve", "bolunmus"] as const;
export type DocLayout = (typeof DOC_LAYOUTS)[number];
export const SPORT_LAYOUTS = ["capraz", "dev-skor", "manset", "takim"] as const;
export type SportLayout = (typeof SPORT_LAYOUTS)[number];

export const LAYOUT_LABEL: Record<DocLayout | SportLayout, string> = {
  "sol-blok": "Sol blok",
  merkez: "Merkez manşet",
  cerceve: "Altın çerçeve",
  bolunmus: "Bölünmüş",
  capraz: "Çapraz renkler",
  "dev-skor": "Dev skor",
  manset: "Manşet",
  takim: "Takım rengi",
};

export interface DocumentaryThumb {
  kind: "documentary";
  layout: DocLayout;
  hook: CoverHook;
  /** data: URL ya da bos (duz zemin) */
  background: string;
  language: CoverLanguage;
  channelName: string;
  /** Vurgu rengi (altin varsayilan) */
  accent?: string;
}

export interface SportsThumb {
  kind: "sports";
  layout: SportLayout;
  match: SportsMatch;
  hype: string;
  channelName: string;
  /** Macin adami / golcu fotografi (Wikimedia Commons, data: URL); kapakta kaynak satiri yok (Emre, 23.10.2026) */
  photo?: { src: string; side: Side; name: string; focusY?: number };
}

export type ThumbSpec = DocumentaryThumb | SportsThumb;

/** Sayfa ici olcum: [data-fit] ogesi kutusuna (data-w, data-h) sigana dek puntoyu kucultur. */
export const FIT_SCRIPT = `(() => {
  for (const el of document.querySelectorAll('[data-fit]')) {
    const w = Number(el.dataset.w), h = Number(el.dataset.h);
    let size = parseFloat(getComputedStyle(el).fontSize);
    const min = Number(el.dataset.min || 18);
    for (let i = 0; i < 80; i++) {
      const lines = el.querySelectorAll('.ln');
      let widest = 0;
      lines.forEach((l) => { widest = Math.max(widest, l.scrollWidth); });
      const tall = el.scrollHeight;
      if ((widest <= w && tall <= h) || size <= min) break;
      size = Math.max(min, size * 0.96);
      el.style.fontSize = size + 'px';
    }
  }
  return true;
})()`;

function baseCss(ctx: ThumbRenderContext): string {
  return `${ctx.fontCss}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${THUMB_WIDTH}px;height:${THUMB_HEIGHT}px;overflow:hidden;background:#05060A}
body{-webkit-font-smoothing:antialiased;font-kerning:normal;color:#fff;font-family:${ctx.fonts.ui}}
.stage{position:absolute;inset:0;overflow:hidden}
.abs{position:absolute}
.bg{position:absolute;inset:0;background-size:cover;background-position:center}
.ln{display:block;white-space:nowrap}
.d{display:inline-block}
.cond{font-family:${ctx.fonts.condensed};font-weight:700;font-synthesis:none;letter-spacing:.005em}
.heavy{font-family:${ctx.fonts.heavy};font-weight:900;font-synthesis:none;letter-spacing:-.01em}
.ui{font-family:${ctx.fonts.ui};font-weight:700;letter-spacing:.14em;text-transform:none}
.stroke{-webkit-text-stroke:var(--sw,8px) #000;paint-order:stroke fill}
.shadow{text-shadow:0 .05em 0 rgba(0,0,0,.55),0 .08em .22em rgba(0,0,0,.65)}
.noise{position:absolute;inset:0;opacity:.07;mix-blend-mode:overlay;background-image:url("data:image/svg+xml;utf8,${encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.6 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>"
  )}")}
`;
}

/** Satirlari .ln span'larina sarar; vurgu kelimesi (varsa) .hl alir. */
function linesHtml(lines: string[], highlight?: string): string {
  return lines
    .map((line) => {
      const inner = line
        .split(" ")
        .map((w) => (highlight && w === highlight ? `<span class="hl">${esc(w)}</span>` : esc(w)))
        .join(" ");
      return `<span class="ln">${inner}</span>`;
    })
    .join("");
}

function fitBlock(opts: {
  text: string;
  role: FontRole;
  width: number;
  height: number;
  maxLines?: number;
  maxSize?: number;
  lineHeight?: number;
  cls: string;
  style: string;
  highlight?: string;
  /** true: akista (flex sutun icinde), yoksa mutlak konum */
  flow?: boolean;
}): string {
  const lh = opts.lineHeight ?? 0.92;
  const layout = layoutText(opts.text, { width: opts.width, height: opts.height, maxLines: opts.maxLines, role: opts.role, maxSize: opts.maxSize, lineHeight: lh });
  return `<div class="${opts.flow ? "" : "abs "}${opts.cls}" data-fit data-w="${opts.width}" data-h="${opts.height}" style="${opts.style};width:${opts.width}px;font-size:${layout.fontSize}px;line-height:${lh}">${linesHtml(
    layout.lines,
    opts.highlight
  )}</div>`;
}

function longestWord(text: string): string {
  return text.split(" ").reduce((a, b) => (b.length > a.length ? b : a), "");
}

function page(ctx: ThumbRenderContext, css: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss(ctx)}${css}</style></head><body><div class="stage">${body}</div></body></html>`;
}

function bgLayer(src: string, extra = ""): string {
  if (!src) return `<div class="bg" style="background:radial-gradient(ellipse at 60% 40%,#3a2a14,#0b0805 70%)"></div>`;
  return `<div class="bg" style="background-image:url('${src.replace(/'/g, "%27")}');${extra}"></div>`;
}

function renderDocumentary(spec: DocumentaryThumb, ctx: ThumbRenderContext): string {
  const accent = safeColor(spec.accent, "#FFC53D");
  const main = coverUpper(normalizeCoverText(spec.hook.main), spec.language);
  const sub = coverUpper(normalizeCoverText(spec.hook.sub, 10), spec.language);
  const brand = esc(coverUpper(spec.channelName, spec.language));
  const vars = `--accent:${accent};--accent-ink:${inkOn(accent)}`;
  const brandTag = spec.channelName
    ? `<div class="abs ui brand" style="left:56px;top:40px;font-size:20px;color:rgba(255,255,255,.86)"><span style="color:${accent}">●</span> ${brand}</div>`
    : "";

  switch (spec.layout) {
    case "sol-blok": {
      const css = `.hl{color:var(--accent)}`;
      return page(
        ctx,
        css,
        `<div style="${vars}">${bgLayer(spec.background, "transform:scale(1.04);background-position:65% center")}
        <div class="abs" style="inset:0;background:linear-gradient(90deg,rgba(6,4,2,.94) 0%,rgba(6,4,2,.78) 34%,rgba(6,4,2,.15) 66%,rgba(0,0,0,0) 100%),linear-gradient(0deg,rgba(0,0,0,.55),transparent 40%)"></div>
        <div class="noise"></div>
        ${brandTag}
        <div class="abs" style="left:56px;top:96px;bottom:70px;width:700px;display:flex;flex-direction:column;justify-content:center;gap:18px">
        ${sub ? `<div class="ui" style="font-size:30px;color:var(--accent);display:flex;align-items:center;gap:16px"><span style="display:inline-block;flex:none;width:56px;height:5px;background:var(--accent)"></span><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(sub)}</span></div>` : ""}
        ${fitBlock({ text: main, role: "condensed", width: 660, height: 380, maxLines: 3, maxSize: 260, cls: "cond shadow stroke", style: "--sw:10px;color:#fff", flow: true })}
        <div style="width:200px;height:8px;background:var(--accent);box-shadow:0 4px 18px rgba(0,0,0,.5);margin-top:6px"></div>
        </div>
        </div>`
      );
    }
    case "merkez": {
      return page(
        ctx,
        `.gold{color:var(--accent)}`,
        `<div style="${vars}">${bgLayer(spec.background, "filter:saturate(1.15) contrast(1.05)")}
        <div class="abs" style="inset:0;background:radial-gradient(ellipse 75% 70% at 50% 60%,rgba(0,0,0,0) 30%,rgba(0,0,0,.7) 100%),linear-gradient(180deg,rgba(0,0,0,.72) 0%,rgba(0,0,0,.25) 48%,rgba(0,0,0,0) 70%)"></div>
        ${fitBlock({ text: main, role: "heavy", width: 1140, height: 300, maxLines: 2, maxSize: 230, lineHeight: 0.98, cls: "heavy gold stroke shadow", style: "left:70px;top:44px;text-align:center;--sw:12px" })}
        ${sub ? `<div class="abs" style="left:0;right:0;top:372px;display:flex;justify-content:center"><div class="ui" style="background:rgba(0,0,0,.78);border-top:3px solid var(--accent);border-bottom:3px solid var(--accent);padding:10px 34px;font-size:34px;color:#fff;white-space:nowrap;max-width:1000px;overflow:hidden;text-overflow:ellipsis">${esc(sub)}</div></div>` : ""}
        </div>`
      );
    }
    case "cerceve": {
      const hl = longestWord(main);
      return page(
        ctx,
        `.hl{color:var(--accent)}`,
        `<div style="${vars}">${bgLayer(spec.background, "transform:scale(1.08);background-position:center 35%")}
        <div class="abs" style="inset:0;background:linear-gradient(0deg,rgba(0,0,0,.88) 0%,rgba(0,0,0,.45) 42%,rgba(0,0,0,0) 65%),radial-gradient(ellipse at 50% 40%,transparent 50%,rgba(0,0,0,.55))"></div>
        <div class="abs" style="inset:20px;border:4px solid var(--accent);border-radius:6px;box-shadow:inset 0 0 0 2px rgba(0,0,0,.5),0 0 0 2px rgba(0,0,0,.4)"></div>
        ${sub ? `<div class="abs ui" style="left:66px;top:376px;font-size:28px;color:#fff;max-width:860px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 2px 8px #000">${esc(sub)}</div>` : ""}
        ${fitBlock({ text: main, role: "condensed", width: 880, height: 230, maxLines: 2, maxSize: 210, cls: "cond stroke shadow", style: "left:60px;top:418px;--sw:9px;color:#fff", highlight: main.includes(" ") ? hl : undefined })}
        </div>`
      );
    }
    case "bolunmus":
    default: {
      return page(
        ctx,
        `.hl{color:var(--accent)}`,
        `<div style="${vars}">
        <div class="abs" style="inset:0;background:linear-gradient(135deg,#17110a 0%,#0a0806 100%)"></div>
        <div class="abs" style="left:470px;top:0;right:0;bottom:0;clip-path:polygon(14% 0,100% 0,100% 100%,0 100%);overflow:hidden">${bgLayer(spec.background, "filter:saturate(1.1)")}
          <div class="abs" style="inset:0;background:linear-gradient(90deg,rgba(0,0,0,.45),transparent 35%)"></div></div>
        <div class="abs" style="left:470px;top:0;bottom:0;width:120px;clip-path:polygon(98% 0,100% 0,2% 100%,0 100%);background:var(--accent);transform:translateX(-4px)"></div>
        <div class="noise"></div>
        ${brandTag}
        <div class="abs" style="left:56px;top:96px;bottom:70px;width:440px;display:flex;flex-direction:column;justify-content:center;gap:22px">
        ${
          main.includes(" ")
            ? fitBlock({ text: main, role: "heavy", width: 430, height: 400, maxLines: 4, maxSize: 150, lineHeight: 1, cls: "heavy shadow", style: "color:#fff", highlight: longestWord(main), flow: true })
            : fitBlock({ text: main, role: "condensed", width: 430, height: 300, maxLines: 1, maxSize: 240, cls: "cond shadow", style: "color:#fff", flow: true })
        }
        <div style="width:120px;height:6px;background:var(--accent)"></div>
        ${sub ? `<div class="ui" style="font-size:26px;color:var(--accent);line-height:1.3">${esc(sub)}</div>` : ""}
        </div>
        </div>`
      );
    }
  }
}

function rgbOf(hexColor: string): [number, number, number] {
  const h = hexColor.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0) as [number, number, number];
}

/** Iki renk arasindaki fark (0-441, RGB oklid). */
export function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = rgbOf(a);
  const [r2, g2, b2] = rgbOf(b);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

/**
 * Yan yana gosterilecek takim renkleri: iki birincil renk birbirine cok yakinsa (Lille kirmizi / GS bordo)
 * deplasman takimi ikinci rengine (GS sari) gecer; o da yakinsa notr lacivert.
 */
export function matchupColors(match: SportsMatch): { home: string; away: string } {
  const home = match.home.primary;
  const MIN = 110;
  if (colorDistance(home, match.away.primary) >= MIN) return { home, away: match.away.primary };
  if (colorDistance(home, match.away.secondary) >= MIN) return { home, away: match.away.secondary };
  return { home, away: colorDistance(home, "#1B2A4A") >= MIN ? "#1B2A4A" : "#F4F6FA" };
}

function teamVars(match: SportsMatch): string {
  const h = match.home;
  const a = match.away;
  const accent = safeColor(match.brand.accent, "#F5B700");
  const shown = matchupColors(match);
  const vis = (c: string, team: SportsTeam) => (luminance(c) > 0.05 ? c : visibleTeamColor(team));
  return [
    `--home:${shown.home}`,
    `--home-ink:${inkOn(shown.home)}`,
    `--home-vis:${vis(shown.home, h)}`,
    `--home-own:${h.primary}`,
    `--home-own-ink:${inkOn(h.primary)}`,
    `--home2:${h.secondary}`,
    `--away:${shown.away}`,
    `--away-ink:${inkOn(shown.away)}`,
    `--away-vis:${vis(shown.away, a)}`,
    `--away-own:${a.primary}`,
    `--away-own-ink:${inkOn(a.primary)}`,
    `--away2:${a.secondary}`,
    `--accent:${accent}`,
    `--accent-ink:${inkOn(accent)}`,
  ].join(";");
}

/** Skor: rakamlar + ortada kontur almis kisa cubuk (tire yerine; kalin yazi tipinde kutu gibi gorunmesin). */
function scoreSpans(match: SportsMatch, colored: boolean): string {
  const bar = `<span class="d" style="width:.32em;height:.11em;background:#fff;outline:.035em solid #000;vertical-align:.3em;margin:0 .16em;box-shadow:0 .03em 0 rgba(0,0,0,.5)"></span>`;
  const digit = (n: number, side: Side) => `<span class="d" style="color:${colored ? `var(--${side}-vis)` : "#fff"}">${n}</span>`;
  return `<span class="ln">${digit(match.score.home, "home")}${bar}${digit(match.score.away, "away")}</span>`;
}

/*
 * Spor kapaklari (Emre, 23.10.2026: "yapay ve dandik, daha modern ve ilgi cekici"): mac onu kartlariyla ayni gazete dili.
 * Duz takim renkleri, kagit serit, Impact rakam/manset, duoton oyuncu fotografi (varsa); stadyum isigi, kontur+golge, parilti YOK.
 * 320 px'te okunsun: skor + en cok 4-5 kelime heyecan cumlesi.
 */
const TH_HEAD = `Impact,"Haettenschweiler","Arial Narrow Bold",sans-serif`;
const TH_PAPER = "#ECE6DA";
const TH_INK = "#151413";

function thGrain(dark: boolean): string {
  const c = dark ? "1 0 0 0 0  0 1 0 0 0  0 0 1 0 0" : "0 0 0 0 .08  0 0 0 0 .07  0 0 0 0 .05";
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='${c}  0 0 0 .6 0'/></filter><rect width='100%' height='100%' filter='url(#g)'/></svg>`;
  return `<div class="abs" style="inset:0;z-index:30;pointer-events:none;background-image:url(&quot;data:image/svg+xml;utf8,${encodeURIComponent(svg)}&quot;);mix-blend-mode:${dark ? "screen" : "multiply"};opacity:${dark ? 0.08 : 0.4}"></div>`;
}

/** Yirtik kenarli serit (clip-path). */
function thTorn(seed: number): string {
  let x = seed % 2147483647 || 7;
  const r = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const top: string[] = [];
  const bot: string[] = [];
  for (let i = 0; i <= 40; i++) top.push(`${(i * 2.5).toFixed(1)}% ${(r() * 7).toFixed(1)}%`);
  for (let i = 40; i >= 0; i--) bot.push(`${(i * 2.5).toFixed(1)}% ${(100 - r() * 7).toFixed(1)}%`);
  return `polygon(${[...top, ...bot].join(",")})`;
}

function thPhoto(photo: SportsThumb["photo"], css: string): string {
  if (!photo || !/^data:image\/(png|jpe?g|webp);base64,/.test(photo.src)) return "";
  return `<div class="abs" style="${css};overflow:hidden;background:var(--${photo.side}-tint);isolation:isolate">
    <img src="${photo.src}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% ${photo.focusY ?? 14}%;filter:grayscale(1) contrast(1.35) brightness(1.08);mix-blend-mode:multiply"></div>`;
}

function renderSports(spec: SportsThumb, ctx: ThumbRenderContext): string {
  const m = spec.match;
  const vars = teamVars(m);
  const hype = coverUpper(normalizeCoverText(spec.hype, 6), "tr");
  const home = teamUpper(m.home);
  const away = teamUpper(m.away);
  const score = `${m.score.home}–${m.score.away}`;
  const comp = esc(coverUpper(m.competition, "tr"));
  const brandName = esc(coverUpper(spec.channelName || m.brand.name || "", "tr"));
  const seed = [...`${home}${away}${score}`].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const tint = (t: SportsTeam) => (luminance(t.primary) >= 0.06 ? t.primary : t.secondary);
  const on = (t: SportsTeam) => {
    const [x, y] = [luminance(t.secondary), luminance(t.primary)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05) >= 2.6 ? t.secondary : inkOn(t.primary);
  };
  const base = `${vars};--home-tint:${tint(m.home)};--away-tint:${tint(m.away)};--home-on:${on(m.home)};--away-on:${on(m.away)};--hp:${m.home.primary};--ap:${m.away.primary}`;
  const css = `.hd{font-family:${TH_HEAD};text-transform:uppercase;line-height:.9;letter-spacing:.004em}
.brand{position:absolute;left:44px;top:30px;z-index:20;font-family:${ctx.fonts.ui};font-weight:700;font-size:22px;letter-spacing:.06em;padding:5px 12px 3px;background:${TH_INK};color:${TH_PAPER}}
.mono{font-family:Consolas,"Courier New",monospace}`;
  const brand = brandName ? `<div class="brand">${brandName}</div>` : "";
  const winner: Side = m.score.home > m.score.away ? "home" : m.score.home < m.score.away ? "away" : m.focus;
  const withPhoto = !!spec.photo;

  switch (spec.layout) {
    case "capraz": {
      // Iki takim bandi + kagit seritte skor ve manset (+ varsa yildiz fotografi sagda)
      const ph = thPhoto(spec.photo, "right:0;top:0;bottom:0;width:470px;clip-path:polygon(14% 0,100% 0,100% 100%,0 100%);z-index:2");
      return page(
        ctx,
        css,
        `<div style="${base}">
        <div class="abs" style="left:0;right:0;top:0;height:50%;background:var(--hp)"></div>
        <div class="abs" style="left:0;right:0;bottom:0;height:50%;background:var(--ap)"></div>
        ${ph}
        ${brand}
        ${fitBlock({ text: home, role: "condensed", width: withPhoto ? 760 : 1180, height: 170, maxLines: 1, maxSize: 170, cls: "hd", style: "left:44px;top:84px;color:var(--home-on);z-index:3" })}
        ${fitBlock({ text: away, role: "condensed", width: withPhoto ? 700 : 1000, height: 170, maxLines: 1, maxSize: 170, cls: "hd", style: `left:${withPhoto ? 84 : 230}px;top:486px;color:var(--away-on);z-index:3` })}
        <div class="abs" style="left:-20px;${withPhoto ? "width:860px" : "right:-20px"};top:262px;height:200px;background:${TH_PAPER};color:${TH_INK};transform:rotate(-2deg);clip-path:${thTorn(seed)};display:flex;align-items:center;gap:34px;padding:0 70px;z-index:10">
          <span class="hd" style="font-size:170px;line-height:1;white-space:nowrap">${esc(score)}</span>
          <span class="hd" style="font-size:54px;line-height:.95;max-width:560px">${esc(hype)}</span></div>
        ${thGrain(true)}
        </div>`
      );
    }
    case "dev-skor": {
      // Kagit zemin, dev skor kayik baskiyla, ustte manset
      return page(
        ctx,
        css,
        `<div style="${base};background:${TH_PAPER};position:absolute;inset:0">
        ${brand}
        ${fitBlock({ text: hype, role: "heavy", width: 1190, height: 150, maxLines: 2, maxSize: 96, lineHeight: 0.92, cls: "hd", style: `left:44px;top:82px;color:${TH_INK}` })}
        <div class="abs hd" style="left:30px;top:250px;font-size:400px;line-height:.82;color:${TH_INK};text-shadow:14px 10px 0 var(--${winner}-tint);white-space:nowrap">${esc(score)}</div>
        <div class="abs" style="right:44px;top:300px;display:flex;flex-direction:column;align-items:flex-end;gap:16px">
          <span class="hd" style="background:var(--hp);color:var(--home-on);font-size:64px;padding:10px 20px 4px">${esc(home)}</span>
          <span class="hd" style="background:var(--ap);color:var(--away-on);font-size:64px;padding:10px 20px 4px">${esc(away)}</span>
          ${comp ? `<span class="mono" style="font-size:22px;color:${TH_INK};margin-top:6px">${comp}</span>` : ""}</div>
        ${thGrain(false)}
        </div>`
      );
    }
    case "manset": {
      // Yildiz fotografi solda (yoksa kazanan rengi), manset sagda murekkep zeminde, skor etiketi
      const ph = withPhoto ? thPhoto(spec.photo, "left:0;top:0;bottom:0;width:560px") : `<div class="abs" style="left:0;top:0;bottom:0;width:560px;background:var(--${winner}-tint)"></div>`;
      return page(
        ctx,
        css,
        `<div style="${base};background:${TH_INK};position:absolute;inset:0">
        ${ph}
        ${brand}
        ${fitBlock({ text: hype, role: "condensed", width: 640, height: 400, maxLines: 3, maxSize: 170, lineHeight: 0.9, cls: "hd", style: `left:600px;top:70px;color:${TH_PAPER}` })}
        <div class="abs" style="left:600px;top:500px;display:flex;align-items:stretch;height:96px">
          <div class="hd" style="background:var(--hp);color:var(--home-on);font-size:56px;padding:0 20px;display:flex;align-items:center">${esc(home)}</div>
          <div class="hd" style="background:${TH_PAPER};color:${TH_INK};font-size:70px;padding:0 22px;display:flex;align-items:center">${esc(score)}</div>
          <div class="hd" style="background:var(--ap);color:var(--away-on);font-size:56px;padding:0 20px;display:flex;align-items:center">${esc(away)}</div></div>
        ${comp ? `<div class="abs mono" style="left:600px;top:620px;font-size:22px;color:rgba(236,230,218,.75)">${comp}</div>` : ""}
        ${thGrain(true)}
        </div>`
      );
    }
    case "takim":
    default: {
      // Kazanan takim rengi tam zemin, takim adi dev, skor damgasi, manset kagit seritte
      const team = teamOf(m, winner);
      const own = withPhoto && spec.photo?.side === winner;
      return page(
        ctx,
        css,
        `<div style="${base};background:${team.primary};position:absolute;inset:0">
        ${own ? thPhoto(spec.photo, "right:0;top:0;bottom:0;width:520px;clip-path:polygon(12% 0,100% 0,100% 100%,0 100%)") : ""}
        ${brand}
        ${fitBlock({ text: teamUpper(team), role: "condensed", width: own ? 700 : 1180, height: 260, maxLines: 2, maxSize: 230, cls: "hd", style: `left:44px;top:90px;color:var(--${winner}-on)` })}
        <div class="abs hd" style="left:48px;top:356px;font-size:120px;line-height:1;padding:8px 26px 0;border:7px solid var(--${winner}-on);color:var(--${winner}-on);transform:rotate(-3deg)">${esc(score)}</div>
        <div class="abs" style="left:-20px;right:${own ? "480px" : "-20px"};top:540px;height:130px;background:${TH_PAPER};color:${TH_INK};clip-path:${thTorn(seed + 3)};transform:rotate(-1.2deg);display:flex;align-items:center;padding:0 64px;z-index:10">
          <span class="hd" style="font-size:76px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(hype)}</span></div>
        ${thGrain(true)}
        </div>`
      );
    }
  }
}

export function renderThumbnailHtml(spec: ThumbSpec, ctx: ThumbRenderContext): string {
  return spec.kind === "sports" ? renderSports(spec, ctx) : renderDocumentary(spec, ctx);
}
