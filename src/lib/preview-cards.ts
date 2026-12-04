import { z } from "zod";
import { esc, inkOn, upperName } from "@/lib/sports-cards";

/**
 * Mac ONU (onizleme) kartlari (Emre, 22.10.2026: GS–FB derbisi "kim kazanır, taktik"; sonraki derbilerde de kullanilir).
 * Maç sonu kartlariyla ayni gorsel dil (stadyum isigi, takim renkleri, kanal vurgusu). Saf HTML/CSS; veri onizleme.json'dan.
 * Telif: yazi, sayi, sekil, takim rengi; fotograf yalniz Wikimedia Commons ozgur lisansli (atif kartta YOK, 28.10.2026). Arma/logo cizilmez.
 */

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const team = z.object({ name: z.string(), short: z.string().default(""), primary: hex, secondary: hex });
const formRow = z.object({ date: z.string(), comp: z.string(), opp: z.string(), venue: z.enum(["İ", "D", "T"]), score: z.string(), res: z.enum(["G", "B", "M"]) });
const absence = z.object({ name: z.string(), status: z.enum(["yok", "şüpheli", "döndü", "belirsiz"]), note: z.string().default("") });
const sidePair = <T extends z.ZodTypeAny>(s: T) => z.object({ home: s, away: s });

export const previewSchema = z.object({
  home: team,
  away: team,
  competition: z.string(),
  round: z.string().default(""),
  date: z.string(),
  day: z.string().default(""),
  time: z.string().default(""),
  venue: z.string().default(""),
  referee: z.string().default(""),
  broadcast: z.string().default(""),
  headline: z.string().default("DERBİ"),
  kicker: z.string().default(""),
  brand: z.object({ name: z.string().default(""), accent: hex.default("#F5B700"), accent2: hex.default("#E63946") }).default({}),
  standings: z
    .array(z.object({ pos: z.number(), team: z.string(), played: z.number(), w: z.number(), d: z.number(), l: z.number(), gf: z.number(), ga: z.number(), pts: z.number() }))
    .default([]),
  form: sidePair(z.array(formRow).default([])),
  h2h: z.array(z.object({ date: z.string(), comp: z.string(), home: z.string(), away: z.string(), score: z.string(), note: z.string().default("") })).default([]),
  venueRecord: z.object({ title: z.string(), big: z.array(z.object({ value: z.string(), label: z.string() })).default([]), lines: z.array(z.string()).default([]) }).optional(),
  absences: sidePair(z.array(absence).default([])),
  lineups: sidePair(z.object({ title: z.string().default(""), rows: z.array(z.array(z.string())).default([]) })),
  tactics: sidePair(z.object({ plus: z.array(z.string()).default([]), minus: z.array(z.string()).default([]) })),
  scorers: sidePair(z.array(z.object({ name: z.string(), g: z.number(), a: z.number().default(0) })).default([])),
  duels: z
    .array(z.object({ title: z.string(), home: z.object({ name: z.string(), lines: z.array(z.string()).default([]) }), away: z.object({ name: z.string(), lines: z.array(z.string()).default([]) }) }))
    .default([]),
  verdict: z.object({ home: z.array(z.string()).default([]), away: z.array(z.string()).default([]), question: z.string().default("Sizce derbiyi kim kazanır?") }).default({}),
  outro: z.object({ title: z.string().default("SİZCE KİM KAZANIR?"), line: z.string().default("Skor tahmininizi yorumlara yazın!") }).default({}),
  /**
   * Sahne ici ek kartlar (Emre, 23.10.2026: "resim temalari daha ilgi cekici"): ayni sahnede ana karttan sonra doner (S03 → S03b, S03c).
   * take = dev puntoyla Emre'nin hukmu · hero = buyuk oyuncu fotografi + tek dev rakam · contrast = iki takim renginde iki rakam.
   */
  extras: z
    .array(
      z.object({
        file: z.string().regex(/^S\d{2}[b-z]$/),
        kind: z.enum(["take", "hero", "contrast"]),
        kicker: z.string().default(""),
        title: z.string().default(""),
        text: z.string().default(""),
        side: z.enum(["home", "away"]).optional(),
        player: z.string().optional(),
        big: z.string().default(""),
        label: z.string().default(""),
        left: z.object({ big: z.string(), label: z.string() }).optional(),
        right: z.object({ big: z.string(), label: z.string() }).optional(),
      })
    )
    .default([]),
  /** Senaryodaki yabanci isimlerin Turkce okunusu (ortak telaffuz sozlugune eklenir) */
  telaffuz: z.record(z.string()).default({}),
});
export type MatchPreview = z.infer<typeof previewSchema>;
export type PreviewSide = "home" | "away";

export interface PreviewPhoto {
  src: string;
  credit: string;
  focusY?: number;
}

export type PreviewCardKind = "cover" | "vs" | "standings" | "form" | "h2h" | "venue" | "absences" | "lineups" | "tactics" | "scorers" | "duel" | "verdict" | "outro" | "extra";

export interface PreviewCardSpec {
  kind: PreviewCardKind;
  /** duel karti icin preview.duels, extra icin preview.extras sirasi */
  index?: number;
  /** hero (extra) karti: oyuncu fotografi */
  photo?: PreviewPhoto | null;
  /** duel: [home, away] fotograflari */
  photos?: [PreviewPhoto | null, PreviewPhoto | null];
}

export interface PreviewRenderOptions {
  width: number;
  height: number;
  fontCss?: string;
}


// ---------------------------------------------------------------------------
// Tema: "maç günü gazetesi" (Emre, 23.10.2026: eski koyu degrade + cam kutu + VS kartlari "yapay zeka gibi, dandik").
// Arastirma: BVB kimligi (tek motif), Tifo fanzinleri, Sky MNF (tek dev istatistik, sola yasli manset).
// Kurallar: kagit (#ECE6DA) / murekkep (#151413) / tam takim rengi zemin; takim renkleri DUZ alan, degrade ve parilti yok;
// sola yasli dev manset (Impact), dar Bahnschrift govde, Consolas kunye; "VS" yok; kanal motifi tek kirik cizgi;
// doku tohumlu (ayni mac her uretimde ayni, iki mac birbirine benzemez). Fotograf atfi kartta YOK (Emre: "kaynak ekleme").

const PAPER = "#ECE6DA";
const INK = "#151413";
const INK2 = "#4A463F";
const INK3 = "#857F73";
const PON = "#EAE4D7";

function lum(hexColor: string): number {
  const h = hexColor.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

function hueOf(hex: string): { h: number; s: number } {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (!d) return { h: 0, s: 0 };
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: d / (1 - Math.abs(max + min - 1) || 1) };
}

/** Takim rengi zeminde yazi: ikinci renk okunuyorsa o (GS kirmizida sari, FB lacivertte sari), yoksa siyah/beyaz. */
function onTeam(t: MatchPreview["home"]): string {
  return contrast(t.secondary, t.primary) >= 2.6 ? t.secondary : inkOn(t.primary);
}

/** Fotograf tonu: koyu birincil renkte (lacivert) foto kaybolur, ikinci renk kullanilir. */
function photoTint(t: MatchPreview["home"]): string {
  return lum(t.primary) >= 0.06 ? t.primary : t.secondary;
}

/** Not kalemi rengi: iki takimin renklerinden tonca en uzak aday (kanal sarisi takim sarisiyla karismasin). */
function markColor(p: MatchPreview): string {
  const used = [p.home.primary, p.home.secondary, p.away.primary, p.away.secondary].map(hueOf).filter((c) => c.s > 0.25);
  const cands = ["#FF5A1F", "#1E9BFF", "#19B56B", "#E2187A"];
  let best = cands[0];
  let bestD = -1;
  for (const c of cands) {
    const h = hueOf(c).h;
    const d = Math.min(...used.map((u) => Math.min(Math.abs(u.h - h), 360 - Math.abs(u.h - h))), 360);
    if (d > bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** "120u" → calc(120px*var(--s)): kart olcusu 2560x1440 (dikeyde 1080 genislik) tabanindan. */
const u = (css: string) => css.replace(/(-?\d+(?:\.\d+)?)u\b/g, (_, n) => `calc(${n}px*var(--s))`);

const svgUrl = (svg: string) => `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;

function grainUrl(seed: number, dark: boolean): string {
  const c = dark ? "1 0 0 0 0  0 1 0 0 0  0 0 1 0 0" : "0 0 0 0 .08  0 0 0 0 .07  0 0 0 0 .05";
  return svgUrl(
    `<svg xmlns='http://www.w3.org/2000/svg' width='560' height='560'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' seed='${seed % 997}' stitchTiles='stitch'/><feColorMatrix values='${c}  0 0 0 .62 0'/></filter><rect width='100%' height='100%' filter='url(#g)'/></svg>`
  );
}

function fiberUrl(seed: number): string {
  return svgUrl(
    `<svg xmlns='http://www.w3.org/2000/svg' width='1400' height='1400'><filter id='f'><feTurbulence type='fractalNoise' baseFrequency='.0035 .03' numOctaves='2' seed='${(seed >> 3) % 997}'/><feColorMatrix values='0 0 0 0 .32  0 0 0 0 .27  0 0 0 0 .2  0 0 0 .5 0'/></filter><rect width='100%' height='100%' filter='url(#f)'/></svg>`
  );
}

/** Iki kenari yirtik serit (clip-path, yuzde). amp: kenar derinligi, seridin yuksekliginin yuzdesi. */
function tornStrip(seed: number, amp = 6, steps = 70): string {
  const r = rng(seed);
  const top: string[] = [];
  const bottom: string[] = [];
  for (let i = 0; i <= steps; i++) top.push(`${((i / steps) * 100).toFixed(2)}% ${(r() * amp).toFixed(2)}%`);
  for (let i = steps; i >= 0; i--) bottom.push(`${((i / steps) * 100).toFixed(2)}% ${(100 - r() * amp).toFixed(2)}%`);
  return `polygon(${[...top, ...bottom].join(",")})`;
}

/** Kanal motifi: duz cizgide tek kirilma (kunye altinda) ya da bastan sona kirik cizgi (full). */
function breakSvg(seed: number, color: string, full = false): string {
  const r = rng(seed);
  const W = 1000;
  const H = 40;
  let pts: number[][];
  if (full) {
    pts = [[0, 20]];
    const n = 5 + Math.floor(r() * 3);
    for (let i = 1; i < n; i++) pts.push([(i / n) * W + (r() - 0.5) * 40, 20 + (i % 2 ? -1 : 1) * (8 + r() * 10)]);
    pts.push([W, 20]);
  } else {
    const x = 560 + r() * 220;
    pts = [[0, 20], [x, 20], [x + 12, 6 + r() * 4], [x + 26, 32 - r() * 4], [x + 38, 20], [W, 20]];
  }
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="${color}" stroke-width="5" stroke-linejoin="miter" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Elle cizilmis daire (iki tur, uclari cakismaz). */
function scribble(seed: number, color: string): string {
  const r = rng(seed);
  const pts: string[] = [];
  const turns = 1.85;
  const steps = 46;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2 * turns - 0.6;
    const rx = 47 + (r() - 0.5) * 3 + i * 0.03;
    const ry = 40 + (r() - 0.5) * 3 - i * 0.02;
    pts.push(`${(50 + Math.cos(t) * rx).toFixed(1)},${(50 + Math.sin(t) * ry).toFixed(1)}`);
  }
  return `<svg class="scrib" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Turkce iyelik: Galatasaray'ın, Fenerbahçe'nin, Beşiktaş'ın, Göztepe'nin. */
function genitive(name: string): string {
  const low = name.toLocaleLowerCase("tr-TR");
  const vowels = low.match(/[aeıioöuü]/g) ?? ["a"];
  const v = vowels[vowels.length - 1];
  const suf = "aı".includes(v) ? "ın" : "ei".includes(v) ? "in" : "ou".includes(v) ? "un" : "ün";
  return `${name}'${/[aeıioöuü]$/.test(low) ? "n" : ""}${suf}`;
}

/** Skor ve dakika araligi satir sonunda bolunmesin ("3-" / "0"). */
function escNb(text: string): string {
  return esc(text).replace(/(\d+(?:&#39;)?)\s*[-–]\s*(\d+(?:&#39;)?)/g, '<span class="nw">$1-$2</span>');
}

function shortTeam(t: MatchPreview["home"]): string {
  return t.short || t.name;
}

function vars(p: MatchPreview): string {
  return [
    `--home:${p.home.primary}`, `--home2:${p.home.secondary}`, `--home-t:${onTeam(p.home)}`, `--home-ph:${photoTint(p.home)}`,
    `--away:${p.away.primary}`, `--away2:${p.away.secondary}`, `--away-t:${onTeam(p.away)}`, `--away-ph:${photoTint(p.away)}`,
    `--mark:${markColor(p)}`, `--paper:${PAPER}`, `--ink:${INK}`, `--ink2:${INK2}`, `--ink3:${INK3}`, `--pon:${PON}`,
  ].join(";");
}

function meta(p: MatchPreview): string {
  return [p.competition, p.round, [p.date, p.time].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
}

const HEAD = `Impact,"Haettenschweiler","Arial Narrow Bold","TVS Sans",sans-serif`;
const MONO = `Consolas,"Courier New",monospace`;

const BASE = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:var(--w);height:var(--h);overflow:hidden;background:var(--paper)}
body{font-family:"TVS Sans","Bahnschrift","Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;font-kerning:normal;font-variant-numeric:tabular-nums}
.stage{position:relative;width:var(--w);height:var(--h);overflow:hidden}
.g-paper{background:var(--paper);color:var(--ink)}
.g-ink{background:var(--ink);color:var(--pon)}
.g-home{background:var(--home);color:var(--home-t)}
.g-away{background:var(--away);color:var(--away-t)}
.grain,.fiber{position:absolute;inset:0;pointer-events:none;z-index:40}
.g-paper .grain{mix-blend-mode:multiply;opacity:.4}
.g-paper .fiber{mix-blend-mode:multiply;opacity:.55}
.g-ink .grain,.g-home .grain,.g-away .grain{mix-blend-mode:screen;opacity:.075}
.mast{position:absolute;left:160u;right:160u;top:76u;display:flex;justify-content:space-between;align-items:baseline;gap:40u;
  font-family:${MONO};font-size:31u;letter-spacing:.04em;text-transform:uppercase;z-index:8;white-space:nowrap}
.mast b{font-family:"TVS Sans";font-weight:700;font-stretch:75%;font-size:40u;letter-spacing:.03em;margin-right:20u}
.mast .ml span{opacity:.72}
.rule{position:absolute;left:160u;right:160u;top:126u;height:34u;z-index:8}
.rule svg{display:block;width:100%;height:100%}
.body{position:absolute;left:160u;right:160u;top:198u;bottom:118u;display:flex;flex-direction:column;z-index:2}
.hd{font-family:${HEAD};font-weight:400;text-transform:uppercase;line-height:.9;letter-spacing:.004em}
.big{font-family:${HEAD};font-weight:400;line-height:.8}
.kk{font-family:"TVS Sans";font-weight:700;font-stretch:75%;font-size:60u;line-height:1.08;display:inline-block;transform:skewX(-8deg);transform-origin:left bottom}
.lbl{font-family:"TVS Sans";font-weight:700;font-stretch:75%;font-size:36u;letter-spacing:.08em;text-transform:uppercase}
.mono{font-family:${MONO}}
.nw{white-space:nowrap}
.hl{background:linear-gradient(transparent 46%,color-mix(in srgb,var(--mark) 42%,transparent) 46% 98%,transparent 98%);padding:0 .06em;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.g-ink .hl,.g-home .hl,.g-away .hl{background:linear-gradient(transparent 46%,color-mix(in srgb,var(--mark) 55%,transparent) 46% 98%,transparent 98%)}
.tape{position:absolute;width:250u;height:64u;background:rgba(233,223,188,.86);z-index:12;
  clip-path:polygon(0 10%,5% 0,9% 12%,14% 0,100% 5%,97% 50%,100% 95%,92% 100%,87% 88%,0 100%,3% 50%)}
.stamp{display:inline-block;border:5u solid currentColor;padding:7u 18u 5u;font-family:"TVS Sans";font-weight:700;font-stretch:75%;font-size:36u;
  letter-spacing:.08em;text-transform:uppercase;line-height:1;transform:rotate(-3deg)}
.blk-home{background:var(--home);color:var(--home-t)}
.blk-away{background:var(--away);color:var(--away-t)}
.tag{display:inline-flex;align-items:center;gap:18u;font-family:"TVS Sans";font-weight:700;font-stretch:75%}
.tag i{display:inline-block;width:20u;height:1.05em}
.head{display:flex;flex-direction:column;align-items:flex-start;gap:14u;margin-bottom:44u}
.head .hd{font-size:186u}
.scrib{position:absolute;pointer-events:none;overflow:visible}
.ph{position:absolute;overflow:hidden;background:var(--c);isolation:isolate}
.ph img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:grayscale(1) contrast(1.28) brightness(1.06);mix-blend-mode:multiply}
.ph::after{content:"";position:absolute;inset:0;z-index:2;background:radial-gradient(circle,rgba(0,0,0,.3) 0 30%,transparent 34%) 0 0/9u 9u;mix-blend-mode:multiply;opacity:.5}
.ph .ini{position:absolute;inset:0;display:grid;place-items:center;font-family:${HEAD};font-size:420u;color:rgba(0,0,0,.25)}
.v .mast{left:72u;right:72u;top:150u;font-size:25u}.v .mast b{font-size:31u}
.v .rule{left:72u;right:72u;top:190u}
.v .body{left:72u;right:120u;top:250u;bottom:430u}
.v .head .hd{font-size:118u}.v .kk{font-size:44u}
`;

type Ground = "paper" | "ink" | "home" | "away";

function shell(p: MatchPreview, o: PreviewRenderOptions, body: string, css: string, ground: Ground, key: string): string {
  const v = o.height > o.width;
  const s = v ? o.width / 1080 : o.height / 1440;
  const seed = hash(`${p.home.name}|${p.away.name}|${p.date}|${key}`);
  const dark = ground !== "paper";
  const lineColor = ground === "paper" ? INK : ground === "ink" ? PON : ground === "home" ? onTeam(p.home) : onTeam(p.away);
  const brand = p.brand.name ? `<b>${esc(p.brand.name)}</b>` : "";
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${o.fontCss ?? ""}
:root{--w:${o.width}px;--h:${o.height}px;--s:${s};${vars(p)}}
${u(BASE)}
${u(css)}</style></head><body><div class="stage g-${ground} ${v ? "v" : "h"}">
<div class="grain" style='background-image:${grainUrl(seed, dark)}'></div>${dark ? "" : `<div class="fiber" style='background-image:${fiberUrl(seed)}'></div>`}
<div class="mast"><div class="ml">${brand}<span>MAÇ ÖNÜ</span></div><div class="mr">${esc(meta(p))}</div></div>
<div class="rule">${breakSvg(seed, lineColor)}</div>
<div class="body">${body}</div></div></body></html>`;
}

const head = (t: string, kicker = "", size?: number) =>
  `<div class="head"><div class="hd"${size ? ` style="font-size:calc(${size}px*var(--s))"` : ""}>${escNb(t)}</div>${kicker ? `<div class="kk">${esc(kicker)}</div>` : ""}</div>`;

const teamTag = (p: MatchPreview, side: PreviewSide, cls = "") => `<span class="tag ${cls}"><i class="blk-${side}"></i>${esc(upperName(p[side].name))}</span>`;

function imgSrc(ph: PreviewPhoto | null | undefined): string {
  return ph && /^data:image\/(png|jpe?g|webp);base64,/.test(ph.src) ? ph.src : "";
}

function photo(ph: PreviewPhoto | null | undefined, side: PreviewSide, name: string, cls: string, style = ""): string {
  const src = imgSrc(ph);
  const ini = upperName(name).split(/\s+/).map((w) => w[0]).join("").slice(0, 2);
  return `<div class="ph ${cls}" style="--c:var(--${side}-ph);${style}">${src ? `<img src="${src}" alt="" style="object-position:50% ${ph?.focusY ?? 16}%">` : `<div class="ini">${esc(ini)}</div>`}</div>`;
}

// ---------------------------------------------------------------------------

function vsCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const st = (n: string) => p.standings.find((r) => r.team === n);
  const line = (side: PreviewSide) => {
    const r = st(p[side].name);
    return r ? `${r.pos}. sıra · ${r.pts} puan` : "";
  };
  const seed = hash(`vs|${p.home.name}|${p.away.name}`);
  const when = [p.day, p.date, p.time].filter(Boolean).join(" · ");
  const where = [p.venue, p.broadcast].filter(Boolean).join(" · ");
  const nameSize = (n: string) => (n.length > 11 ? 290 : 350);
  const body = `
  <div class="band b1 blk-home"><div class="nm hd" style="font-size:calc(${nameSize(p.home.name)}px*var(--s))">${esc(upperName(p.home.name))}</div><div class="sub lbl">${esc(line("home"))}</div></div>
  <div class="band b2 blk-away"><div class="nm hd" style="font-size:calc(${nameSize(p.away.name)}px*var(--s))">${esc(upperName(p.away.name))}</div><div class="sub lbl">${esc(line("away"))}</div></div>
  <div class="strip" style="clip-path:${tornStrip(seed, 7)}"><div class="sh hd">${esc(p.headline)}</div><div class="sm mono">${esc(when)}<br>${esc(where)}</div></div>
  ${p.kicker ? `<div class="kick"><span class="stamp">${esc(p.kicker)}</span></div>` : ""}`;
  const css = `
.stage .body{left:0;right:0;top:0;bottom:0}
.band{position:absolute;left:0;right:0;overflow:hidden}
.b1{top:0;height:54%;padding:238u 0 0 150u}
.b2{bottom:0;height:46%;padding:232u 0 0 470u}
.nm{white-space:nowrap;line-height:.84}
.sub{margin-top:20u;font-size:50u;opacity:.95}
.strip{position:absolute;left:-40u;right:-40u;top:48.5%;height:250u;background:var(--paper);color:var(--ink);transform:rotate(-1.6deg);
  display:flex;align-items:center;justify-content:space-between;padding:0 230u 0 190u;z-index:4}
.strip::before{content:"";position:absolute;inset:0;background:${fiberUrl(seed)};mix-blend-mode:multiply;opacity:.6}
.sh{font-size:150u;position:relative}
.sm{font-size:38u;text-align:right;line-height:1.4;position:relative}
.cut{position:absolute;left:470u;right:150u;bottom:70u;height:40u;z-index:3;opacity:.9}
.cut svg{width:100%;height:100%;display:block}
.kick{position:absolute;right:160u;top:236u;transform:rotate(3.5deg);z-index:5;color:var(--home-t)}
.kick .stamp{font-size:42u;transform:none}
.mast,.rule{color:var(--home-t)}
.v .b1{height:52%;padding:300u 0 0 72u}.v .b2{height:48%;padding:300u 0 0 72u}
.v .nm{font-size:calc(min(196px, 1720px / ${Math.max(p.home.name.length, p.away.name.length, 6)})*var(--s)) !important}
.v .sub{font-size:40u}
.v .strip{top:46%;height:300u;flex-direction:column;align-items:flex-start;justify-content:center;gap:20u;padding:0 90u}
.v .sh{font-size:104u}.v .sm{text-align:left;font-size:30u}
.v .kick{right:72u;top:250u}.v .kick .stamp{font-size:30u}
.v .cut{left:72u;right:72u;bottom:330u}
`;
  return shell(p, o, body, css, "home", "vs");
}

function standingsCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const st = (n: string) => p.standings.find((r) => r.team === n);
  const rows = p.standings
    .map((r) => {
      const side = r.team === p.home.name ? "home" : r.team === p.away.name ? "away" : "";
      const av = r.gf - r.ga;
      return `<tr class="${side ? `blk-${side} on` : ""}"><td class="pos big">${r.pos}</td><td class="tn">${esc(r.team)}</td>
      <td>${r.played}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${av > 0 ? "+" : ""}${av}</td><td class="pts big">${r.pts}</td></tr>`;
    })
    .join("");
  const h = st(p.home.name);
  const a = st(p.away.name);
  let note = "";
  if (h && a) {
    const leadSide: PreviewSide = h.pts >= a.pts ? "home" : "away";
    const other: PreviewSide = leadSide === "home" ? "away" : "home";
    const gap = Math.abs(h.pts - a.pts);
    const otherLine = gap > 3 ? `${p[other].name} kazanırsa fark ${gap - 3} olur` : gap === 3 ? `${p[other].name} kazanırsa puanlar eşitlenir` : `${p[other].name} kazanırsa öne geçer`;
    note = `<div class="note"><div class="nb"><b class="big">${gap}</b>${scribble(hash(`st|${p.date}`), "var(--mark)")}</div><div class="nl lbl">puan fark</div>
      <p><span class="hl">${esc(p[leadSide].name)} kazanırsa fark ${gap + 3} olur</span></p><p>${esc(otherLine)}</p></div>`;
  }
  const body = `${head("PUAN DURUMU", [p.competition, p.round ? `${p.round} öncesi` : ""].filter(Boolean).join(", "))}
  <div class="wrap"><table><thead><tr><th></th><th class="tn">TAKIM</th><th>O</th><th>G</th><th>B</th><th>M</th><th>AV</th><th>P</th></tr></thead><tbody>${rows}</tbody></table>${note}</div>`;
  const css = `
.wrap{flex:1;display:grid;grid-template-columns:1fr 560u;gap:110u;min-height:0}
table{border-collapse:collapse;width:100%;font-size:56u;font-weight:600}
th{font-family:"TVS Sans";font-weight:700;font-stretch:75%;font-size:32u;letter-spacing:.08em;color:var(--ink3);padding-bottom:12u;text-align:center}
td{text-align:center;padding:14u 0;border-bottom:3u solid var(--ink)}
.tn{text-align:left;font-weight:700;font-stretch:75%;font-size:64u;padding-left:28u}
.pos{font-size:96u;width:150u;text-align:left;padding-left:8u}
.pts{font-size:86u;width:170u}
tr.on td{border-bottom-color:transparent}
.note{position:relative;padding-top:10u}
.nb{position:relative;display:inline-block;padding:0 40u}
.nb .big{font-size:420u;display:block}
.nb .scrib{left:-30u;top:-40u;width:calc(100% + 60px*var(--s));height:calc(100% + 70px*var(--s))}
.nl{font-size:44u;margin:14u 0 34u}
.note p{font-size:52u;font-weight:600;line-height:1.25;margin-bottom:16u}
.v .wrap{grid-template-columns:1fr;gap:40u}
.v table{font-size:38u}.v th{font-size:24u}.v .tn{font-size:44u;padding-left:16u}.v .pos{font-size:64u;width:90u}.v .pts{font-size:58u;width:100u}
.v .note{display:grid;grid-template-columns:auto 1fr;column-gap:40u;align-items:center}.v .nb .big{font-size:230u}.v .nl{font-size:32u;margin:0}
.v .note p{font-size:36u;grid-column:2}
`;
  return shell(p, o, body, css, "paper", "standings");
}

function oppShort(n: string): string {
  const words = n.split(/\s+/).filter((w) => !/^(FK|SK|FC|AŞ|A\.Ş\.)$/i.test(w));
  const pick = words.length > 1 ? words.reduce((x, y) => (y.length > x.length ? y : x)) : words[0] ?? n;
  return upperName(pick);
}

function formCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const row = (side: PreviewSide) => {
    const list = p.form[side].slice().reverse();
    const pts = list.reduce((acc, r) => acc + (r.res === "G" ? 3 : r.res === "B" ? 1 : 0), 0);
    return `<div class="fr"><div class="fn">${teamTag(p, side, "ft")}<div class="rec mono">${list.filter((r) => r.res === "G").length}G ${list.filter((r) => r.res === "B").length}B ${list.filter((r) => r.res === "M").length}M</div></div>
      <div class="sq">${list
        .map(
          (r) => `<div class="c"><b class="box big r-${r.res}">${r.res}</b><span class="op">${r.venue === "D" ? "@" : ""}${esc(oppShort(r.opp))}</span><span class="sc mono">${esc(r.score)}</span></div>`
        )
        .join("")}</div>
      <div class="pt"><b class="big">${pts}</b><span class="lbl">puan</span></div></div>`;
  };
  const body = `${head("FORM DURUMU", "Son 6 resmi maç, soldan sağa eskiden yeniye")}<div class="rows">${row("home")}${row("away")}</div>`;
  const css = `
.rows{flex:1;display:flex;flex-direction:column;justify-content:space-around;min-height:0}
.fr{display:grid;grid-template-columns:560u 1fr 260u;align-items:center;gap:40u;padding-bottom:26u;border-bottom:4u solid var(--ink)}
.ft{font-size:78u;line-height:1}
.ft i{width:26u}
.rec{font-size:34u;color:var(--ink2);margin-top:16u}
.sq{display:flex;gap:26u}
.c{width:196u;display:flex;flex-direction:column;align-items:center;gap:10u}
.box{width:160u;height:160u;display:grid;place-items:center;font-size:110u;line-height:1;padding-top:6u}
.r-G{background:var(--ink);color:var(--paper)}
.r-B{border:8u solid var(--ink);color:var(--ink)}
.r-M{background:repeating-linear-gradient(45deg,var(--ink) 0 5u,transparent 5u 15u);color:var(--ink);
  text-shadow:4u 0 0 var(--paper),-4u 0 0 var(--paper),0 4u 0 var(--paper),0 -4u 0 var(--paper)}
.op{font-weight:700;font-stretch:75%;font-size:32u;white-space:nowrap}
.sc{font-size:30u;color:var(--ink2)}
.pt{display:flex;align-items:baseline;gap:16u;justify-content:flex-end}
.pt .big{font-size:190u}.pt .lbl{font-size:40u}
.v .fr{grid-template-columns:1fr;gap:22u}
.v .ft{font-size:64u}.v .rec{font-size:26u}.v .sq{gap:12u}.v .c{width:134u}.v .box{width:124u;height:124u;font-size:84u}
.v .op{font-size:24u}.v .sc{font-size:22u}.v .pt{justify-content:flex-start}.v .pt .big{font-size:110u}.v .pt .lbl{font-size:32u}
`;
  return shell(p, o, body, css, "paper", "form");
}

function h2hCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const winner = (r: MatchPreview["h2h"][number]): PreviewSide | "" => {
    const [x, y] = r.score.split(/[-–]/).map((n) => parseInt(n, 10));
    if (!Number.isFinite(x) || !Number.isFinite(y) || x === y) return "";
    const name = x > y ? r.home : r.away;
    return name === p.home.name ? "home" : name === p.away.name ? "away" : "";
  };
  const counts = { home: 0, draw: 0, away: 0 };
  for (const r of p.h2h) {
    const w = winner(r);
    if (w) counts[w]++;
    else counts.draw++;
  }
  const rows = p.h2h
    .map((r, i) => {
      const w = winner(r);
      return `<div class="r${i === 0 ? " first" : ""}"><div class="d mono">${esc(r.date)}<br><span>${esc(r.comp)}</span></div>
      <div class="m"><span class="t tl">${esc(r.home)}</span><b class="s big ${w ? `blk-${w}` : "dr"}">${esc(r.score.replace("-", "–"))}</b><span class="t">${esc(r.away)}</span></div>
      ${r.note ? `<div class="n">${esc(r.note)}</div>` : ""}</div>`;
    })
    .join("");
  const body = `${head("SON DERBİLER", `Son ${p.h2h.length} resmi maç`)}
  <div class="wrap"><div class="list">${rows}</div>
  <div class="sum"><div class="lbl">son ${p.h2h.length} derbi</div>
    <div class="si"><b class="big">${counts.home}</b><span>${esc(p.home.name)} kazandı</span></div>
    <div class="si"><b class="big">${counts.draw}</b><span>berabere</span></div>
    <div class="si"><b class="big">${counts.away}</b><span>${esc(p.away.name)} kazandı</span></div></div></div>`;
  const css = `
.head{margin-bottom:30u}
.wrap{flex:1;display:grid;grid-template-columns:1fr 520u;gap:100u;min-height:0}
.list{display:flex;flex-direction:column;justify-content:space-between}
.r{display:grid;grid-template-columns:230u 1fr;column-gap:30u;align-items:center;padding:8u 0 12u;border-bottom:2u solid rgba(234,228,215,.25)}
.d{font-size:30u;line-height:1.3;color:rgba(234,228,215,.7)}.d span{font-size:26u}
.m{display:grid;grid-template-columns:1fr auto 1fr;gap:26u;align-items:center}
.t{font-weight:700;font-stretch:75%;font-size:52u;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tl{text-align:right}
.s{font-size:78u;line-height:1;padding:8u 22u 2u;min-width:200u;text-align:center}
.s.dr{border:5u solid var(--pon);color:var(--pon)}
.first .s{font-size:104u}.first .t{font-size:62u}
.n{grid-column:2;font-size:32u;color:rgba(234,228,215,.6);text-align:center;margin-top:6u}
.sum{border-left:4u solid var(--pon);padding-left:60u;display:flex;flex-direction:column;justify-content:center;gap:24u}
.sum .lbl{font-size:40u;color:rgba(234,228,215,.7)}
.si{display:flex;align-items:baseline;gap:26u}
.si .big{font-size:230u;min-width:150u}
.si span{font-weight:700;font-stretch:75%;font-size:46u;line-height:1.1}
.v .wrap{grid-template-columns:1fr;gap:30u}
.v .r{grid-template-columns:150u 1fr;column-gap:20u}.v .d{font-size:22u}.v .d span{font-size:20u}.v .t{font-size:36u}.v .s{font-size:56u;min-width:130u;padding:6u 14u 0}
.v .first .s{font-size:72u}.v .first .t{font-size:42u}.v .n{font-size:22u}
.v .sum{border-left:0;border-top:4u solid var(--pon);padding:24u 0 0;flex-direction:row;justify-content:space-between;gap:20u}.v .sum .lbl{display:none}
.v .si{flex-direction:column;gap:4u}.v .si .big{font-size:130u;min-width:0}.v .si span{font-size:30u}
`;
  return shell(p, o, body, css, "ink", "h2h");
}

function venueCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const r = p.venueRecord;
  if (!r || !r.big.length) return outroCard(p, o);
  const [hero, ...rest] = r.big;
  const heroSize = hero.value.length > 4 ? 520 : hero.value.length > 2 ? 640 : 860;
  const body = `${head(r.title, p.venue)}
  <div class="vw"><div class="hero"><b class="big hn" style="font-size:calc(${heroSize}px*var(--s))">${esc(hero.value)}</b></div>
  <div class="side"><div class="hl1">${esc(hero.label)}</div>
    ${rest.map((b) => `<div class="si"><b class="big">${esc(b.value)}</b><span>${esc(b.label)}</span></div>`).join("")}
    <div class="lines">${r.lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div></div></div>`;
  const css = `
.vw{flex:1;display:grid;grid-template-columns:1fr 1020u;gap:80u;min-height:0;align-items:center}
.hero{margin-left:-60u;align-self:end}
.hn{color:var(--pon);text-shadow:12u 9u 0 var(--home);display:block;line-height:.78}
.side{display:flex;flex-direction:column;gap:30u}
.hl1{font-weight:700;font-stretch:75%;font-size:74u;line-height:1.05;padding-bottom:26u;border-bottom:4u solid var(--pon)}
.si{display:grid;grid-template-columns:330u 1fr;gap:30u;align-items:center}
.si .big{font-size:150u;color:var(--pon)}
.si span{font-size:44u;font-weight:600;line-height:1.2;color:rgba(234,228,215,.85)}
.lines{margin-top:10u;display:flex;flex-direction:column;gap:14u}
.lines p{font-family:${MONO};font-size:32u;line-height:1.35;color:rgba(234,228,215,.72)}
.v .vw{grid-template-columns:1fr;gap:30u;align-items:start}
.v .hero{margin-left:-20u;align-self:start}.v .hn{font-size:calc(${Math.round(heroSize * 0.62)}px*var(--s)) !important;text-shadow:8u 6u 0 var(--home)}
.v .hl1{font-size:50u;padding-bottom:18u}.v .si{grid-template-columns:230u 1fr;gap:20u}.v .si .big{font-size:100u}.v .si span{font-size:32u}
.v .lines p{font-size:24u}
`;
  return shell(p, o, body, css, "ink", "venue");
}

function absencesCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const label: Record<string, string> = { yok: "YOK", şüpheli: "ŞÜPHELİ", döndü: "DÖNDÜ", belirsiz: "BELİRSİZ" };
  const col = (side: PreviewSide) => {
    const list = p.absences[side];
    const big = list.length <= 3;
    return `<div class="col"><div class="ch blk-${side}"><span class="hd">${esc(upperName(p[side].name))}</span></div>
    ${
      list.length
        ? list
            .map(
              (a, i) =>
                `<div class="pr"><div class="pn${big ? " lg" : ""}">${esc(a.name)} <span class="stamp st-${a.status}" style="transform:rotate(${i % 2 ? 2.5 : -3}deg)">${label[a.status]}</span></div>${a.note ? `<div class="pt">${esc(a.note)}</div>` : ""}</div>`
            )
            .join("")
        : `<div class="pt">Bildirilen eksik yok</div>`
    }</div>`;
  };
  const body = `${head("EKSİKLER", "Sakat, cezalı, şüpheli")}<div class="cols">${col("home")}${col("away")}</div>`;
  const css = `
.cols{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:110u;min-height:0}
.col{display:flex;flex-direction:column;gap:36u}
.ch{padding:16u 30u 8u;align-self:flex-start}
.ch .hd{font-size:84u}
.pr{padding-bottom:22u;border-bottom:3u solid var(--ink)}
.pn{font-weight:700;font-stretch:75%;font-size:70u;line-height:1.05;display:flex;align-items:center;gap:26u;flex-wrap:wrap}
.pn.lg{font-size:84u}
.pn .stamp{font-size:34u}
.st-yok{color:var(--ink)}.st-şüpheli{color:var(--mark)}.st-döndü{color:var(--ink3)}.st-belirsiz{color:var(--ink2)}
.pt{font-size:44u;font-weight:600;color:var(--ink2);line-height:1.22;margin-top:12u}
.v .cols{grid-template-columns:1fr;gap:44u}.v .col{gap:22u}.v .ch .hd{font-size:62u}
.v .pn{font-size:52u;gap:16u}.v .pn.lg{font-size:58u}.v .pn .stamp{font-size:24u;padding:5u 12u 3u;border-width:4u}.v .pt{font-size:32u;margin-top:6u}.v .pr{padding-bottom:14u}
`;
  return shell(p, o, body, css, "paper", "absences");
}

function lineupsCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const pitch = (side: PreviewSide) => {
    const rows = p.lineups[side].rows;
    return `<div class="lc"><div class="lh">${teamTag(p, side, "lt")}${p.lineups[side].title ? `<span class="stamp">${esc(p.lineups[side].title)}</span>` : ""}</div>
      <div class="pitch"><i class="box"></i><i class="six"></i><i class="arc"></i>${rows
        .map((row) => `<div class="row">${row.map((n) => `<div class="pl"><i class="blk-${side}"></i><span>${esc(n)}</span></div>`).join("")}</div>`)
        .join("")}</div></div>`;
  };
  const body = `${head("SON İLK 11'LER", "Muhtemel 11'ler maç günü netleşir", 150)}<div class="cols">${pitch("home")}${pitch("away")}</div>`;
  const css = `
.head{margin-bottom:26u}
.cols{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:100u;min-height:0}
.lc{display:flex;flex-direction:column;gap:20u;min-height:0}
.lh{display:flex;align-items:center;justify-content:space-between}
.lt{font-size:64u}.lh .stamp{font-size:30u}
.pitch{position:relative;flex:1;border:5u solid var(--ink);border-top-width:5u;display:flex;flex-direction:column-reverse;justify-content:space-around;padding:20u 0 30u}
.pitch .box{position:absolute;left:26%;right:26%;bottom:0;height:17%;border:5u solid var(--ink);border-bottom:0}
.pitch .six{position:absolute;left:39%;right:39%;bottom:0;height:7%;border:5u solid var(--ink);border-bottom:0}
.pitch .arc{position:absolute;left:41%;right:41%;top:-5u;height:11%;border:5u solid var(--ink);border-top:0;border-radius:0 0 999px 999px}
.row{display:flex;justify-content:space-evenly;position:relative;z-index:2}
.pl{display:flex;flex-direction:column;align-items:center;gap:6u;width:230u}
.pl i{width:60u;height:60u;border-radius:50%;border:5u solid var(--ink)}
.pl span{font-weight:700;font-stretch:75%;font-size:36u;white-space:nowrap;background:var(--paper);padding:0 8u}
.v .cols{grid-template-columns:1fr;gap:30u}.v .lt{font-size:44u}.v .lh .stamp{font-size:22u}
.v .pl{width:150u}.v .pl i{width:42u;height:42u;border-width:4u}.v .pl span{font-size:26u}
`;
  return shell(p, o, body, css, "paper", "lineups");
}

function tacticsCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const col = (side: PreviewSide) => `<div class="col"><div class="ch blk-${side}"><span class="hd">${esc(upperName(p[side].name))}</span></div>
    <div class="lbl tl">güçlü yanı</div>${p.tactics[side].plus.map((t, i) => `<div class="ti"><b>+</b><span${i === 0 ? ' class="hl"' : ""}>${esc(t)}</span></div>`).join("")}
    <div class="lbl tl">riski</div>${p.tactics[side].minus.map((t) => `<div class="ti m"><b>!</b><span>${esc(t)}</span></div>`).join("")}</div>`;
  const body = `${head("TAKTİK SAVAŞI", "Yazarların ve verinin gösterdiği", 150)}<div class="cols">${col("home")}${col("away")}</div>`;
  const css = `
.head{margin-bottom:30u}
.cols{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:110u;min-height:0}
.col{display:flex;flex-direction:column;gap:12u}
.ch{padding:14u 28u 6u;align-self:flex-start;margin-bottom:8u}
.ch .hd{font-size:72u}
.tl{margin-top:14u;color:var(--ink3);font-size:32u}
.ti{display:grid;grid-template-columns:54u 1fr;font-size:46u;font-weight:600;line-height:1.18}
.ti b{font-family:${HEAD};font-weight:400;font-size:54u;line-height:1}
.ti.m b{color:var(--mark)}
.v .cols{grid-template-columns:1fr;gap:34u}.v .ch .hd{font-size:54u}.v .tl{font-size:24u;margin-top:8u}
.v .ti{font-size:32u;grid-template-columns:40u 1fr}.v .ti b{font-size:38u}
`;
  return shell(p, o, body, css, "paper", "tactics");
}

function scorersCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const max = Math.max(1, ...p.scorers.home.map((s) => s.g + s.a), ...p.scorers.away.map((s) => s.g + s.a));
  const col = (side: PreviewSide) => `<div class="col"><div class="ch blk-${side}"><span class="hd">${esc(upperName(p[side].name))}</span></div>
    ${p.scorers[side]
      .map(
        (s) => `<div class="sr"><div class="sn">${esc(s.name)}</div><div class="nums"><b class="big">${s.g}</b><span class="mono">gol</span>${s.a ? `<b class="big a">${s.a}</b><span class="mono">asist</span>` : ""}</div>
        <div class="bars"><i class="g blk-${side}" style="width:${(s.g / max) * 100}%"></i><i class="as" style="width:${(s.a / max) * 100}%"></i></div></div>`
      )
      .join("")}</div>`;
  const body = `${head("GOLCÜLER", [p.competition, "bu sezon"].join(", "))}<div class="cols">${col("home")}${col("away")}</div>`;
  const css = `
.cols{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:110u;min-height:0}
.col{display:flex;flex-direction:column;justify-content:space-between}
.ch{padding:14u 28u 6u;align-self:flex-start}
.ch .hd{font-size:76u}
.sr{display:grid;grid-template-columns:1fr auto;row-gap:12u;align-items:end}
.sn{font-weight:700;font-stretch:75%;font-size:60u;line-height:1}
.nums{display:flex;align-items:baseline;gap:10u}
.nums .big{font-size:92u}.nums .a{margin-left:20u;color:var(--ink2)}
.nums .mono{font-size:28u;color:var(--ink2)}
.bars{grid-column:1/3;height:26u;display:flex;background:rgba(21,20,19,.08)}
.bars i{display:block;height:100%}
.bars .as{background:repeating-linear-gradient(45deg,var(--ink) 0 4u,transparent 4u 11u)}
.v .cols{grid-template-columns:1fr;gap:50u}.v .col{gap:22u}.v .ch .hd{font-size:58u}
.v .sn{font-size:44u}.v .nums .big{font-size:64u}.v .nums .mono{font-size:22u}.v .bars{height:18u}
`;
  return shell(p, o, body, css, "paper", "scorers");
}

function duelCard(p: MatchPreview, o: PreviewRenderOptions, spec: PreviewCardSpec): string {
  const d = p.duels[spec.index ?? 0];
  if (!d) return outroCard(p, o);
  const [hp, ap] = spec.photos ?? [null, null];
  const seed = hash(`duel|${d.title}`);
  const r = rng(seed);
  const info = (side: PreviewSide) => {
    const pl = d[side];
    const parts = upperName(pl.name).split(/\s+/);
    const last = parts.pop() ?? "";
    const size = last.length > 9 ? 136 : 168;
    return `<div class="pl ${side}"><span class="tag lbl"><i class="blk-${side}"></i>${esc(upperName(shortTeam(p[side])))}</span>
      ${parts.length ? `<div class="fn">${esc(parts.join(" "))}</div>` : ""}<div class="ln hd" style="font-size:calc(${size}px*var(--s))">${esc(last)}</div>
      <div class="ls">${pl.lines.slice(0, 2).map((l) => `<p>${esc(l)}</p>`).join("")}</div></div>`;
  };
  const body = `${photo(hp, "home", d.home.name, "p1", `transform:rotate(${(-1 - r() * 1.5).toFixed(2)}deg)`)}
  ${photo(ap, "away", d.away.name, "p2", `transform:rotate(${(1 + r() * 1.5).toFixed(2)}deg)`)}
  <i class="tape t1" style="transform:rotate(${(-8 + r() * 4).toFixed(1)}deg)"></i><i class="tape t2" style="transform:rotate(${(5 + r() * 4).toFixed(1)}deg)"></i>
  <div class="info"><div class="dt hd">${esc(d.title)}</div>${info("home")}<div class="sep">${breakSvg(seed + 3, PON, true)}</div>${info("away")}</div>`;
  const css = `
.stage .body{left:0;right:0;top:0;bottom:0}
.p1{left:-30u;top:170u;bottom:-40u;width:900u}
.p2{right:-30u;top:330u;bottom:-70u;width:760u}
.t1{left:620u;top:150u}.t2{right:560u;top:310u}
.info{position:absolute;left:980u;right:860u;top:200u;bottom:110u;display:flex;flex-direction:column;justify-content:center;gap:16u}
.dt{font-size:96u;line-height:.95;margin-bottom:24u;color:var(--pon)}
.pl{display:flex;flex-direction:column;gap:6u}
.pl .tag{font-size:32u;color:var(--pon)}
.fn{font-weight:700;font-stretch:75%;font-size:46u;margin-top:8u;color:rgba(234,228,215,.85)}
.ln{line-height:.86}
.ls p{font-size:40u;font-weight:600;line-height:1.2;color:rgba(234,228,215,.82)}
.sep{height:36u;margin:18u 0}.sep svg{width:100%;height:100%;display:block}
.v .p1{left:-24u;right:auto;top:300u;bottom:auto;width:560u;height:720u}
.v .p2{right:-24u;left:auto;top:380u;bottom:auto;width:560u;height:720u}
.v .t1{left:300u;right:auto;top:282u}.v .t2{left:auto;right:300u;top:362u}
.v .info{position:static}
.v .dt{position:absolute;left:72u;top:226u;font-size:60u;margin:0}
.v .pl{position:absolute;width:450u}
.v .pl.home{left:72u;top:1060u}.v .pl.away{right:72u;top:1140u;align-items:flex-end;text-align:right}
.v .pl .tag{display:none}
.v .sep{display:none}
.v .ls p{font-size:30u}.v .ls p+p{display:none}.v .fn{font-size:32u;margin-top:0}
.v .ln{font-size:calc(min(100px, 880px / ${Math.max(d.home.name.split(" ").pop()?.length ?? 6, d.away.name.split(" ").pop()?.length ?? 6, 6)})*var(--s)) !important}
`;
  return shell(p, o, body, css, "ink", `duel${spec.index ?? 0}`);
}

function verdictCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const col = (side: PreviewSide) => `<div class="col"><div class="ch blk-${side}"><span class="hd">${esc(genitive(p[side].name).toLocaleUpperCase("tr-TR"))} KOZLARI</span></div>
    ${p.verdict[side].map((t, i) => `<div class="vi"><b class="big">${i + 1}</b><span>${esc(t)}</span></div>`).join("")}</div>`;
  const body = `${head("KİM KAZANIR?", "İki tarafın kozları", 170)}<div class="cols">${col("home")}${col("away")}</div><div class="q"><span class="hl">${esc(p.verdict.question)}</span></div>`;
  const css = `
.head{margin-bottom:34u}
.cols{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:110u;min-height:0}
.col{display:flex;flex-direction:column;gap:26u}
.ch{padding:14u 28u 6u;align-self:flex-start}
.ch .hd{font-size:66u}
.vi{display:grid;grid-template-columns:110u 1fr;align-items:start;font-size:50u;font-weight:600;line-height:1.18}
.vi .big{font-size:96u;line-height:.85}
.q{font-family:Georgia,serif;font-style:italic;font-size:76u;margin-top:30u}
.v .cols{grid-template-columns:1fr;gap:40u}.v .ch .hd{font-size:52u}.v .vi{font-size:36u;grid-template-columns:80u 1fr}.v .vi .big{font-size:70u}
.v .q{font-size:52u}
`;
  return shell(p, o, body, css, "paper", "verdict");
}

function outroCard(p: MatchPreview, o: PreviewRenderOptions): string {
  const seed = hash(`outro|${p.home.name}`);
  const body = `<div class="oq hd">${esc(p.outro.title)}</div>
    <div class="ot"><div class="tb blk-home"><span class="hd">${esc(upperName(p.home.name))}</span></div><div class="brk">${breakSvg(seed, INK, true)}</div><div class="tb blk-away"><span class="hd">${esc(upperName(p.away.name))}</span></div></div>
    <div class="ol"><span class="mono">${esc(p.outro.line)}</span><span class="stamp">abone ol</span></div>`;
  const css = `
.body{justify-content:center;gap:70u}
.oq{font-size:250u;line-height:.86;max-width:2000u}
.ot{display:flex;align-items:center;gap:30u}
.tb{padding:22u 40u 10u}.tb .hd{font-size:120u}
.brk{width:240u;height:50u}.brk svg{width:100%;height:100%;display:block}
.ol{display:flex;align-items:center;gap:60u}
.ol .mono{font-size:42u}
.ol .stamp{font-size:44u;color:var(--mark)}
.v .body{gap:50u}.v .oq{font-size:150u}.v .ot{flex-direction:column;align-items:flex-start;gap:18u}.v .tb .hd{font-size:78u}
.v .brk{width:200u}.v .ol{flex-direction:column;align-items:flex-start;gap:24u}.v .ol .mono{font-size:30u}.v .ol .stamp{font-size:34u}
`;
  return shell(p, o, body, css, "paper", "outro");
}

// ---------------------------------------------------------------------------
// Sahne ici ek kartlar (take / hero / contrast)

function takeCard(p: MatchPreview, o: PreviewRenderOptions, x: MatchPreview["extras"][number], index: number): string {
  const len = x.title.length;
  const size = len > 44 ? 150 : len > 30 ? 190 : len > 18 ? 240 : 300;
  const ground: Ground = x.side ?? (index % 2 ? "paper" : "ink");
  const seed = hash(`take|${x.file}`);
  const body = `<div class="tk">${x.kicker ? `<div class="kick"><i class="tape" style="transform:rotate(${(-4 + rng(seed)() * 3).toFixed(1)}deg)"></i><span class="mono">${esc(x.kicker)}</span></div>` : ""}
    <div class="tt hd" style="font-size:calc(${size}px*var(--s))">${escNb(x.title)}</div>${x.text ? `<div class="tx">${esc(x.text)}</div>` : ""}</div>`;
  const css = `
.body{justify-content:center}
.tk{display:flex;flex-direction:column;align-items:flex-start;gap:44u;max-width:2050u}
.kick{position:relative;padding:14u 36u}
.kick .tape{left:-10u;top:0;width:calc(100% + 20px*var(--s));height:100%;z-index:0}
.kick .mono{position:relative;z-index:13;color:var(--ink);font-size:38u;letter-spacing:.03em}
.tt{line-height:.88}
.tx{font-size:60u;font-weight:600;line-height:1.24;max-width:1700u;border-left:12u solid var(--mark);padding-left:36u}
.g-ink .tx{color:rgba(234,228,215,.9)}
.v .tk{max-width:none;gap:34u}.v .tt{font-size:calc(${Math.round(size * 0.64)}px*var(--s)) !important}
.v .tx{font-size:46u;padding-left:26u;border-left-width:10u}.v .kick .mono{font-size:28u}
`;
  return shell(p, o, body, css, ground, `take${x.file}`);
}

function heroCard(p: MatchPreview, o: PreviewRenderOptions, x: MatchPreview["extras"][number], ph: PreviewPhoto | null): string {
  const side = x.side ?? "home";
  const parts = upperName(x.player ?? "").split(/\s+/);
  const last = parts.pop() ?? "";
  const r = rng(hash(`hero|${x.file}`));
  const body = `${photo(ph, side, x.player ?? "", "hp", `transform:rotate(${(-0.8 - r() * 1.2).toFixed(2)}deg)`)}<i class="tape" style="left:860u;top:150u;transform:rotate(${(6 + r() * 4).toFixed(1)}deg)"></i>
    <div class="hi">${x.kicker ? `<span class="tag lbl"><i class="blk-${side}"></i>${esc(x.kicker)}</span>` : ""}
      ${parts.length ? `<div class="fn">${esc(parts.join(" "))}</div>` : ""}<div class="ln hd">${esc(last)}</div>
      ${x.big ? `<div class="hb"><b class="big">${esc(x.big)}</b>${x.label ? `<span class="lbl">${esc(x.label)}</span>` : ""}</div>` : ""}
      ${x.text ? `<div class="ht">${esc(x.text)}</div>` : ""}</div>`;
  const css = `
.stage .body{left:0;right:0;top:0;bottom:0}
.hp{left:-30u;top:170u;bottom:-40u;width:1080u}
.hi{position:absolute;left:1190u;right:150u;top:210u;bottom:110u;display:flex;flex-direction:column;justify-content:center;gap:8u}
.hi .tag{font-size:34u;margin-bottom:10u}
.fn{font-weight:700;font-stretch:75%;font-size:62u}
.ln{font-size:${last.length > 8 ? 180 : 220}u;line-height:.86}
.hb{display:flex;align-items:flex-end;gap:36u;margin-top:24u}
.hb .big{font-size:${(x.big?.length ?? 1) > 2 ? 380 : 520}u;text-shadow:10u 8u 0 var(--${side}-ph)}
.hb .lbl{font-size:46u;max-width:420u;line-height:1.1;margin-bottom:40u}
.ht{font-size:48u;font-weight:600;line-height:1.24;color:var(--ink2);margin-top:22u;max-width:1100u}
.v .hp{left:-20u;right:-20u;width:auto;top:250u;bottom:auto;height:780u}
.v .tape{left:auto !important;right:110u;top:232u !important}
.v .hi{left:72u;right:72u;top:1060u;bottom:430u;justify-content:flex-start;gap:4u}.v .hi .tag{font-size:26u;margin-bottom:4u}
.v .fn{font-size:40u}.v .ln{font-size:${last.length > 8 ? 104 : 124}u}
.v .hb{gap:24u;margin-top:10u}.v .hb .big{font-size:${(x.big?.length ?? 1) > 2 ? 200 : 260}u;text-shadow:7u 5u 0 var(--${side}-ph)}.v .hb .lbl{font-size:32u;margin-bottom:20u}
.v .ht{font-size:32u;margin-top:10u}
`;
  return shell(p, o, body, css, "paper", `hero${x.file}`);
}

function contrastCard(p: MatchPreview, o: PreviewRenderOptions, x: MatchPreview["extras"][number]): string {
  const maxLen = Math.max(x.left?.big.length ?? 1, x.right?.big.length ?? 1);
  const big = maxLen >= 6 ? 280 : maxLen >= 4 ? 340 : 440;
  const col = (side: PreviewSide, v?: { big: string; label: string }) =>
    `<div class="cc blk-${side}"><div class="lbl cn">${esc(upperName(p[side].name))}</div><b class="big cb" style="font-size:calc(${big}px*var(--s))">${esc(v?.big ?? "")}</b><div class="cl">${esc(v?.label ?? "")}</div></div>`;
  const body = `${x.title ? head(x.title, "", 160) : ""}<div class="cw">${col("home", x.left)}${col("away", x.right)}</div>${x.text ? `<div class="cx"><span class="hl">${esc(x.text)}</span></div>` : ""}`;
  const css = `
.head{margin-bottom:34u}
.cw{flex:1;display:grid;grid-template-columns:1.12fr 1fr;gap:34u;min-height:0}
.cc{display:flex;flex-direction:column;justify-content:flex-end;padding:40u 54u 46u;gap:10u}
.cc:nth-child(2){margin-top:70u}
.cn{font-size:40u}
.cb{line-height:.82}
.cl{font-size:50u;font-weight:600;line-height:1.15;max-width:900u}
.cx{margin-top:38u;font-size:58u;font-weight:600}
.v .cw{grid-template-columns:1fr;gap:24u}.v .cc{padding:28u 40u 30u}.v .cc:nth-child(2){margin-top:0;margin-left:80u}
.v .cn{font-size:30u}.v .cb{font-size:calc(${Math.round(big * 0.62)}px*var(--s)) !important}.v .cl{font-size:36u}.v .cx{font-size:40u;margin-top:30u}
`;
  return shell(p, o, body, css, "paper", `contrast${x.file}`);
}

/**
 * YouTube kapagi (Emre, 23.10.2026: "kapaklar yapay ve dandik"): iki yildiz oyuncunun buyuk fotografi kendi takim renginde,
 * ortada yirtik kagit seritte tek soru. Kucuk boyda (320 px) okunsun: en fazla uc kelime + takim adlari.
 */
function coverCard(p: MatchPreview, o: PreviewRenderOptions, spec: PreviewCardSpec): string {
  const [hp, ap] = spec.photos ?? [null, null];
  const seed = hash(`cover|${p.home.name}|${p.away.name}|${p.date}`);
  const r = rng(seed);
  const img = (ph: PreviewPhoto | null) => {
    const src = imgSrc(ph);
    return src ? `<img src="${src}" alt="" style="object-position:50% ${ph?.focusY ?? 14}%">` : "";
  };
  const body = `<div class="half hh blk-home"><div class="ph cp" style="--c:var(--home-ph)">${img(hp)}</div></div>
  <div class="half ah blk-away"><div class="ph cp" style="--c:var(--away-ph)">${img(ap)}</div></div>
  <div class="tn t1 blk-home"><span class="hd">${esc(upperName(p.home.name))}</span></div>
  <div class="tn t2 blk-away"><span class="hd">${esc(upperName(p.away.name))}</span></div>
  <div class="q" style="clip-path:${tornStrip(seed, 6)};transform:rotate(${(-2.5 + r()).toFixed(2)}deg)"><span class="hd">${esc(p.headline)}</span></div>
  ${p.time ? `<div class="when"><span class="stamp">${esc([p.day, p.time].filter(Boolean).join(" "))}</span></div>` : ""}`;
  const css = `
.mast,.rule{display:none}
.stage .body{left:0;right:0;top:0;bottom:0}
.half{position:absolute;top:0;bottom:0;overflow:hidden}
.hh{left:0;width:52%;clip-path:polygon(0 0,100% 0,92% 100%,0 100%)}
.ah{right:0;width:52%;clip-path:polygon(8% 0,100% 0,100% 100%,0 100%)}
.cp{left:0;right:0;top:0;bottom:0}
.ah .cp{left:8%}
.cp img{filter:grayscale(1) contrast(1.35) brightness(1.08)}
.tn{position:absolute;top:70u;padding:18u 34u 6u;z-index:6}
.tn .hd{font-size:96u}
.t1{left:70u;transform:rotate(-2deg)}.t2{right:70u;transform:rotate(2deg)}
.q{position:absolute;left:-60u;right:-60u;top:780u;height:400u;background:var(--paper);color:var(--ink);display:flex;align-items:center;justify-content:center;z-index:8}
.q .hd{font-size:330u;line-height:1;padding-top:20u}
.when{position:absolute;right:120u;bottom:70u;z-index:9;color:var(--paper);transform:rotate(-3deg)}
.when .stamp{font-size:64u;background:var(--ink);border-color:var(--ink);transform:none}
`;
  return shell(p, o, body, css, "ink", "cover");
}

function extraCard(p: MatchPreview, o: PreviewRenderOptions, spec: PreviewCardSpec): string {
  const x = p.extras[spec.index ?? 0];
  if (!x) return outroCard(p, o);
  if (x.kind === "hero") return heroCard(p, o, x, spec.photo ?? null);
  if (x.kind === "contrast") return contrastCard(p, o, x);
  return takeCard(p, o, x, spec.index ?? 0);
}

export function renderPreviewCardHtml(p: MatchPreview, spec: PreviewCardSpec, o: PreviewRenderOptions): string {
  switch (spec.kind) {
    case "extra":
      return extraCard(p, o, spec);
    case "cover":
      return coverCard(p, o, spec);
    case "vs":
      return vsCard(p, o);
    case "standings":
      return standingsCard(p, o);
    case "form":
      return formCard(p, o);
    case "h2h":
      return h2hCard(p, o);
    case "venue":
      return venueCard(p, o);
    case "absences":
      return absencesCard(p, o);
    case "lineups":
      return lineupsCard(p, o);
    case "tactics":
      return tacticsCard(p, o);
    case "scorers":
      return scorersCard(p, o);
    case "duel":
      return duelCard(p, o, spec);
    case "verdict":
      return verdictCard(p, o);
    case "outro":
      return outroCard(p, o);
  }
}
