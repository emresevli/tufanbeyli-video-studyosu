import { z } from "zod";
import { esc } from "@/lib/sports-cards";

/**
 * Court Lore tenis kartlari (24.10.2026): saf HTML/CSS, sports-graphics `renderHtmlCards` ile PNG olur.
 * Telif: yalniz yazi, skor, sekil ve kort rengi; mac/yayin goruntusu, turnuva/ATP/WTA logosu, AI yuz YOK.
 * Fotograf yalniz "photo" kartinda (Wikimedia Commons ozgur lisans, kartta atif cizilmez, 28.10.2026).
 * Kartlar projede `longform/tenis-kartlari.json` dosyasindan gelir (ajan senaryoyla birlikte yazar):
 *   { "brand": "Court Lore", "cards": [ { "file": "S01", "spec": { "kind": "hook", ... } }, ... ] }
 * Tasarim tabani 2560x1440 (yatay) ve 1080x1920 (dikey); px degerleri bu tabana gore (--s olcegi).
 */

export const TENNIS_SURFACES = ["clay", "grass", "hard", "indoor", "neutral"] as const;
export type TennisSurface = (typeof TENNIS_SURFACES)[number];

/** Kort rengi vurgu (marka altini ayri: --gold) */
export const SURFACE_COLOR: Record<TennisSurface, string> = {
  clay: "#C8572B",
  grass: "#4E8A3E",
  hard: "#2F6DB5",
  indoor: "#7A62B8",
  neutral: "#C9A24B",
};

const surface = z.enum(TENNIS_SURFACES).optional();
const player = z.object({ name: z.string().min(1).max(60), country: z.string().max(3).optional(), seed: z.string().max(6).optional() });
/** Set: [birinci oyuncu, ikinci oyuncu] ya da tie-break ile [a, b, kaybedenin tie-break puani] */
const setScore = z.union([z.tuple([z.number().int(), z.number().int()]), z.tuple([z.number().int(), z.number().int(), z.number().int()])]);

export const tennisCardSpecSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("hook"), big: z.string().min(1).max(24), line: z.string().max(120).optional(), kicker: z.string().max(80).optional(), sub: z.string().max(160).optional(), surface }),
  z.object({
    kind: z.literal("score"),
    event: z.string().max(60),
    round: z.string().max(40).optional(),
    date: z.string().max(40).optional(),
    players: z.tuple([player, player]),
    sets: z.array(setScore).min(1).max(5),
    winner: z.union([z.literal(0), z.literal(1)]),
    duration: z.string().max(30).optional(),
    note: z.string().max(140).optional(),
    surface,
  }),
  z.object({ kind: z.literal("stats"), title: z.string().max(70), items: z.array(z.object({ value: z.string().max(14), label: z.string().max(70) })).min(1).max(4), surface }),
  z.object({
    kind: z.literal("timeline"),
    title: z.string().max(70),
    items: z.array(z.object({ year: z.string().max(12), text: z.string().max(90), highlight: z.boolean().optional() })).min(2).max(8),
    surface,
  }),
  z.object({
    kind: z.literal("table"),
    title: z.string().max(70),
    kicker: z.string().max(80).optional(),
    columns: z.array(z.string().max(24)).min(2).max(5),
    rows: z.array(z.array(z.string().max(48))).min(1).max(10),
    highlight: z.number().int().min(0).optional(),
    surface,
  }),
  z.object({
    kind: z.literal("quote"),
    text: z.string().min(1).max(220),
    who: z.string().max(60),
    where: z.string().max(90).optional(),
    /** true: dogrudan alinti (tirnakli, en cok bir kisa cumle); false: dolayli anlatim */
    direct: z.boolean().optional(),
    surface,
  }),
  z.object({ kind: z.literal("chapter"), number: z.string().max(12).optional(), title: z.string().max(60), sub: z.string().max(120).optional(), surface }),
  z.object({
    kind: z.literal("photo"),
    /** Oyuncu adi (Wikimedia'dan aranir) */
    name: z.string().min(2).max(60),
    caption: z.string().max(120).optional(),
    surface,
  }),
]);
export type TennisCardSpec = z.infer<typeof tennisCardSpecSchema>;

/** YouTube kapagi (1280x720): dev rakam/kelime + ust satir + alt kanca + oyuncu fotografi (Wikimedia) */
export const tennisThumbnailSchema = z.object({
  big: z.string().min(1).max(12),
  top: z.string().max(40),
  bottom: z.string().max(28),
  /** Fotografi aranacak oyuncu (yoksa fotosuz) */
  photo: z.string().max(60).optional(),
});
export type TennisThumbnail = z.infer<typeof tennisThumbnailSchema>;

export const tennisDeckSchema = z.object({
  brand: z.string().max(40).default("Court Lore"),
  thumbnail: tennisThumbnailSchema.optional(),
  /** Ust seritte sag kunye (bos: kartin kendi bilgisi) */
  meta: z.string().max(80).optional(),
  cards: z
    .array(
      z.object({
        /** Sahne kodu: S01, S05a … (my-images dosya adi) */
        file: z.string().regex(/^S\d{2}[a-z]?$/),
        /** false: dikey (Shorts) uretilmez */
        vertical: z.boolean().optional(),
        spec: tennisCardSpecSchema,
      })
    )
    .min(1)
    .max(80),
});
export type TennisDeck = z.infer<typeof tennisDeckSchema>;

export interface TennisRenderOptions {
  width: number;
  height: number;
  fontCss?: string;
  brand?: string;
  meta?: string;
  /** photo karti icin: data URL + atif satiri (sunucu doldurur) */
  photo?: { dataUrl: string; credit: string; focusY?: number };
  /** iç kullanım: dikeyde içeriği ortala */
  middle?: boolean;
}

/** "7-6(5)" bicimi: tie-break puani kaybeden tarafin sayisinda */
export function formatSet(set: readonly number[]): { a: string; b: string; tb: string } {
  const [a, b, tb] = set;
  return { a: String(a), b: String(b), tb: tb === undefined ? "" : String(tb) };
}

/** "6-4 3-6 7-6(5)" — aciklama / test icin duz metin */
export function scoreLine(sets: ReadonlyArray<readonly number[]>): string {
  return sets
    .map((s) => {
      const f = formatSet(s);
      return `${f.a}-${f.b}${f.tb ? `(${f.tb})` : ""}`;
    })
    .join(" ");
}

const NOISE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.5 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`
  );

/*
 * Kimlik: gece kortu. Murekkep zemin (#0E100F), krem yazi (#EFE8DA), marka altini (#C9A24B, Court Lore logosu), kort rengi vurgu.
 * Impact manset, Bahnschrift govde, Consolas kunye — kanal ailesiyle ayni dil, kendi renkleriyle. Kort cizgisi motifi (ince beyaz cizgiler).
 */
const BASE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:var(--w);height:var(--h);overflow:hidden;background:#0E100F}
body{font-family:"TVS Sans","Bahnschrift","Segoe UI",Arial,sans-serif;color:#EFE8DA;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
.stage{position:relative;width:var(--w);height:var(--h);overflow:hidden;background:#0E100F}
.court{position:absolute;inset:0;pointer-events:none;opacity:.10}
.court i{position:absolute;background:#EFE8DA}
.noise{position:absolute;inset:0;background-image:url("${NOISE}");background-size:calc(240px*var(--s));opacity:.06;mix-blend-mode:screen;z-index:40;pointer-events:none}
.content{position:absolute;inset:0;padding:calc(220px*var(--s)) calc(160px*var(--s)) calc(130px*var(--s));display:flex;flex-direction:column;z-index:5}
.topbar{position:absolute;left:calc(160px*var(--s));right:calc(160px*var(--s));top:calc(70px*var(--s));display:flex;align-items:baseline;justify-content:space-between;gap:calc(30px*var(--s));
  padding-bottom:calc(16px*var(--s));border-bottom:calc(4px*var(--s)) solid var(--gold);z-index:8;
  font-family:Consolas,"Courier New",monospace;font-size:calc(31px*var(--s));letter-spacing:.05em;text-transform:uppercase;color:rgba(239,232,218,.78)}
.brand{font-family:"TVS Sans";font-weight:700;font-stretch:75%;font-size:calc(42px*var(--s));letter-spacing:.12em;color:var(--gold)}
.meta{text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:68%}
.h1{font-family:Impact,"Haettenschweiler","TVS Sans",sans-serif;font-weight:400;line-height:.9;text-transform:uppercase;letter-spacing:.005em}
.label{font-family:"TVS Sans";font-weight:700;font-stretch:75%;font-size:calc(38px*var(--s));letter-spacing:.1em;text-transform:uppercase;color:var(--acc)}
.muted{color:rgba(239,232,218,.66)}
.mono{font-family:Consolas,"Courier New",monospace}
.bar{width:calc(180px*var(--s));height:calc(14px*var(--s));background:var(--acc)}
.v .content{padding:calc(230px*var(--s)) calc(72px*var(--s)) calc(200px*var(--s))}
.v.mid .content{justify-content:center}
.v .topbar{left:calc(72px*var(--s));right:calc(72px*var(--s));top:calc(90px*var(--s));font-size:calc(28px*var(--s))}
`;

/** Kort cizgileri (motif): yatayda tam kort ust gorunusu, dikeyde yarim */
function courtLines(): string {
  const lines = [
    // dis cizgi
    "left:8%;right:8%;top:14%;height:3px",
    "left:8%;right:8%;bottom:10%;height:3px",
    "left:8%;top:14%;bottom:10%;width:3px",
    "right:8%;top:14%;bottom:10%;width:3px",
    // file
    "left:50%;top:10%;bottom:6%;width:6px",
    // servis cizgileri
    "left:27%;top:24%;bottom:20%;width:3px",
    "right:27%;top:24%;bottom:20%;width:3px",
    "left:27%;right:27%;top:calc(50% + 2%);height:3px",
    "left:8%;right:8%;top:24%;height:3px",
    "left:8%;right:8%;bottom:20%;height:3px",
  ];
  return `<div class="court">${lines.map((l) => `<i style="${l}"></i>`).join("")}</div>`;
}

function shell(opts: TennisRenderOptions, acc: string, body: string, css = "", meta?: string): string {
  const vertical = opts.height > opts.width;
  const s = vertical ? opts.width / 1080 : opts.height / 1440;
  const right = meta ?? opts.meta ?? "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${opts.fontCss ?? ""}
:root{--w:${opts.width}px;--h:${opts.height}px;--s:${s};--acc:${acc};--gold:#C9A24B}
${BASE_CSS}
${css}</style></head><body><div class="stage ${vertical ? "v" : "h"}${opts.middle ? " mid" : ""}">${courtLines()}<div class="noise"></div>
<div class="topbar"><span class="brand">${esc((opts.brand || "Court Lore").toUpperCase())}</span><span class="meta">${esc(right)}</span></div>
<div class="content">${body}</div></div></body></html>`;
}

function accentOf(spec: { surface?: TennisSurface }): string {
  return SURFACE_COLOR[spec.surface ?? "neutral"];
}

/** Uzun manset icin punto: karakter sayisina gore kucultur */
function fit(base: number, text: string, perChar: number): number {
  return Math.min(base, Math.floor(perChar / Math.max(text.length, 1)));
}

function hookCard(spec: Extract<TennisCardSpec, { kind: "hook" }>, opts: TennisRenderOptions): string {
  const vertical = opts.height > opts.width;
  const bigSize = vertical ? fit(560, spec.big, 1900) : fit(820, spec.big, 3600);
  const body = `<div class="wrap">
    ${spec.kicker ? `<div class="label">${esc(spec.kicker)}</div>` : ""}
    <div class="big h1">${esc(spec.big)}</div>
    ${spec.line ? `<div class="line h1">${esc(spec.line)}</div>` : ""}
    ${spec.sub ? `<div class="sub muted">${esc(spec.sub)}</div>` : ""}
  </div>`;
  const css = `
.wrap{margin:auto 0;display:flex;flex-direction:column;gap:calc(26px*var(--s))}
.big{font-size:calc(${bigSize}px*var(--s));line-height:.82;color:#EFE8DA;text-shadow:calc(14px*var(--s)) calc(14px*var(--s)) 0 var(--acc)}
.line{font-size:calc(${vertical ? 110 : 150}px*var(--s));max-width:92%;color:#EFE8DA}
.sub{font-size:calc(${vertical ? 40 : 52}px*var(--s));max-width:80%;line-height:1.3}
.label{font-size:calc(${vertical ? 40 : 46}px*var(--s))}
`;
  return shell(opts, accentOf(spec), body, css);
}

function scoreCard(spec: Extract<TennisCardSpec, { kind: "score" }>, opts: TennisRenderOptions): string {
  const vertical = opts.height > opts.width;
  const row = (i: 0 | 1) => {
    const p = spec.players[i];
    const won = spec.winner === i;
    const cells = spec.sets
      .map((s) => {
        const f = formatSet(s);
        const mine = i === 0 ? f.a : f.b;
        const theirs = i === 0 ? f.b : f.a;
        const tookSet = Number(mine) > Number(theirs);
        // tie-break puani kaybedenin hucresinde kucuk
        const tb = f.tb && !tookSet ? `<sup>${esc(f.tb)}</sup>` : "";
        return `<span class="cell${tookSet ? " w" : ""}">${esc(mine)}${tb}</span>`;
      })
      .join("");
    return `<div class="row${won ? " won" : ""}"><span class="pn">${won ? '<b class="tick"></b>' : '<b class="sp"></b>'}<span class="nm h1">${esc(p.name)}</span>${p.country ? `<span class="cc mono">${esc(p.country)}</span>` : ""}${p.seed ? `<span class="cc mono">[${esc(p.seed)}]</span>` : ""}</span><span class="cells">${cells}</span></div>`;
  };
  const head = [spec.round, spec.date].filter(Boolean).join(" · ");
  const body = `<div class="ev">
      <div class="label">${esc(head)}</div>
      <div class="evname h1">${esc(spec.event)}</div>
    </div>
    <div class="board">${row(0)}${row(1)}</div>
    <div class="foot mono">${[spec.duration ? `Duration ${esc(spec.duration)}` : "", spec.note ? esc(spec.note) : ""].filter(Boolean).join(" · ")}</div>`;
  const longest = Math.max(spec.players[0].name.length, spec.players[1].name.length, 6);
  const css = `
.content{justify-content:center;gap:calc(${vertical ? 60 : 56}px*var(--s))}
.evname{font-size:calc(${vertical ? fit(150, spec.event, 1700) : fit(190, spec.event, 3800)}px*var(--s));margin-top:calc(10px*var(--s))}
.board{display:flex;flex-direction:column;border-top:calc(6px*var(--s)) solid #EFE8DA;border-bottom:calc(6px*var(--s)) solid #EFE8DA}
.row{display:flex;align-items:center;justify-content:space-between;gap:calc(30px*var(--s));padding:calc(${vertical ? 34 : 40}px*var(--s)) 0;color:rgba(239,232,218,.5)}
.row+.row{border-top:calc(3px*var(--s)) solid rgba(239,232,218,.25)}
.row.won{color:#EFE8DA}
.pn{display:flex;align-items:center;gap:calc(26px*var(--s));min-width:0}
.nm{font-size:calc(${vertical ? fit(110, "x".repeat(longest), 1000) : fit(150, "x".repeat(longest), 2200)}px*var(--s));white-space:nowrap}
.cc{font-size:calc(${vertical ? 30 : 38}px*var(--s));opacity:.8}
.tick,.sp{display:inline-block;width:calc(${vertical ? 26 : 34}px*var(--s));height:calc(${vertical ? 26 : 34}px*var(--s));flex:none}
.tick{background:var(--acc)}
.cells{display:flex;gap:calc(${vertical ? 18 : 26}px*var(--s))}
.cell{font-family:Impact,"TVS Sans",sans-serif;font-size:calc(${vertical ? 96 : 150}px*var(--s));width:calc(${vertical ? 78 : 118}px*var(--s));text-align:center;line-height:1;position:relative}
.cell.w{color:#EFE8DA}.row.won .cell:not(.w){color:rgba(239,232,218,.5)}.row:not(.won) .cell.w{color:#EFE8DA}
.cell sup{font-family:Consolas,monospace;font-size:calc(${vertical ? 30 : 44}px*var(--s));position:absolute;top:0;right:calc(-${vertical ? 8 : 12}px*var(--s))}
.foot{font-size:calc(${vertical ? 30 : 40}px*var(--s));color:rgba(239,232,218,.72)}
${vertical ? ".row{flex-direction:column;align-items:flex-start;gap:calc(18px*var(--s))}" : ""}
`;
  return shell(opts, accentOf(spec), body, css, spec.event);
}

function statsCard(spec: Extract<TennisCardSpec, { kind: "stats" }>, opts: TennisRenderOptions): string {
  const vertical = opts.height > opts.width;
  const n = spec.items.length;
  const body = `<div class="title h1">${esc(spec.title)}</div><div class="bar"></div>
    <div class="grid">${spec.items
      .map((it) => `<div class="it"><div class="val h1">${esc(it.value)}</div><div class="lb">${esc(it.label)}</div></div>`)
      .join("")}</div>`;
  const valSize = vertical ? 260 : n <= 2 ? 360 : n === 3 ? 300 : 240;
  const css = `
.title{font-size:calc(${vertical ? fit(120, spec.title, 1500) : fit(150, spec.title, 3600)}px*var(--s));margin-bottom:calc(24px*var(--s))}
.grid{margin-top:${vertical ? `calc(60px*var(--s))` : `auto`};display:grid;grid-template-columns:${vertical ? "1fr" : `repeat(${n},1fr)`};gap:calc(${vertical ? 50 : 60}px*var(--s))}
.it{border-top:calc(5px*var(--s)) solid #EFE8DA;padding-top:calc(22px*var(--s))}
.val{font-size:calc(${valSize}px*var(--s));line-height:.9;color:#EFE8DA}
.it:first-child .val{color:var(--acc)}
.lb{font-size:calc(${vertical ? 40 : 46}px*var(--s));font-weight:700;font-stretch:75%;line-height:1.2;margin-top:calc(12px*var(--s));color:rgba(239,232,218,.82)}
`;
  return shell({ ...opts, middle: true }, accentOf(spec), body, css);
}

function timelineCard(spec: Extract<TennisCardSpec, { kind: "timeline" }>, opts: TennisRenderOptions): string {
  const vertical = opts.height > opts.width;
  const body = `<div class="title h1">${esc(spec.title)}</div><div class="bar"></div>
    <div class="tl">${spec.items
      .map((it) => `<div class="ev${it.highlight ? " hi" : ""}"><span class="yr h1">${esc(it.year)}</span><span class="dot"></span><span class="tx">${esc(it.text)}</span></div>`)
      .join("")}</div>`;
  const n = spec.items.length;
  const css = `
.title{font-size:calc(${vertical ? fit(120, spec.title, 1500) : fit(140, spec.title, 3600)}px*var(--s));margin-bottom:calc(24px*var(--s))}
.tl{margin-top:calc(${vertical ? 70 : 60}px*var(--s));display:flex;flex-direction:column;gap:calc(${vertical ? 34 : n > 6 ? 18 : 28}px*var(--s));position:relative}
.ev{display:grid;grid-template-columns:calc(${vertical ? 200 : 260}px*var(--s)) calc(40px*var(--s)) 1fr;align-items:center;gap:calc(26px*var(--s));color:rgba(239,232,218,.72)}
.yr{font-size:calc(${vertical ? (n > 5 ? 76 : 96) : n > 6 ? 78 : n > 4 ? 96 : 130}px*var(--s));text-align:right}
.dot{width:calc(26px*var(--s));height:calc(26px*var(--s));border:calc(5px*var(--s)) solid rgba(239,232,218,.7);justify-self:center}
.tx{font-size:calc(${vertical ? (n > 5 ? 42 : 50) : n > 6 ? 46 : n > 4 ? 56 : 72}px*var(--s));font-weight:700;font-stretch:75%;line-height:1.2}
.ev.hi{color:#EFE8DA}.ev.hi .yr{color:var(--acc)}.ev.hi .dot{background:var(--acc);border-color:var(--acc)}
`;
  return shell({ ...opts, middle: true }, accentOf(spec), body, css);
}

function tableCard(spec: Extract<TennisCardSpec, { kind: "table" }>, opts: TennisRenderOptions): string {
  const vertical = opts.height > opts.width;
  const cols = spec.columns.length;
  const n = spec.rows.length;
  const tmpl = vertical
    ? `repeat(${cols},auto)`
    : spec.columns.map((_, i) => (i === 0 && cols > 2 ? "auto" : i === 1 ? "1fr" : "auto")).join(" ");
  const cells = spec.rows
    .map((r, i) => r.slice(0, cols).map((c, j) => `<div class="c${spec.highlight === i ? " hi" : ""}${j === 1 ? " main" : ""}">${esc(c)}</div>`).join(""))
    .join("");
  const body = `${spec.kicker ? `<div class="label">${esc(spec.kicker)}</div>` : ""}<div class="title h1">${esc(spec.title)}</div>
    <div class="tb">${spec.columns.map((c) => `<div class="hd">${esc(c)}</div>`).join("")}${cells}</div>`;
  const fs = vertical ? (n > 7 ? 34 : n > 4 ? 40 : 46) : n > 7 ? 50 : n > 4 ? 62 : 80;
  const css = `
.title{font-size:calc(${vertical ? fit(110, spec.title, 1500) : fit(140, spec.title, 3600)}px*var(--s));margin:calc(10px*var(--s)) 0 calc(${vertical ? 40 : 50}px*var(--s))}
.tb{display:grid;grid-template-columns:${tmpl};column-gap:calc(${vertical ? 26 : 60}px*var(--s));border-top:calc(6px*var(--s)) solid #EFE8DA}
.hd{font-family:Consolas,monospace;font-size:calc(${vertical ? 26 : 32}px*var(--s));text-transform:uppercase;letter-spacing:.06em;color:var(--acc);padding:calc(16px*var(--s)) 0;border-bottom:calc(3px*var(--s)) solid rgba(239,232,218,.3)}
.c{font-size:calc(${fs}px*var(--s));font-weight:700;font-stretch:75%;padding:calc(${vertical ? 14 : n > 7 ? 12 : n > 4 ? 18 : 30}px*var(--s)) 0;border-bottom:calc(2px*var(--s)) solid rgba(239,232,218,.14);color:rgba(239,232,218,.82);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.c.main{color:#EFE8DA}
.c.hi{color:#0E100F;background:var(--acc)}
`;
  return shell({ ...opts, middle: true }, accentOf(spec), body, css);
}

function quoteCard(spec: Extract<TennisCardSpec, { kind: "quote" }>, opts: TennisRenderOptions): string {
  const vertical = opts.height > opts.width;
  const direct = spec.direct === true;
  const text = direct ? `“${spec.text}”` : spec.text;
  const size = vertical ? fit(92, text, 9000) : fit(120, text, 21000);
  const body = `<div class="label">${direct ? "In their words" : "What they said"}</div>
    <div class="q${direct ? " d" : ""}">${esc(text)}</div>
    <div class="who"><span class="h1">${esc(spec.who)}</span>${spec.where ? `<span class="mono muted">${esc(spec.where)}</span>` : ""}</div>`;
  const css = `
.content{justify-content:center;gap:calc(50px*var(--s))}
.q{font-size:calc(${Math.max(size, vertical ? 54 : 70)}px*var(--s));font-weight:700;font-stretch:80%;line-height:1.16;max-width:${vertical ? "100%" : "88%"};border-left:calc(14px*var(--s)) solid var(--acc);padding-left:calc(50px*var(--s))}
.q.d{font-family:Georgia,"Times New Roman",serif;font-weight:400;font-style:italic;font-stretch:100%}
.who{display:flex;flex-direction:${vertical ? "column" : "row"};align-items:${vertical ? "flex-start" : "baseline"};gap:calc(20px*var(--s) ) calc(34px*var(--s));padding-left:calc(64px*var(--s))}
.who .h1{font-size:calc(${vertical ? 76 : 96}px*var(--s));color:var(--gold)}
.who .mono{font-size:calc(${vertical ? 30 : 38}px*var(--s))}
`;
  return shell(opts, accentOf(spec), body, css);
}

function chapterCard(spec: Extract<TennisCardSpec, { kind: "chapter" }>, opts: TennisRenderOptions): string {
  const vertical = opts.height > opts.width;
  const body = `<div class="wrap">${spec.number ? `<div class="num h1">${esc(spec.number)}</div>` : ""}
    <div class="t h1">${esc(spec.title)}</div>${spec.sub ? `<div class="sub muted">${esc(spec.sub)}</div>` : ""}</div>`;
  const css = `
.wrap{margin:auto 0;display:flex;flex-direction:column;gap:calc(20px*var(--s))}
.num{font-size:calc(${vertical ? 120 : 150}px*var(--s));color:var(--acc)}
.t{font-size:calc(${vertical ? fit(170, spec.title, 1700) : fit(260, spec.title, 4300)}px*var(--s));line-height:.88}
.sub{font-size:calc(${vertical ? 42 : 56}px*var(--s));max-width:80%;line-height:1.3;margin-top:calc(20px*var(--s))}
`;
  return shell(opts, accentOf(spec), body, css, "");
}

function photoCard(spec: Extract<TennisCardSpec, { kind: "photo" }>, opts: TennisRenderOptions): string {
  const vertical = opts.height > opts.width;
  const ph = opts.photo;
  const body = `${ph ? `<div class="ph" style="background-image:url('${ph.dataUrl}');background-position:50% ${ph.focusY ?? 25}%"></div>` : ""}
    <div class="txt"><div class="nm h1">${esc(spec.name)}</div>${spec.caption ? `<div class="cap">${esc(spec.caption)}</div>` : ""}</div>`;
  const css = vertical
    ? `
.content{padding:0}
.ph{position:absolute;left:0;right:0;top:calc(180px*var(--s));height:calc(1080px*var(--s));background-size:cover;filter:grayscale(.25) contrast(1.05)}
.ph::after{content:"";position:absolute;left:0;right:0;bottom:0;height:30%;background:linear-gradient(transparent,#0E100F)}
.txt{position:absolute;left:calc(72px*var(--s));right:calc(72px*var(--s));top:calc(1300px*var(--s))}
.nm{font-size:calc(${fit(150, spec.name, 1500)}px*var(--s));border-bottom:calc(10px*var(--s)) solid var(--acc);padding-bottom:calc(16px*var(--s));display:inline-block}
.cap{font-size:calc(44px*var(--s));font-weight:700;font-stretch:75%;margin-top:calc(26px*var(--s));line-height:1.25}
`
    : `
.content{padding:0}
.ph{position:absolute;right:0;top:0;bottom:0;width:48%;background-size:cover;filter:grayscale(.25) contrast(1.05)}
.ph::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#0E100F 0%,rgba(14,16,15,0) 35%)}
.txt{position:absolute;left:calc(160px*var(--s));width:46%;bottom:calc(200px*var(--s))}
.nm{font-size:calc(${fit(230, spec.name, 3000)}px*var(--s));border-bottom:calc(12px*var(--s)) solid var(--acc);padding-bottom:calc(20px*var(--s));display:inline-block}
.cap{font-size:calc(58px*var(--s));font-weight:700;font-stretch:75%;margin-top:calc(34px*var(--s));line-height:1.25;max-width:95%}
`;
  return shell(opts, accentOf(spec), body, css);
}

export function renderTennisCardHtml(spec: TennisCardSpec, opts: TennisRenderOptions): string {
  switch (spec.kind) {
    case "hook":
      return hookCard(spec, opts);
    case "score":
      return scoreCard(spec, opts);
    case "stats":
      return statsCard(spec, opts);
    case "timeline":
      return timelineCard(spec, opts);
    case "table":
      return tableCard(spec, opts);
    case "quote":
      return quoteCard(spec, opts);
    case "chapter":
      return chapterCard(spec, opts);
    case "photo":
      return photoCard(spec, opts);
  }
}

/**
 * Kapak (Court Lore kimligi v3: siyah, top sarisi #DCFF3A, toprak #E0612F golge, yorunge kavisi). Tasarim tabani 1280x720,
 * --s ile buyutulur (2560x1440'ta render edilip 1280x720'ye kucultulur). Desteden yoksa S01 hook kartindan turetilir.
 */
export function tennisThumbnailHtml(
  t: TennisThumbnail,
  opts: { width: number; height: number; fontCss?: string; photo?: { dataUrl: string; credit: string } }
): string {
  const s = opts.height / 720;
  const big = esc(t.big);
  const bigSize = Math.min(300, Math.floor(1900 / Math.max(t.big.length, 3)));
  const ph = opts.photo;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${opts.fontCss ?? ""}
:root{--s:${s}}
*{margin:0;padding:0;box-sizing:border-box}
body{width:${opts.width}px;height:${opts.height}px;background:#060707;position:relative;overflow:hidden;font-family:"TVS Sans",Bahnschrift,sans-serif}
.ph{position:absolute;right:calc(-40px*var(--s));top:0;bottom:0;width:calc(640px*var(--s));background-position:30% 12%;background-size:cover;filter:grayscale(1) contrast(1.15) brightness(1.05)}
.tint{position:absolute;right:calc(-40px*var(--s));top:0;bottom:0;width:calc(640px*var(--s));background:linear-gradient(180deg,rgba(224,97,47,.35),rgba(224,97,47,.6));mix-blend-mode:multiply}
.fade{position:absolute;inset:0;background:linear-gradient(90deg,#060707 0%,#060707 44%,rgba(6,7,7,.2) 62%,rgba(6,7,7,0) 75%)}
.arc{position:absolute;inset:0}
.txt{position:absolute;left:calc(56px*var(--s));top:calc(96px*var(--s));width:calc(${ph ? 760 : 1160}px*var(--s))}
.top{font-weight:700;font-stretch:75%;font-size:calc(46px*var(--s));letter-spacing:.08em;text-transform:uppercase;color:#DCFF3A}
.big{font-family:Impact,sans-serif;font-size:calc(${bigSize}px*var(--s));line-height:.86;color:#F4F1E8;letter-spacing:-.01em;text-shadow:calc(10px*var(--s)) calc(10px*var(--s)) 0 #E0612F;margin-top:calc(8px*var(--s));white-space:nowrap}
.bottom{font-family:Impact,sans-serif;font-size:calc(84px*var(--s));line-height:.95;color:#F4F1E8;text-transform:uppercase;margin-top:calc(22px*var(--s))}
.brand{position:absolute;left:calc(56px*var(--s));bottom:calc(36px*var(--s));font-weight:700;font-stretch:75%;font-size:calc(28px*var(--s));letter-spacing:.2em;color:rgba(244,241,232,.8)}
.brand b{color:#DCFF3A}
</style></head><body>
${ph ? `<div class="ph" style="background-image:url('${ph.dataUrl}')"></div><div class="tint"></div><div class="fade"></div>` : ""}
<svg class="arc" width="${opts.width}" height="${opts.height}" viewBox="0 0 1280 720"><path d="M -40 700 C 300 40, 900 -20, 1320 420" fill="none" stroke="#DCFF3A" stroke-opacity=".55" stroke-width="5"/></svg>
<div class="txt"><div class="top">${esc(t.top)}</div><div class="big">${big}</div><div class="bottom">${esc(t.bottom)}</div></div>
<div class="brand"><b>&#9679;</b> COURT LORE</div>
</body></html>`;
}

/** Desteden kapak bilgisi: deck.thumbnail, yoksa S01 hook karti + ilk fotograf karti */
export function deckThumbnail(deck: TennisDeck): TennisThumbnail | null {
  if (deck.thumbnail) return deck.thumbnail;
  const hook = deck.cards.find((c) => c.spec.kind === "hook")?.spec as Extract<TennisCardSpec, { kind: "hook" }> | undefined;
  if (!hook) return null;
  const photo = deck.cards.find((c) => c.spec.kind === "photo")?.spec as Extract<TennisCardSpec, { kind: "photo" }> | undefined;
  const bottom = (hook.line || "").replace(/[.]+$/, "");
  return { big: hook.big.slice(0, 12), top: (hook.kicker || deck.brand).slice(0, 40), bottom: bottom.slice(0, 28), photo: photo?.name };
}

/** Atif satiri verisi (kayit icin; kartin/kapagin UZERINE CIZILMEZ, 28.10.2026) */
export function tennisPhotoCredit(meta: { author: string; license: string }): string {
  const a = (meta.author || "").trim() || "Unknown author";
  return `Photo: ${a.length > 48 ? `${a.slice(0, 47).trimEnd()}…` : a} · ${meta.license} · Wikimedia Commons`;
}

/**
 * Shorts tarifini Court Lore'a uygun yapar: yazarin sahne basina verdigi baslik (tenis-ek.json "shorts": {"S04": "..."}),
 * Bant = sahne basligi oldugundan sahne koduna eslenir; "history shorts" etiketi ve eksik hashtag satiri duzeltilir.
 */
export function polishTennisShortsSpec(
  spec: string,
  script: string,
  titles: Record<string, string>,
  opts: { tagReplace?: string; hashtags?: string } = {}
): string {
  const norm = (s: string) => s.toLowerCase().replace(/\|/g, " ").replace(/^(chapter\s+[ivxlc\d]+|epilogue|prologue)\s*:\s*/i, "").replace(/[^a-z0-9]+/g, " ").trim();
  const scenes = [...script.matchAll(/^\s*##\s*\[(S\d{2})\]\s*(.+)$/gm)].map((m) => ({ code: m[1], title: norm(m[2]) }));
  return spec
    .split(/(?=^### )/m)
    .map((block) => {
      const band = /^Bant:\s*(.+)$/m.exec(block)?.[1] ?? "";
      const code = scenes.find((s) => s.title === norm(band))?.code;
      let out = block.replace(/history shorts/g, opts.tagReplace ?? "tennis history, tennis shorts, court lore");
      if (code && titles[code]) out = out.replace(/^Başlık: .*$/m, `Başlık: ${titles[code].replace(/\s*#shorts\s*$/i, "")} #shorts`);
      if (/^### /.test(out) && !/#Shorts/.test(out)) out = out.replace(/\s*$/, "\n\n#Tennis #TennisHistory #CourtLore #Shorts\n\n");
      return out;
    })
    .join("");
}
