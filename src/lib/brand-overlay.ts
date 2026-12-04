/**
 * Kanal kimligi: intro / outro karti, filigran ve bolum basligi kartlari.
 * Gorunum The Sunrise Lands Croesus kurgusundan (overlay.ass) alinmistir:
 * ekran hafif kararir, ustte kucuk "CHAPTER I", altinda buyuk bolum adi.
 */
import { formatAssTime } from "@/lib/subtitle-style";

export interface LongformBranding {
  intro: boolean;
  introSeconds: number;
  outro: boolean;
  outroSeconds: number;
  watermark: boolean;
  /** 0.1 - 1 */
  watermarkOpacity: number;
  chapterCards: boolean;
  /** Videoda 3 kez beliren "abone ol" karti (kanal marka/abone.png ya da dil varsayilani). Emre 22.10.2026: tum kanallarda acik. */
  subscribeReminder: boolean;
}

export const DEFAULT_BRANDING: LongformBranding = {
  intro: false,
  introSeconds: 5,
  outro: false,
  outroSeconds: 15,
  watermark: false,
  watermarkOpacity: 0.55,
  chapterCards: false,
  subscribeReminder: true,
};

/** Abone kartinin ekranda kaldigi sure (sn). */
export const SUBSCRIBE_REMINDER_SECONDS = 6;

/**
 * Abone kartinin baslangic anlari (final zaman cizelgesinde, sn): anlatimin ~%12'si (30-75 sn arasi), ortasi ve
 * bitisten 40 sn once. Kisa anlatimda (< 90 sn) yok; birbirine 45 sn'den yakin anlar atlanir.
 */
export function subscribeReminderTimes(introSeconds: number, voiceSeconds: number, seconds = SUBSCRIBE_REMINDER_SECONDS): number[] {
  if (!(voiceSeconds >= 90)) return [];
  const candidates = [
    Math.min(75, Math.max(30, voiceSeconds * 0.12)),
    voiceSeconds * 0.5,
    voiceSeconds - 40,
  ];
  const out: number[] = [];
  for (const c of candidates) {
    if (c < 0 || c + seconds > voiceSeconds) continue;
    if (out.length && c - out[out.length - 1] < 45) continue;
    out.push(Math.round((introSeconds + c) * 100) / 100);
  }
  return out;
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

export function parseBranding(raw: unknown): LongformBranding {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<LongformBranding>;
  return {
    intro: v.intro === true,
    introSeconds: clamp(v.introSeconds, 1, 20, DEFAULT_BRANDING.introSeconds),
    outro: v.outro === true,
    outroSeconds: clamp(v.outroSeconds, 3, 30, DEFAULT_BRANDING.outroSeconds),
    watermark: v.watermark === true,
    watermarkOpacity: clamp(v.watermarkOpacity, 0.1, 1, DEFAULT_BRANDING.watermarkOpacity),
    chapterCards: v.chapterCards === true,
    subscribeReminder: v.subscribeReminder !== false,
  };
}

export function brandingKey(b: LongformBranding): string {
  return [
    b.intro ? `i${b.introSeconds}` : "-",
    b.outro ? `o${b.outroSeconds}` : "-",
    b.watermark ? `w${b.watermarkOpacity}` : "-",
    b.chapterCards ? "c" : "-",
    // Eski anahtarlar 4 parcali kalsin diye "abone" kapaliyken parca eklenmez
    ...(b.subscribeReminder ? ["s"] : []),
  ].join("|");
}

export interface ChapterHeading {
  /** Ust satir: "CHAPTER I", "EPILOGUE" */
  label: string;
  /** Alt satir: "The Golden Touch" (yoksa bos) */
  title: string;
}

/**
 * Sahne basligi bolum acilisi mi?
 *   "Chapter I: The Golden Touch" → { label: "CHAPTER I", title: "The Golden Touch" }
 *   "Bölüm 2 - Kral" → { label: "BÖLÜM 2", title: "Kral" }
 *   "Epilogue: Gordion today" → { label: "EPILOGUE", title: "Gordion today" }
 */
/** Ingilizce kelime "EPILOGUE" kalir; Turkce kelime Turkce kurala gore buyur (GİRİŞ, BÖLÜM). */
function headingUpper(word: string): string {
  const lower = word.toLocaleLowerCase("tr-TR");
  if (lower === "bolum") return "BÖLÜM";
  if (lower === "kisim") return "KISIM";
  return /^(bölüm|kısım|giriş|sonsöz|son söz|prolog|epilog)$/.test(lower) || /[çğıöşü]/.test(lower)
    ? word.toLocaleUpperCase("tr-TR")
    : word.toUpperCase();
}

const BUILTIN_HEADING_WORDS = new Set(
  ["chapter", "part", "bölüm", "bolum", "kısım", "kisim", "prologue", "epilogue", "prolog", "epilog", "giriş", "sonsöz", "son söz"]
);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Kanal profilindeki bolum kelimeleri ("Chapter|Epilogue", "Bölüm|Son söz|Giriş") icin eslestirici.
 * Kelimeden sonra istege bagli numara (2, IV), sonra ayirac ve baslik gelir.
 */
function extraHeadingRe(words: string): RegExp | null {
  const list = words
    .split("|")
    .map((w) => w.trim())
    // Yerlesik kelimeler kendi kurallariyla taninir (The Sunrise Lands'in bugunku davranisi degismesin)
    .filter((w) => w && !BUILTIN_HEADING_WORDS.has(w.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ")))
    .sort((a, b) => b.length - a.length)
    .map((w) => escapeRe(w).replace(/\s+/g, "\\s+"));
  if (list.length === 0) return null;
  return new RegExp(`^(${list.join("|")})(?:\\s+([ivxlcdm]+|\\d{1,3}))?(?=$|[\\s:.\\-–—])\\s*[:.\\-–—]?\\s*(.*)$`, "iu");
}

/**
 * @param chapterWords kanal profilinin bolum kelimeleri; yerlesik kaliplara (Chapter/Bölüm/Epilogue/Giriş …) ek olarak denenir.
 */
export function parseChapterHeading(sceneTitle: string, chapterWords = ""): ChapterHeading | null {
  const t = sceneTitle.trim();
  const chapter = /^(chapter|part|bölüm|bolum|kısım|kisim)\s+([ivxlcdm]+|\d{1,3})\b\s*[:.\-–—]?\s*(.*)$/i.exec(t);
  if (chapter) {
    return { label: `${headingUpper(chapter[1])} ${chapter[2].toUpperCase()}`, title: chapter[3].trim() };
  }
  const bookend = /^(prologue|epilogue|prolog|epilog|giriş|sonsöz|son söz)(?=$|[\s:.\-–—])\s*[:.\-–—]?\s*(.*)$/i.exec(t);
  if (bookend) return { label: headingUpper(bookend[1].replace(/\s+/g, " ")), title: bookend[2].trim() };
  const extra = chapterWords.trim() ? extraHeadingRe(chapterWords)?.exec(t) : null;
  if (extra) {
    const word = headingUpper(extra[1].replace(/\s+/g, " "));
    return { label: extra[2] ? `${word} ${extra[2].toUpperCase()}` : word, title: extra[3].trim() };
  }
  return null;
}

export interface ChapterCard extends ChapterHeading {
  startSeconds: number;
}

function assEscape(text: string): string {
  return text.replace(/[{}\\]/g, "").replace(/\r?\n/g, " ");
}

/** Bolum kartlari icin ASS dosyasi (1920x1080 tabanli, cozunurluge gore olceklenir). */
export function buildChapterCardsAss(
  cards: ChapterCard[],
  options: { width: number; height: number; titleFont: string; holdSeconds?: number }
): string {
  const { width, height } = options;
  const k = height / 1080;
  const hold = options.holdSeconds ?? 3;
  const font = options.titleFont || "Georgia";
  const cx = Math.round(width / 2);
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: ChapNum,${font},${Math.round(40 * k)},&H006CBEEA,&H006CBEEA,&H00000000,&H00000000,0,0,0,0,100,100,${Math.round(12 * k)},0,1,0,${Math.max(1, Math.round(2 * k))},5,0,0,0,1`,
    `Style: ChapTitle,${font},${Math.round(92 * k)},&H00E8F0F4,&H00E8F0F4,&H00000000,&H00000000,0,0,0,0,100,100,${Math.round(6 * k)},0,1,0,${Math.max(1, Math.round(3 * k))},5,0,0,0,1`,
    "Style: Shade,Arial,10,&H00000000,&H00000000,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const events: string[] = [];
  for (const card of cards) {
    const s = Math.max(0, card.startSeconds);
    const end = formatAssTime(s + hold);
    const hasTitle = card.title.trim().length > 0;
    events.push(
      `Dialogue: 0,${formatAssTime(s)},${end},Shade,,0,0,0,,{\\fad(500,700)\\alpha&H60&\\p1}m 0 0 l ${width} 0 ${width} ${height} 0 ${height}{\\p0}`
    );
    events.push(
      `Dialogue: 1,${formatAssTime(s + 0.2)},${end},ChapNum,,0,0,0,,{\\fad(600,700)\\pos(${cx},${Math.round((hasTitle ? 470 : 540) * k)})}${assEscape(card.label)}`
    );
    if (hasTitle) {
      events.push(
        `Dialogue: 1,${formatAssTime(s + 0.45)},${end},ChapTitle,,0,0,0,,{\\fad(700,700)\\pos(${cx},${Math.round(560 * k)})}${assEscape(card.title)}`
      );
    }
  }
  return `﻿${[...header, ...events].join("\n")}\n`;
}

/**
 * TTF/OTF dosyasindan aile adini okur (name tablosu, nameID 1).
 * ASS stilinde font adi bu olmali; fontsdir ile birlikte libass bulur.
 */
export function readFontFamilyName(buf: Uint8Array): string | null {
  try {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const numTables = view.getUint16(4);
    let nameOffset = -1;
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + i * 16;
      const tag = String.fromCharCode(buf[rec], buf[rec + 1], buf[rec + 2], buf[rec + 3]);
      if (tag === "name") {
        nameOffset = view.getUint32(rec + 8);
        break;
      }
    }
    if (nameOffset < 0) return null;
    const count = view.getUint16(nameOffset + 2);
    const strings = nameOffset + view.getUint16(nameOffset + 4);
    let fallback: string | null = null;
    for (let i = 0; i < count; i++) {
      const r = nameOffset + 6 + i * 12;
      const platform = view.getUint16(r);
      const nameId = view.getUint16(r + 6);
      const length = view.getUint16(r + 8);
      const offset = view.getUint16(r + 10);
      if (nameId !== 1) continue;
      const start = strings + offset;
      if (platform === 3 || platform === 0) {
        let s = "";
        for (let j = 0; j + 1 < length; j += 2) s += String.fromCharCode(view.getUint16(start + j));
        if (s.trim()) return s.trim();
      } else if (platform === 1 && !fallback) {
        fallback = String.fromCharCode(...buf.subarray(start, start + length)).trim();
      }
    }
    return fallback;
  } catch {
    return null;
  }
}
