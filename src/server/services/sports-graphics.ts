import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright";
import { renderCardHtml, CARD_LABELS } from "@/lib/sports-cards";
import { planSportsScenes, sectionCards, VERTICAL_KINDS, type SportsCardSpec } from "@/lib/sports-script";
import type { SportsMatch } from "@/lib/sports-match";

/**
 * Spor grafiklerini PNG'ye cevirir. Kendi basina headless bir Chrome/Chromium acar;
 * Flow tarayicisina (src/server/automation/browser.ts) dokunmaz.
 */

export const LANDSCAPE = { width: 2560, height: 1440 };
export const PORTRAIT = { width: 1080, height: 1920 };

let fontCssCache: string | null = null;

/** Windows Bahnschrift (Turkce karakterli, yayin gorunumlu, degisken genislik) gomulu; yoksa sistem yazi tipi. */
export function sportsFontCss(): string {
  if (fontCssCache !== null) return fontCssCache;
  const candidates = [
    path.join(process.env.WINDIR || "C:\\Windows", "Fonts", "bahnschrift.ttf"),
  ];
  for (const file of candidates) {
    try {
      const b64 = fs.readFileSync(file).toString("base64");
      fontCssCache = `@font-face{font-family:"TVS Sans";src:url(data:font/ttf;base64,${b64}) format("truetype");font-weight:300 700;font-stretch:75% 100%;}`;
      return fontCssCache;
    } catch {
      /* sonraki aday */
    }
  }
  fontCssCache = "";
  return fontCssCache;
}

async function launch(): Promise<Browser> {
  const { chromium } = await import("playwright");
  try {
    return await chromium.launch({ channel: "chrome", headless: true });
  } catch {
    return chromium.launch({ headless: true });
  }
}

let busy = false;

export class SportsRenderBusyError extends Error {
  constructor() {
    super("Spor grafikleri zaten üretiliyor, bitince tekrar dene");
    this.name = "AutomationBusyError";
  }
}

export interface RenderJob {
  spec: SportsCardSpec;
  /** Cikis dosya adi (uzantili) */
  fileName: string;
  vertical?: boolean;
}

export interface RenderedCard {
  fileName: string;
  kind: SportsCardSpec["kind"];
  label: string;
  vertical: boolean;
  buffer: Buffer;
}

export async function renderSportsCards(match: SportsMatch, jobs: RenderJob[]): Promise<RenderedCard[]> {
  if (busy) throw new SportsRenderBusyError();
  busy = true;
  const fontCss = sportsFontCss();
  let browser: Browser | null = null;
  try {
    browser = await launch();
    const out: RenderedCard[] = [];
    const pages = {
      h: await browser.newPage({ viewport: LANDSCAPE, deviceScaleFactor: 1 }),
      v: await browser.newPage({ viewport: PORTRAIT, deviceScaleFactor: 1 }),
    };
    for (const job of jobs) {
      const size = job.vertical ? PORTRAIT : LANDSCAPE;
      const page = job.vertical ? pages.v : pages.h;
      await page.setContent(renderCardHtml(match, job.spec, { ...size, fontCss }), { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const buffer = await page.screenshot({ type: "png", clip: { x: 0, y: 0, ...size } });
      out.push({ fileName: job.fileName, kind: job.spec.kind, label: CARD_LABELS[job.spec.kind], vertical: !!job.vertical, buffer });
    }
    return out;
  } finally {
    busy = false;
    await browser?.close().catch(() => undefined);
  }
}

/** Hazir HTML sayfalarini PNG'ye cevirir (mac onu kartlari vb.; ayni kilit ve yazi tipi). */
export async function renderHtmlCards(jobs: Array<{ fileName: string; vertical?: boolean; html: (size: { width: number; height: number; fontCss: string }) => string }>): Promise<Array<{ fileName: string; vertical: boolean; buffer: Buffer }>> {
  if (busy) throw new SportsRenderBusyError();
  busy = true;
  const fontCss = sportsFontCss();
  let browser: Browser | null = null;
  try {
    browser = await launch();
    const pages = {
      h: await browser.newPage({ viewport: LANDSCAPE, deviceScaleFactor: 1 }),
      v: await browser.newPage({ viewport: PORTRAIT, deviceScaleFactor: 1 }),
    };
    const out: Array<{ fileName: string; vertical: boolean; buffer: Buffer }> = [];
    for (const job of jobs) {
      const size = job.vertical ? PORTRAIT : LANDSCAPE;
      const page = job.vertical ? pages.v : pages.h;
      await page.setContent(job.html({ ...size, fontCss }), { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready.then(() => true));
      out.push({ fileName: job.fileName, vertical: !!job.vertical, buffer: await page.screenshot({ type: "png", clip: { x: 0, y: 0, ...size } }) });
    }
    return out;
  } finally {
    busy = false;
    await browser?.close().catch(() => undefined);
  }
}

/** Sahne kartlari (S01.png ...) + bolum kartlari + dikey (Shorts) varyantlar. */
export function sportsRenderJobs(match: SportsMatch, options: { sections?: boolean; vertical?: boolean } = {}): RenderJob[] {
  const scenes = planSportsScenes(match);
  const jobs: RenderJob[] = scenes.flatMap((s) => s.cards.map((spec) => ({ spec, fileName: `${spec.file}.png` })));
  if (options.sections !== false) {
    for (const spec of sectionCards()) jobs.push({ spec, fileName: `${spec.file}.png` });
  }
  if (options.vertical !== false) {
    const seen = new Set<string>();
    for (const job of jobs.slice()) {
      const key = `${job.spec.kind}:${job.spec.moment?.minute ?? ""}`;
      if (!VERTICAL_KINDS.includes(job.spec.kind) || seen.has(key)) continue;
      seen.add(key);
      jobs.push({ spec: job.spec, fileName: `dikey-${job.spec.file}.png`, vertical: true });
    }
  }
  return jobs;
}

/** Kontrol icin tek PNG'de kucuk resimler (Playwright ile). */
export async function renderContactSheet(cards: { fileName: string; buffer: Buffer; vertical?: boolean }[]): Promise<Buffer> {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 2400, height: 800 }, deviceScaleFactor: 1 });
    const items = cards
      .map(
        (c) =>
          `<figure class="${c.vertical ? "v" : ""}"><img src="data:image/png;base64,${c.buffer.toString("base64")}"><figcaption>${c.fileName}</figcaption></figure>`
      )
      .join("");
    await page.setContent(
      `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#111;font:20px Segoe UI,Arial;color:#ddd;padding:20px}
      .g{display:flex;flex-wrap:wrap;gap:16px}figure{margin:0;width:576px}figure.v{width:182px}img{width:100%;display:block;border-radius:6px}
      figcaption{padding:6px 2px}</style></head><body><div class="g">${items}</div></body></html>`,
      { waitUntil: "load" }
    );
    return await page.screenshot({ type: "png", fullPage: true });
  } finally {
    await browser.close().catch(() => undefined);
  }
}
