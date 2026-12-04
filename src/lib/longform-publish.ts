/**
 * Uzun form belgesel icin YouTube yayin paketi: baslik, aciklama (bolumler, kaynaklar, muzik atfi),
 * etiketler ve sabitlenecek yorum. Yapay zeka cagirmaz; senaryodan ve render bilgisinden kurulur.
 * Kullanici panelde duzenler; duzenlenmis alanlar korunur.
 */

export interface PublishChapter {
  /** Videodaki baslangic (sn) */
  seconds: number;
  /** "Chapter I: The Golden Touch" */
  label: string;
}

export interface LongformPublishInput {
  /** Senaryo (## [S01] sahne isaretli) */
  script: string;
  /** Proje adi / konu (senaryoda # baslik yoksa) */
  fallbackTitle: string;
  chapters: PublishChapter[];
  /** Ilk sahnenin basligi (0:00 satiri) */
  firstSceneTitle?: string;
  /** Kullanilan muzik parcalari (dosya adlari, uzantisiz) */
  musicTracks: string[];
  /** Fotograf atif blogu (yalniz CC BY / CC BY-SA olanlar, tek satir; longform/foto-kaynaklari.json'dan; bos olabilir) */
  photoCredits?: string;
  channelName: string;
  channelTagline?: string;
  /** Kanal profilinden gelen dil ve kaliplar; yoksa The Sunrise Lands (Ingilizce belgesel) */
  style?: Partial<PublishStyle>;
}

/** Aciklama kalibi: kanal profilinden (lib/channel-setup.ts channelPublishStyle). */
export interface PublishStyle {
  language: "en" | "tr";
  format: "documentary" | "match-review";
  chaptersHeading: string;
  sourcesHeading: string;
  /** Basliga eklenen ek; bos = "Konu | Kanal" */
  titleSuffix: string;
  disclaimer: string;
  /** Sabit hashtag'ler (bosluklu) */
  hashtags: string;
  /** Sabit etiketler (virgullu) */
  baseTags: string;
}

/** The Sunrise Lands'in bugunku kalibi (birebir). */
export const DEFAULT_PUBLISH_STYLE: PublishStyle = {
  language: "en",
  format: "documentary",
  chaptersHeading: "Chapters",
  sourcesHeading: "Sources",
  titleSuffix: "(Calm History)",
  disclaimer:
    "Where stories are uncertain or disputed, the narration says so. Illustrations are artistic reconstructions, not historical records.",
  hashtags: "#AncientHistory",
  baseTags: "ancient history, history documentary, calm history, history story, ancient anatolia",
}

export interface LongformPublishPackage {
  titles: string[];
  title: string;
  description: string;
  tags: string[];
  pinnedComment: string;
}

const STOP = new Set(
  "The A An And But Or Of In On At To For From With By As Is Was Were Be Been It Its He She His Her They Their This That These Those Which Who Whom What When Where Why How Not No Yes Only So Then There Here Some Most Much Many One Two Three Every Each Remember Today Next Inside Behind Across Far Near Out Into Over Under Until Even Still Just Also Than More Less If Whether King Queen Chapter God Greek Bölüm Giriş Ama Sonra Peki Sence Neden Çünkü Maç Maçın Bir Şimdi".split(
    " "
  )
);

export function formatChapterTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** "# The Golden King: Midas of Phrygia" */
export function scriptTitle(script: string): string | null {
  const m = /^\s*#\s+(?!#)(.+)$/m.exec(script || "");
  return m ? m[1].trim() : null;
}

interface SceneBlock {
  title: string;
  narration: string[];
}

function sceneBlocks(script: string): SceneBlock[] {
  const out: SceneBlock[] = [];
  let cur: SceneBlock | null = null;
  for (const raw of (script || "").split(/\r?\n/)) {
    const head = /^##\s+\[S\d+[a-z]?\]\s*(.*)$/i.exec(raw);
    if (head) {
      cur = { title: head[1].trim(), narration: [] };
      out.push(cur);
      continue;
    }
    if (/^##\s/.test(raw)) {
      cur = null;
      continue;
    }
    const line = raw.trim();
    if (!cur || !line || /^Kaynak\s*:/i.test(line)) continue;
    cur.narration.push(line.replace(/\[(Y|H)\]\s*/g, "").trim());
  }
  return out;
}

/** "## Kaynaklar" bolumundeki maddeler; yoksa sahnelerdeki "Kaynak:" satirlari. */
export function scriptSources(script: string): string[] {
  const lines = (script || "").split(/\r?\n/);
  const at = lines.findIndex((l) => /^##\s+(Kaynaklar|Sources|References)\b/i.test(l));
  if (at >= 0) {
    const list: string[] = [];
    for (let i = at + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) {
      const m = /^\s*[-*]\s+(.+)$/.exec(lines[i]);
      if (m) list.push(m[1].trim());
    }
    if (list.length) return list;
  }
  const seen = new Set<string>();
  for (const l of lines) {
    const m = /^\s*Kaynak\s*:\s*(.+)$/i.exec(l);
    if (!m) continue;
    for (const part of m[1].split(/;\s*/)) if (part.trim()) seen.add(part.trim());
  }
  return [...seen];
}

/** Senaryodaki ozel isimler (cumle basi olmayan buyuk harfli kelimeler), sikliga gore. */
export function scriptKeywords(script: string, limit = 14): string[] {
  const text = sceneBlocks(script)
    .map((b) => b.narration.join(" "))
    .join(" ");
  const counts = new Map<string, number>();
  // Cumle basindaki kelime ancak videonun basliginda da geciyorsa sayilir ("Midas laughed.").
  const titleWords = new Set((scriptTitle(script) || "").match(/[\p{L}]+/gu) || []);
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const words = sentence.match(/[\p{L}][\p{L}'’-]*/gu) || [];
    words.forEach((w, i) => {
      if (i === 0 && !titleWords.has(w)) return;
      if (!/^\p{Lu}/u.test(w) || STOP.has(w) || w.length < 3) return;
      const key = w.replace(/['’]s$/, "");
      counts.set(key, (counts.get(key) || 0) + 1);
    });
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([w]) => w);
}

/** "Hook: the tomb with no gold" → "The Tomb with No Gold" */
export function cleanSceneTitle(title: string, language: "en" | "tr" = "en"): string {
  const t = title.replace(/^(hook|intro|opening|giris|giriş|kanca)\s*[:\-–—]\s*/i, "").trim();
  // Turkcede basliklar cumle duzeninde kalir; yalniz ilk harf Turkce kurala gore buyur.
  if (language === "tr") return t.charAt(0).toLocaleUpperCase("tr-TR") + t.slice(1);
  const small = new Set(["a", "an", "the", "of", "and", "in", "on", "with", "to", "for", "at", "by"]);
  return t
    .split(/\s+/)
    .map((w, i) => (i > 0 && small.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

function firstSentences(lines: string[], maxChars: number): string {
  const text = lines.join(" ").replace(/\s+/g, " ").trim();
  const sentences = text.split(/(?<=[.!?])\s+/);
  let out = "";
  for (const s of sentences) {
    if ((out + " " + s).trim().length > maxChars && out) break;
    out = (out + " " + s).trim();
  }
  return out;
}

/** Etiketler: YouTube toplam 500 karakter siniri (virgullerle). */
export function clampTags(tags: string[], maxChars = 480): string[] {
  const out: string[] = [];
  let len = 0;
  const seen = new Set<string>();
  for (const raw of tags) {
    const t = raw.trim().replace(/[<>]/g, "");
    if (!t || seen.has(t.toLowerCase())) continue;
    const add = t.length + (out.length ? 1 : 0) + (t.includes(" ") ? 2 : 0);
    if (len + add > maxChars) break;
    seen.add(t.toLowerCase());
    out.push(t);
    len += add;
  }
  return out;
}

/**
 * Bolum etiketi: parseChapterHeading'in buyuk harfli etiketi ("CHAPTER I", "BÖLÜM 2", "SON SÖZ")
 * → "Chapter I", "Bölüm 2", "Son söz". Turkce harf varsa Turkce kurala gore kucultulur (GİRİŞ → Giriş).
 */
export function chapterLabel(heading: { label: string; title: string }): string {
  const label = heading.label;
  const turkish = /[ÇĞİÖŞÜçğıöşü]/.test(label);
  const lower = turkish ? label.slice(1).toLocaleLowerCase("tr-TR") : label.slice(1).toLowerCase();
  const cased = label.charAt(0) + lower;
  const numbered = /^(Chapter|Part|Bölüm|Bolum|Kısım|Kisim)\s+(.+)$/i.exec(cased);
  const pretty = numbered ? `${numbered[1]} ${numbered[2].toUpperCase()}` : cased;
  return heading.title ? `${pretty}: ${heading.title}` : pretty;
}

export function buildMusicCredit(tracks: string[], language: "en" | "tr" = "en"): string {
  if (tracks.length === 0) return "";
  const names = tracks.map((t) => `"${t}"`).join(", ");
  return [
    language === "tr" ? "Müzik:" : "Music:",
    `${names} by Kevin MacLeod (incompetech.com)`,
    "Licensed under Creative Commons: By Attribution 4.0 License",
    "http://creativecommons.org/licenses/by/4.0/",
  ].join("\n");
}

export function buildLongformPublishPackage(input: LongformPublishInput): LongformPublishPackage {
  const style: PublishStyle = { ...DEFAULT_PUBLISH_STYLE, ...(input.style ?? {}) };
  const tr = style.language === "tr";
  const lower = (s: string) => (tr ? s.toLocaleLowerCase("tr-TR") : s.toLowerCase());
  const blocks = sceneBlocks(input.script);
  const title = scriptTitle(input.script) || input.fallbackTitle;
  const subject = (/:\s*(.+)$/.exec(title)?.[1] || title).trim();
  const suffix = style.titleSuffix.trim();
  const titles = [title, `${subject} | ${input.channelName}${suffix ? ` ${suffix}` : ""}`].filter(
    (t, i, a) => t.length <= 100 && a.indexOf(t) === i
  );

  const hook = blocks[0] ? firstSentences(blocks[0].narration, 420) : "";
  const second = blocks[1] ? firstSentences(blocks[1].narration, 300) : "";
  const chapters = [...input.chapters].sort((a, b) => a.seconds - b.seconds).filter((c) => c.seconds >= 10);
  const firstChapter = cleanSceneTitle(input.firstSceneTitle || blocks[0]?.title || (tr ? "Giriş" : "Introduction"), style.language);
  const chapterLines =
    chapters.length >= 2
      ? [style.chaptersHeading, `0:00 ${firstChapter}`, ...chapters.map((c) => `${formatChapterTime(c.seconds)} ${c.label}`)]
      : [];
  const sources = scriptSources(input.script);
  const keywords = scriptKeywords(input.script);
  const fixedTags = style.hashtags.split(/\s+/).map((h) => h.trim()).filter((h) => /^#[\p{L}\p{N}_]+$/u.test(h));
  const hashtags = [...fixedTags, ...keywords.slice(0, 2).map((k) => `#${k.replace(/[^\p{L}\p{N}]/gu, "")}`)].filter(
    (h, i, a) => h.length > 1 && a.findIndex((x) => lower(x) === lower(h)) === i
  );

  const description = [
    hook,
    second,
    chapterLines.join("\n"),
    // Atif kurali (Emre, 28.10.2026): kartin/videonun uzerine atif cizilmez; aciklamaya yalniz ZORUNLU olanlar girer:
    // CC BY / CC BY-SA fotograflar (tek satir "Gorseller: Ad (CC BY 4.0) — Wikimedia Commons") + CC BY muzik. CC0 / kamu mali: atif yok.
    // Kaynak listesi ve "illustrasyon/yeniden canlandirma" uyarisi yine yok (23.10.2026).
    (input.photoCredits || "").trim(),
    buildMusicCredit(input.musicTracks, style.language),
    input.channelTagline || "",
    hashtags.join(" "),
  ]
    .filter((p) => p && p.trim())
    .join("\n\n")
    .slice(0, 4900);

  const tags = clampTags([
    ...keywords.map((k) => lower(k)),
    // Belgesel (Ingilizce) kanalda bugunku "king midas" etiketi korunur
    style.format === "documentary" && !tr && keywords[0] ? `king ${keywords[0].toLowerCase()}` : "",
    lower(subject),
    ...style.baseTags.split(",").map((t) => t.trim()),
  ]);

  const last = blocks[blocks.length - 1];
  const question = last?.narration.join(" ").split(/(?<=[.!?])\s+/).find((s) => s.includes("?"));
  return { titles, title: titles[0], description, tags, pinnedComment: question ? question.trim() : "" };
}
