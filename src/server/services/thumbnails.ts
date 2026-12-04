import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright";
import { prisma } from "@/server/db";
import { HttpError } from "@/server/lib/api";
import { recordEvent } from "@/server/lib/logger";
import { manOfTheMatch, matchSchema, type SportsMatch } from "@/lib/sports-match";
import { photoFocusY } from "@/lib/player-photos";
import { findPlayerPhoto, photoDataUrl } from "@/server/services/player-photos";
import {
  DOC_LAYOUTS,
  FIT_SCRIPT,
  LAYOUT_LABEL,
  SPORT_LAYOUTS,
  THUMB_HEIGHT,
  THUMB_MAX_BYTES,
  THUMB_WIDTH,
  documentaryHooks,
  fontFaceCss,
  fontFromFileName,
  parseCoverText,
  renderThumbnailHtml,
  sportsHypeOptions,
  thumbnailFontStacks,
  type BundledFont,
  type CoverHook,
  type CoverLanguage,
  type ThumbRenderContext,
  type ThumbSpec,
} from "@/lib/thumbnail-design";
import { sportsFontCss } from "@/server/services/sports-graphics";
import { longformDirs } from "@/server/services/longform";
import { channelProfileForProject } from "@/server/services/channel-setup";

/**
 * Otomatik YouTube kapaklari: 1280x720 JPEG (< 2 MB), Playwright ile kendi headless Chrome'unda
 * (Flow tarayicisina dokunmaz). Adaylar output/publish/kapak-adaylar/, secilen output/publish/kapak.jpg.
 *
 * Yazi tipleri: <panel>/fonts/ icindeki .ttf/.otf/.woff2 dosyalari (Anton, Bebas Neue, Archivo Black ...) once;
 * yoksa Windows'taki Impact / Arial Black / Segoe UI Black / Bahnschrift. Internetten hicbir sey indirilmez.
 */

export const FONTS_DIR = path.join(process.cwd(), "fonts");
const CANDIDATE_DIR = "kapak-adaylar";
const MANIFEST = "adaylar.json";
const IMAGE_RE = /\.(png|jpe?g|webp)$/i;
const CANDIDATE_RE = /^kapak-\d{1,2}\.jpg$/;

export type ThumbKind = "documentary" | "sports";

export interface ThumbCandidate {
  file: string;
  path: string;
  label: string;
  mtimeMs: number;
}

export interface ThumbState {
  kind: ThumbKind;
  candidates: ThumbCandidate[];
  /** Belgesel: arka plan secilebilecek sahne gorselleri */
  images: Array<{ name: string; path: string }>;
  /** Onerilen yazilar ("ANA | kucuk satir" bicimi; ilki varsayilan) */
  suggestions: string[];
  /** fonts/ klasorunden yuklenen aileler (bossa sistem yazi tipleri) */
  fonts: string[];
  selected: string | null;
}

// ---------------------------------------------------------------------------
// Yazi tipleri

let fontCache: { key: string; css: string; fonts: BundledFont[] } | null = null;

export function loadBundledFonts(dir = FONTS_DIR): { css: string; fonts: BundledFont[] } {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isFile());
  } catch {
    names = [];
  }
  const key = names
    .map((n) => {
      try {
        return `${n}:${fs.statSync(path.join(dir, n)).mtimeMs}`;
      } catch {
        return n;
      }
    })
    .join("|");
  if (fontCache && fontCache.key === key) return fontCache;
  const faces: Array<BundledFont & { src: string }> = [];
  for (const name of names) {
    const font = fontFromFileName(name);
    if (!font) continue;
    try {
      const buf = fs.readFileSync(path.join(dir, name));
      if (buf.length > 8 * 1024 * 1024) continue;
      const mime = /\.woff2$/i.test(name) ? "font/woff2" : /\.woff$/i.test(name) ? "font/woff" : /\.otf$/i.test(name) ? "font/otf" : "font/ttf";
      faces.push({ ...font, src: `data:${mime};base64,${buf.toString("base64")}` });
    } catch {
      /* okunamayan dosya atlanir */
    }
  }
  fontCache = { key, css: fontFaceCss(faces), fonts: faces.map(({ src: _s, ...f }) => f) };
  return fontCache;
}

function renderContext(): ThumbRenderContext {
  const bundled = loadBundledFonts();
  return { fonts: thumbnailFontStacks(bundled.fonts), fontCss: `${sportsFontCss()}\n${bundled.css}` };
}

// ---------------------------------------------------------------------------
// Render

async function launch(): Promise<Browser> {
  const { chromium } = await import("playwright");
  try {
    return await chromium.launch({ channel: "chrome", headless: true });
  } catch {
    return chromium.launch({ headless: true });
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Ayni anda tek render (siraya girer). */
function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

/** Kapaklari JPEG olarak uretir (her biri 1280x720, 2 MB altinda). */
export function renderThumbnails(specs: ThumbSpec[]): Promise<Buffer[]> {
  return serialized(async () => {
    const ctx = renderContext();
    const browser = await launch();
    try {
      const page = await browser.newPage({ viewport: { width: THUMB_WIDTH, height: THUMB_HEIGHT }, deviceScaleFactor: 1 });
      const out: Buffer[] = [];
      for (const spec of specs) {
        await page.setContent(renderThumbnailHtml(spec, ctx), { waitUntil: "load" });
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await page.evaluate(FIT_SCRIPT);
        let buffer: Buffer | null = null;
        for (const quality of [92, 85, 76, 66, 55]) {
          buffer = await page.screenshot({ type: "jpeg", quality, clip: { x: 0, y: 0, width: THUMB_WIDTH, height: THUMB_HEIGHT } });
          if (buffer.length < THUMB_MAX_BYTES) break;
        }
        out.push(buffer!);
      }
      return out;
    } finally {
      await browser.close().catch(() => undefined);
    }
  });
}

function imageDataUrl(file: string): string {
  const ext = path.extname(file).toLowerCase();
  const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
}

// ---------------------------------------------------------------------------
// Proje verisi

async function projectOf(projectId: string) {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  if (project.templateType !== "longform") throw new HttpError(400, "Kapak üretimi yalnız görsel slayt (uzun form) projelerinde çalışır");
  return project;
}

function readMatch(slug: string): SportsMatch | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(longformDirs(slug).longform, "mac.json"), "utf8")) as { match?: unknown };
    const parsed = matchSchema.safeParse(raw.match);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Sahne gorselleri (my-images, yoksa stills); dogal sirada. */
function listSceneImages(slug: string): Array<{ name: string; path: string; size: number }> {
  const dirs = longformDirs(slug);
  for (const dir of [path.join(dirs.longform, "my-images"), dirs.stills]) {
    try {
      const files = fs
        .readdirSync(dir)
        .filter((n) => IMAGE_RE.test(n))
        .map((n) => ({ name: n, path: path.join(dir, n), size: fs.statSync(path.join(dir, n)).size }))
        .filter((f) => f.size > 0)
        .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
      if (files.length) return files;
    } catch {
      /* klasor yok */
    }
  }
  return [];
}

/**
 * Kapak icin guclu arka planlar: ilk sahnelerin ana gorselleri (S01, S02a ...), dosya boyutu buyuk olan
 * (ayrintili, 2K) once. Bir sahneden yalniz bir gorsel.
 */
export function pickBackgrounds(images: Array<{ name: string; size: number }>, count: number): string[] {
  const scene = (n: string) => /^S(\d{1,3})/i.exec(n)?.[1] ?? null;
  const early = images.filter((i) => {
    const s = scene(i.name);
    return s !== null && Number(s) <= 8;
  });
  const pool = (early.length ? early : images).slice().sort((a, b) => b.size - a.size);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const img of pool) {
    const key = scene(img.name) ?? img.name;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(img.name);
    if (out.length >= count) break;
  }
  for (const img of pool) {
    if (out.length >= count) break;
    if (!out.includes(img.name)) out.push(img.name);
  }
  return out;
}

async function projectContext(projectId: string) {
  const project = await projectOf(projectId);
  const channel = await channelProfileForProject(projectId);
  const match = readMatch(project.slug);
  const kind: ThumbKind = match || channel.profile.format === "match-review" ? "sports" : "documentary";
  return { project, channel, match, kind };
}

async function documentarySuggestions(projectId: string, channelName: string, fallbackTitle: string): Promise<CoverHook[]> {
  let titles: string[] = [];
  try {
    const { getPublishState } = await import("@/server/services/longform-publish");
    const state = await getPublishState(projectId);
    titles = [state.saved.title, ...state.saved.titles, ...state.draft.titles];
  } catch {
    titles = [];
  }
  if (!titles.filter(Boolean).length) titles = [fallbackTitle];
  return documentaryHooks(titles.filter(Boolean), channelName);
}

function candidateDir(slug: string): string {
  return path.join(longformDirs(slug).publish, CANDIDATE_DIR);
}

function readCandidates(slug: string): ThumbCandidate[] {
  const dir = candidateDir(slug);
  let manifest: { items?: Array<{ file: string; label: string }> } = {};
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), "utf8"));
  } catch {
    return [];
  }
  return (manifest.items ?? [])
    .filter((i) => CANDIDATE_RE.test(i.file) && fs.existsSync(path.join(dir, i.file)))
    .map((i) => ({ file: i.file, label: i.label, path: path.join(dir, i.file), mtimeMs: fs.statSync(path.join(dir, i.file)).mtimeMs }));
}

function selectedThumbnail(slug: string): string | null {
  const dir = longformDirs(slug).publish;
  return ["kapak.jpg", "kapak.png", "thumbnail.jpg", "thumbnail.png"].map((n) => path.join(dir, n)).find((p) => fs.existsSync(p)) ?? null;
}

export async function getThumbnailState(projectId: string): Promise<ThumbState> {
  const { project, channel, match, kind } = await projectContext(projectId);
  const images = kind === "documentary" ? listSceneImages(project.slug).slice(0, 80).map(({ name, path: p }) => ({ name, path: p })) : [];
  const suggestions =
    kind === "sports"
      ? match
        ? sportsHypeOptions(match)
        : []
      : (await documentarySuggestions(projectId, channel.channelName ?? "", project.title || project.name)).map((h) => (h.sub ? `${h.main} | ${h.sub}` : h.main));
  return {
    kind,
    candidates: readCandidates(project.slug),
    images,
    suggestions,
    fonts: Array.from(new Set(loadBundledFonts().fonts.map((f) => f.family))),
    selected: selectedThumbnail(project.slug),
  };
}

/**
 * Kapak icin yildiz fotografi (Emre, 23.10.2026: kapaklar "yapay"): macin adami, yoksa kazananin ilk golcusu.
 * Yalniz Wikimedia Commons ozgur lisansli (player-photos onbellegi); kapakta kaynak satiri yok. Bulunamazsa fotografsiz duzen.
 */
async function starPhoto(match: SportsMatch): Promise<NonNullable<Extract<ThumbSpec, { kind: "sports" }>["photo"]> | null> {
  const winner = match.score.home > match.score.away ? "home" : match.score.home < match.score.away ? "away" : match.focus;
  const motm = manOfTheMatch(match);
  const candidates: Array<{ name: string; side: "home" | "away" }> = [];
  if (motm?.name && motm.team) candidates.push({ name: motm.name, side: motm.team });
  for (const g of match.goals) if (g.team === winner && !g.ownGoal) candidates.push({ name: g.player, side: g.team });
  for (const c of candidates) {
    const found = await findPlayerPhoto(c.name, { team: match[c.side].name }).catch(() => null);
    if (found) return { src: photoDataUrl(found), side: c.side, name: c.name, focusY: Math.min(16, photoFocusY(found.width, found.height)) };
  }
  return null;
}

export interface GenerateThumbnailsInput {
  /** Kapak yazisi; belgeselde "ANA YAZI | kucuk satir" */
  text?: string;
  /** Belgesel: arka plan gorseli (sahne gorsellerinden biri) */
  imageName?: string;
  count?: number;
}

/** Aday kapaklari uretir (onceki adaylar silinir). */
export async function generateThumbnails(projectId: string, input: GenerateThumbnailsInput = {}): Promise<ThumbState> {
  const { project, channel, match, kind } = await projectContext(projectId);
  const count = Math.max(1, Math.min(8, Math.round(input.count ?? 4)));
  const channelName = channel.channelName ?? "";
  const specs: Array<{ spec: ThumbSpec; label: string }> = [];

  if (kind === "sports") {
    if (!match) throw new HttpError(400, "Maç verisi yok: önce Maç sekmesinde maç verisini kaydedin");
    const own = input.text?.trim();
    const hypes = own ? [own] : sportsHypeOptions(match).slice(0, 3);
    const photo = await starPhoto(match);
    for (let i = 0; i < count; i++) {
      const layout = SPORT_LAYOUTS[i % SPORT_LAYOUTS.length];
      const hype = hypes[i % hypes.length] ?? "";
      specs.push({ spec: { kind: "sports", layout, match, hype, channelName: channelName || match.brand.name, ...(photo ? { photo } : {}) }, label: LAYOUT_LABEL[layout] });
    }
  } else {
    const images = listSceneImages(project.slug);
    let backgrounds: string[];
    if (input.imageName) {
      const found = images.find((i) => i.name === path.basename(input.imageName!));
      if (!found) throw new HttpError(400, "Seçilen görsel bulunamadı");
      backgrounds = [found.name];
    } else {
      backgrounds = pickBackgrounds(images, count);
    }
    const own = input.text ? parseCoverText(input.text) : null;
    let hooks: CoverHook[] = own ? [own] : await documentarySuggestions(projectId, channelName, project.title || project.name);
    if (own && !own.sub) {
      // Kullanici yalniz ana yaziyi verdiyse kucuk satir otomatik kancadan
      const auto = await documentarySuggestions(projectId, channelName, project.title || project.name);
      const sub = auto.find((h) => h.main.toLowerCase() !== own.main.toLowerCase());
      hooks = [{ main: own.main, sub: sub ? sub.main : "" }];
    }
    if (!hooks.length) hooks = [{ main: project.title || project.name, sub: "" }];
    const language: CoverLanguage = channel.profile.language === "tr" ? "tr" : "en";
    const bgCache = new Map<string, string>();
    const bgOf = (name: string | undefined) => {
      if (!name) return "";
      if (!bgCache.has(name)) {
        const img = images.find((i) => i.name === name);
        bgCache.set(name, img ? imageDataUrl(img.path) : "");
      }
      return bgCache.get(name)!;
    };
    for (let i = 0; i < count; i++) {
      const layout = DOC_LAYOUTS[i % DOC_LAYOUTS.length];
      const hook = hooks[i % hooks.length];
      const bg = backgrounds.length ? backgrounds[i % backgrounds.length] : undefined;
      specs.push({
        spec: { kind: "documentary", layout, hook, background: bgOf(bg), language, channelName },
        label: `${LAYOUT_LABEL[layout]}${bg ? ` · ${bg.replace(IMAGE_RE, "")}` : ""}`,
      });
    }
  }

  const buffers = await renderThumbnails(specs.map((s) => s.spec));
  const dir = candidateDir(project.slug);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const items = buffers.map((buf, i) => {
    const file = `kapak-${i + 1}.jpg`;
    fs.writeFileSync(path.join(dir, file), buf);
    return { file, label: specs[i].label };
  });
  fs.writeFileSync(path.join(dir, MANIFEST), JSON.stringify({ createdAt: new Date().toISOString(), text: input.text ?? "", items }, null, 2), "utf8");
  await recordEvent({ projectId, step: "publish", message: `Kapak adayları üretildi: ${items.length}` });
  return getThumbnailState(projectId);
}

/** Adaylardan birini kapak yapar (output/publish/kapak.jpg). */
export async function selectThumbnail(projectId: string, file: string): Promise<ThumbState> {
  const project = await projectOf(projectId);
  const name = path.basename(file);
  if (!CANDIDATE_RE.test(name)) throw new HttpError(400, "Geçersiz kapak adayı");
  const src = path.join(candidateDir(project.slug), name);
  if (!fs.existsSync(src)) throw new HttpError(404, "Kapak adayı bulunamadı; yeniden üretin");
  if (fs.statSync(src).size >= THUMB_MAX_BYTES) throw new HttpError(400, "Kapak 2 MB sınırını aşıyor");
  const publish = longformDirs(project.slug).publish;
  for (const n of ["kapak.png", "thumbnail.jpg", "thumbnail.png"]) fs.rmSync(path.join(publish, n), { force: true });
  fs.copyFileSync(src, path.join(publish, "kapak.jpg"));
  return getThumbnailState(projectId);
}

/**
 * Otomatik hat icin: adaylari uretir ve ilkini kapak yapar. Kapak zaten varsa (overwrite=false) dokunmaz.
 * Donus: kapak dosyasinin yolu.
 */
export async function autoPickThumbnail(projectId: string, options: { overwrite?: boolean; text?: string } = {}): Promise<string> {
  const project = await projectOf(projectId);
  const existing = selectedThumbnail(project.slug);
  if (existing && !options.overwrite) return existing;
  const state = await generateThumbnails(projectId, { text: options.text, count: 4 });
  const first = state.candidates[0];
  if (!first) throw new Error("Kapak üretilemedi");
  const after = await selectThumbnail(projectId, first.file);
  return after.selected!;
}
