import {
  effectiveMoments,
  foldKey,
  formatNumberTr,
  manOfTheMatch,
  minuteValue,
  otherSide,
  shortName,
  sortedRatings,
  teamOf,
  type LineupPlayer,
  type Side,
  type SportsMatch,
  type SportsTeam,
} from "@/lib/sports-match";
import { SPORTS_CHAPTERS, type PhotoCardPlayer, type SportsCardSpec } from "@/lib/sports-script";

/**
 * Spor grafik kartlari: saf HTML/CSS (Playwright ekran goruntusu alir).
 * Metin, sayi, sekil ve takim renkleri — arma / logo YOK. Fotograf yalniz "player"/"duo" kartlarinda ve
 * yalniz Wikimedia Commons'taki ozgur lisansli oyuncu fotograflari (atif kartta YOK; yalniz zorunlu lisanslar aciklamada, 28.10.2026).
 * Tasarim tabani 2560x1440 (yatay) ve 1080x1920 (dikey); px degerleri bu tabana gore.
 */

export interface CardRenderOptions {
  width: number;
  height: number;
  /** @font-face css (sunucu gomulu yazi tipini verir); yoksa sistem yazi tipi */
  fontCss?: string;
}

export function esc(text: unknown): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function luminance(hexColor: string): number {
  const h = hexColor.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Renk zemininde okunur yazi rengi */
export function inkOn(bg: string): string {
  return luminance(bg) > 0.42 ? "#0B0F17" : "#FFFFFF";
}

/** Koyu zeminde gorunur takim rengi: cok koyu birincil renkse ikinciyi kullan. */
function visibleColor(team: SportsTeam): string {
  if (luminance(team.primary) > 0.035) return team.primary;
  if (luminance(team.secondary) > 0.035) return team.secondary;
  return "#9AA4B2";
}

export function ratingColor(r: number): string {
  if (r >= 8) return "#16C784";
  if (r >= 7) return "#7BD148";
  if (r >= 6) return "#F5B700";
  if (r >= 5) return "#F28C28";
  return "#E5484D";
}

function teamVars(match: SportsMatch): string {
  const h = match.home;
  const a = match.away;
  return [
    `--home:${h.primary}`,
    `--home2:${h.secondary}`,
    `--home-ink:${inkOn(h.primary)}`,
    `--home-vis:${visibleColor(h)}`,
    `--away:${a.primary}`,
    `--away2:${a.secondary}`,
    `--away-ink:${inkOn(a.primary)}`,
    `--away-vis:${visibleColor(a)}`,
    `--accent:${match.brand.accent}`,
    `--accent2:${match.brand.accent2}`,
    `--accent-ink:${inkOn(match.brand.accent)}`,
  ].join(";");
}

const NOISE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`
  );

/*
 * Tema (Emre, 23.10.2026: eski stadyum isigi + cim + cam kutu "yapay zeka gibi"): mac onu kartlariyla ayni "mac gunu gazetesi" dili.
 * Murekkep zemin + tane dokusu, Impact manset, Bahnschrift govde, Consolas kunye; isik huzmesi, cim, vinyet, parilti, yuvarlak kutu yok.
 * Kart govdelerindeki eski sinif adlari (glass, pill, slab ...) burada yeni goruse cevrilir.
 */
export const BASE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:var(--w);height:var(--h);overflow:hidden;background:#151413}
body{font-family:"TVS Sans","Bahnschrift","Segoe UI","Arial",sans-serif;color:#EAE4D7;-webkit-font-smoothing:antialiased;font-kerning:normal;font-variant-numeric:tabular-nums}
.stage{position:relative;width:var(--w);height:var(--h);overflow:hidden;background:#151413}
.beams,.turf,.vignette{display:none}
.noise{position:absolute;inset:0;background-image:url("${NOISE}");background-size:calc(240px*var(--s));opacity:.07;mix-blend-mode:screen;z-index:40;pointer-events:none}
.content{position:absolute;inset:0;padding:calc(200px*var(--s)) calc(160px*var(--s)) calc(120px*var(--s));display:flex;flex-direction:column}
.topbar{position:absolute;left:calc(160px*var(--s));right:calc(160px*var(--s));top:calc(70px*var(--s));display:flex;align-items:baseline;justify-content:space-between;gap:calc(30px*var(--s));
  padding-bottom:calc(16px*var(--s));border-bottom:calc(4px*var(--s)) solid #EAE4D7;
  font-family:Consolas,"Courier New",monospace;font-size:calc(31px*var(--s));letter-spacing:.04em;text-transform:uppercase;color:rgba(234,228,215,.8);font-weight:400;z-index:8}
.tag{display:inline-flex;align-items:baseline;gap:calc(18px*var(--s));flex-direction:row-reverse}
.pill{background:none;color:rgba(234,228,215,.72);padding:0;font-weight:400;letter-spacing:.04em;display:inline-block}
.pill>span{display:inline-block}
.brandname{font-family:"TVS Sans";font-weight:700;font-stretch:75%;font-size:calc(40px*var(--s));letter-spacing:.03em;color:#EAE4D7}
.meta{text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:70%}
.bottomline{display:none}
.h1{font-family:Impact,"Haettenschweiler","TVS Sans",sans-serif;font-weight:400;line-height:.9;letter-spacing:.004em;text-transform:uppercase}
.label{font-family:"TVS Sans";font-size:calc(36px*var(--s));font-weight:700;font-stretch:75%;letter-spacing:.08em;text-transform:uppercase;color:rgba(234,228,215,.68)}
.muted{color:rgba(234,228,215,.68)}
.num{font-variant-numeric:tabular-nums}
.glass{background:rgba(234,228,215,.045);border:0;border-top:calc(5px*var(--s)) solid #EAE4D7;border-radius:0;box-shadow:none}
.title-row{display:flex;align-items:flex-end;justify-content:space-between;gap:calc(40px*var(--s));margin-bottom:calc(44px*var(--s))}
.title-row .h1{font-size:calc(150px*var(--s))}
.chip{display:inline-flex;align-items:center;gap:calc(14px*var(--s));font-weight:700;font-stretch:75%;font-size:calc(42px*var(--s))}
.sw{display:inline-block;width:calc(20px*var(--s));height:calc(44px*var(--s));border-radius:0;transform:none}
.ell{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`;

function shell(
  match: SportsMatch,
  opts: CardRenderOptions,
  body: string,
  css = "",
  topRight?: string
): string {
  const vertical = opts.height > opts.width;
  const s = vertical ? opts.width / 1080 : opts.height / 1440;
  const brand = match.brand.name
    ? `<span class="brandname">${esc(match.brand.name)}</span>`
    : "";
  const meta = topRight ?? [match.competition, match.date].filter(Boolean).join(" · ");
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${opts.fontCss ?? ""}
:root{--w:${opts.width}px;--h:${opts.height}px;--s:${s};${teamVars(match)}}
${BASE_CSS}
${vertical ? ".content{padding:calc(200px*var(--s)) calc(70px*var(--s)) calc(180px*var(--s))}.topbar{left:calc(70px*var(--s));right:calc(70px*var(--s));top:calc(90px*var(--s));font-size:calc(30px*var(--s))}" : ""}
${css}</style></head><body><div class="stage ${vertical ? "v" : "h"}"><div class="beams"></div><div class="turf"></div><div class="noise"></div><div class="vignette"></div>
<div class="topbar"><div class="tag"><span class="pill"><span>MAÇ SONU</span></span>${brand}</div><div class="meta">${esc(meta)}</div></div>
<div class="content">${body}</div><div class="bottomline"></div></div></body></html>`;
}

// ---------------------------------------------------------------------------
// Kart govdeleri

function goalsList(match: SportsMatch, side: Side): string {
  const goals = match.goals.filter((g) => g.team === side);
  if (!goals.length) return "";
  return goals
    .map(
      (g) =>
        `<div class="gl"><span class="gm num">${esc(g.minute)}'</span><span class="ell">${esc(g.player)}${g.penalty ? " (P)" : ""}${g.ownGoal ? " (KK)" : ""}</span></div>`
    )
    .join("");
}

function scoreCard(match: SportsMatch, opts: CardRenderOptions): string {
  // Iki takim rengi bandi, sonuc kagit seritte (eski yuvarlak "rozetler" arma gibi duruyordu).
  const ht = match.halftime ? `İY ${match.halftime.home}-${match.halftime.away}` : "";
  const band = (side: Side) => {
    const t = teamOf(match, side);
    return `<div class="band ${side}"><div class="tname h1">${esc(upperName(t.name))}</div><div class="goals">${goalsList(match, side)}</div></div>`;
  };
  const body = `${band("home")}${band("away")}
    <div class="strip"><div class="score h1"><span>${match.score.home}</span><i>–</i><span>${match.score.away}</span></div>
      <div class="ft"><b>MAÇ SONUCU</b>${ht ? `<br>${esc(ht)}` : ""}<br>${[esc(match.competition), match.venue ? esc(match.venue) : ""].filter(Boolean).join(" · ")}</div></div>`;
  const css = `
.content{padding:0}
.topbar{color:var(--home-ink);border-bottom-color:var(--home-ink)}.topbar .brandname,.topbar .pill{color:var(--home-ink)}
.band{position:absolute;left:0;right:0;overflow:hidden;padding-left:calc(160px*var(--s))}
.band.home{top:0;height:50%;background:var(--home);color:var(--home-ink);padding-top:calc(200px*var(--s))}
.band.away{bottom:0;height:50%;background:var(--away);color:var(--away-ink);padding-top:calc(230px*var(--s));padding-left:calc(470px*var(--s))}
.tname{font-size:calc(250px*var(--s));white-space:nowrap;line-height:.84}
.goals{display:flex;flex-wrap:wrap;gap:calc(6px*var(--s)) calc(40px*var(--s));margin-top:calc(18px*var(--s));font-size:calc(44px*var(--s));font-weight:700;font-stretch:75%}
.gl{display:flex;gap:calc(12px*var(--s))}
.gm{font-family:Consolas,monospace;font-weight:400}
.strip{position:absolute;right:calc(-40px*var(--s));top:calc(560px*var(--s));height:calc(330px*var(--s));width:calc(1250px*var(--s));background:#ECE6DA;color:#151413;
  transform:rotate(-2deg);display:flex;align-items:center;gap:calc(50px*var(--s));padding:0 calc(80px*var(--s));z-index:5;
  clip-path:polygon(0 4%,8% 0,20% 5%,34% 1%,50% 4%,66% 0,82% 5%,100% 2%,100% 97%,86% 100%,70% 95%,52% 99%,36% 95%,18% 100%,0 96%)}
.score{display:flex;align-items:center;gap:calc(26px*var(--s));font-size:calc(300px*var(--s));line-height:1}
.score i{font-style:normal}
.ft{font-family:Consolas,monospace;font-size:calc(34px*var(--s));line-height:1.45}
.ft b{font-family:"TVS Sans";font-weight:700;font-stretch:75%;font-size:calc(44px*var(--s));letter-spacing:.06em}
.v .band{padding-left:calc(72px*var(--s))}
.v .band.home{padding-top:calc(300px*var(--s))}.v .band.away{padding-top:calc(330px*var(--s));padding-left:calc(72px*var(--s))}
.v .tname{font-size:calc(min(170px, 1700px / ${Math.max(match.home.name.length, match.away.name.length, 6)})*var(--s))}
.v .strip{left:calc(-30px*var(--s));right:calc(-30px*var(--s));width:auto;top:calc(820px*var(--s));height:calc(300px*var(--s));padding:0 calc(90px*var(--s))}
.v .score{font-size:calc(230px*var(--s))}.v .ft{font-size:calc(26px*var(--s))}.v .ft b{font-size:calc(34px*var(--s))}
`;
  return shell(match, opts, body, css);
}

function agendaCard(match: SportsMatch, opts: CardRenderOptions): string {
  const items = SPORTS_CHAPTERS.filter((c) => c.key !== "giris" && c.key !== "son");
  const body = `<div class="hero"><div class="label">Maç sonu yorum</div>
    <div class="h1 big">${esc(match.home.name)} <span class="sc num">${match.score.home}-${match.score.away}</span> ${esc(match.away.name)}</div></div>
    <div class="grid">${items
      .map(
        (c, i) =>
          `<div class="it glass"><div class="n num">${i + 1}</div><div><div class="k">${esc(c.label)}</div><div class="t">${esc(c.title)}</div></div></div>`
      )
      .join("")}</div>`;
  const css = `
.hero{margin-top:calc(40px*var(--s));margin-bottom:calc(70px*var(--s))}
.big{font-size:calc(130px*var(--s));margin-top:calc(20px*var(--s))}
.sc{color:var(--accent);margin:0 calc(20px*var(--s))}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:calc(36px*var(--s));flex:1;align-content:start}
.it{display:flex;gap:calc(34px*var(--s));align-items:center;padding:calc(44px*var(--s)) calc(48px*var(--s))}
.n{font-size:calc(120px*var(--s));font-weight:800;font-stretch:75%;color:var(--accent);line-height:1;min-width:calc(80px*var(--s))}
.k{font-size:calc(32px*var(--s));letter-spacing:.16em;text-transform:uppercase;color:rgba(220,228,240,.7);font-weight:700}
.t{font-size:calc(62px*var(--s));font-weight:700;line-height:1.05;margin-top:calc(6px*var(--s))}
`;
  return shell(match, opts, body, css);
}

function timelineCard(match: SportsMatch, opts: CardRenderOptions): string {
  const maxMin = Math.max(90, ...match.goals.map((g) => Math.ceil(minuteValue(g.minute))), ...match.cards.map((c) => Math.ceil(minuteValue(c.minute))));
  const end = maxMin > 90 ? maxMin + 2 : 92;
  const x = (min: string) => {
    const m = /^(\d+)(?:\+(\d+))?/.exec(min);
    const base = m ? Number(m[1]) + (m[2] ? Number(m[2]) * 0.6 : 0) : 0;
    return Math.max(0, Math.min(100, (base / end) * 100));
  };
  type Ev = { side: Side; x: number; html: string };
  const events: Ev[] = [];
  for (const g of match.goals) {
    events.push({
      side: g.team,
      x: x(g.minute),
      html: `<div class="ev goal ${g.team}"><div class="em num">${esc(g.minute)}'</div><div class="ep">${esc(g.player)}${g.penalty ? " (P)" : ""}${g.ownGoal ? " (KK)" : ""}</div>${g.assist ? `<div class="ea">asist ${esc(g.assist)}</div>` : ""}</div>`,
    });
  }
  for (const c of match.cards) {
    events.push({
      side: c.team,
      x: x(c.minute),
      html: `<div class="ev card ${c.team}"><span class="cd ${c.type === "yellow" ? "y" : "r"}"></span><span class="em num">${esc(c.minute)}'</span><span class="ep">${esc(c.player)}</span></div>`,
    });
  }
  // Ust uste binmeyi azalt: ayni taraftaki yakin olaylari kat kat yerlestir.
  const placed: string[] = [];
  for (const side of ["home", "away"] as Side[]) {
    const list = events.filter((e) => e.side === side).sort((a, b) => a.x - b.x);
    const lastX: number[] = [];
    for (const e of list) {
      let level = 0;
      while (lastX[level] !== undefined && e.x - lastX[level] < 13) level++;
      lastX[level] = e.x;
      placed.push(
        `<div class="slot ${side}" style="left:${e.x.toFixed(2)}%;--lv:${level}"><div class="stem"></div>${e.html}</div>`
      );
    }
  }
  const ticks = [0, 15, 30, 45, 60, 75, 90]
    .map((m) => `<div class="tick${m === 45 ? " ht" : ""}" style="left:${((m / end) * 100).toFixed(2)}%"><span class="num">${m === 45 ? "İY" : m}</span></div>`)
    .join("");
  const body = `<div class="title-row"><div class="h1">Maçın akışı</div>
    <div class="chip"><span class="sw" style="background:var(--home)"></span>${esc(match.home.name)}
    <span class="sc num">${match.score.home}-${match.score.away}</span>${esc(match.away.name)}<span class="sw" style="background:var(--away)"></span></div></div>
    <div class="tl"><div class="side-lab top"><span class="sw" style="background:var(--home)"></span>${esc(match.home.name)}</div>
    <div class="side-lab bot"><span class="sw" style="background:var(--away)"></span>${esc(match.away.name)}</div>
    <div class="axis"><div class="bar"></div>${ticks}${placed.join("")}</div></div>`;
  const css = `
.sc{color:var(--accent);font-size:calc(60px*var(--s));margin:0 calc(10px*var(--s))}
.tl{position:relative;flex:1}
.axis{position:absolute;left:calc(40px*var(--s));right:calc(40px*var(--s));top:50%;height:0}
.bar{position:absolute;left:0;right:0;top:calc(-8px*var(--s));height:calc(16px*var(--s));border-radius:99px;background:linear-gradient(90deg,rgba(255,255,255,.18),rgba(255,255,255,.32))}
.tick{position:absolute;top:calc(-26px*var(--s));width:2px;height:calc(52px*var(--s));background:rgba(255,255,255,.35)}
.tick span{position:absolute;top:calc(60px*var(--s));left:50%;transform:translateX(-50%);font-size:calc(30px*var(--s));color:rgba(220,228,240,.6);font-weight:700;opacity:0}
.tick.ht{background:var(--accent);width:4px;height:calc(90px*var(--s));top:calc(-45px*var(--s))}
.tick.ht span{opacity:1;color:var(--accent);top:auto;bottom:calc(-60px*var(--s))}
.slot{position:absolute;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center}
.slot.home{bottom:calc(8px*var(--s) + var(--lv)*230px*var(--s));flex-direction:column-reverse}
.slot.away{top:calc(8px*var(--s) + var(--lv)*230px*var(--s))}
.stem{width:3px;height:calc(90px*var(--s));background:rgba(255,255,255,.4)}
.ev{border-radius:calc(18px*var(--s));padding:calc(18px*var(--s)) calc(34px*var(--s));text-align:center;white-space:nowrap;box-shadow:0 calc(14px*var(--s)) calc(30px*var(--s)) rgba(0,0,0,.45)}
.ev.goal.home{background:var(--home);color:var(--home-ink)}
.ev.goal.away{background:var(--away);color:var(--away-ink)}
.ev.goal .em{font-size:calc(76px*var(--s));font-weight:800;line-height:1}
.ev.goal .ep{font-size:calc(54px*var(--s));font-weight:700}
.ev.goal .ea{font-size:calc(34px*var(--s));opacity:.85}
.ev.card{background:rgba(10,14,24,.85);border:1px solid rgba(255,255,255,.18);display:flex;align-items:center;gap:calc(12px*var(--s));font-size:calc(40px*var(--s));padding:calc(12px*var(--s)) calc(22px*var(--s))}
.cd{width:calc(22px*var(--s));height:calc(32px*var(--s));border-radius:calc(4px*var(--s));display:inline-block}
.cd.y{background:#F5D90A}.cd.r{background:#E5484D}
.side-lab{position:absolute;left:calc(40px*var(--s));display:flex;align-items:center;gap:calc(14px*var(--s));font-size:calc(36px*var(--s));font-weight:700;color:rgba(230,236,245,.75);text-transform:uppercase;letter-spacing:.08em}
.side-lab.top{top:0}.side-lab.bot{bottom:0}
`;
  return shell(match, opts, body, css);
}

function statsCard(match: SportsMatch, opts: CardRenderOptions): string {
  const vertical = opts.height > opts.width;
  const rows = match.stats.slice(0, vertical ? 10 : 9);
  const body = `<div class="head"><div class="hn home"><span class="sw" style="background:var(--home)"></span><span class="ell">${esc(match.home.name)}</span></div>
    <div class="h1 ttl">İstatistikler</div>
    <div class="hn away"><span class="ell">${esc(match.away.name)}</span><span class="sw" style="background:var(--away)"></span></div></div>
    <div class="rows">${rows
      .map((st) => {
        const total = Math.abs(st.home) + Math.abs(st.away);
        const hp = total > 0 ? (Math.abs(st.home) / total) * 100 : 50;
        const ap = 100 - hp;
        const fmt = (n: number) => `${formatNumberTr(n)}${st.percent ? "%" : ""}`;
        const lead = st.home === st.away ? "" : st.home > st.away ? "lh" : "la";
        return `<div class="row ${lead}"><div class="vals"><span class="v1 num">${fmt(st.home)}</span><span class="lab">${esc(st.label)}</span><span class="v2 num">${fmt(st.away)}</span></div>
        <div class="bars"><div class="b1"><i style="width:${hp.toFixed(1)}%"></i></div><div class="b2"><i style="width:${ap.toFixed(1)}%"></i></div></div></div>`;
      })
      .join("")}</div>`;
  const css = `
.head{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:calc(40px*var(--s));margin-bottom:calc(40px*var(--s))}
.ttl{font-size:calc(96px*var(--s));text-align:center}
.hn{display:flex;align-items:center;gap:calc(18px*var(--s));font-size:calc(58px*var(--s));font-weight:800;min-width:0}
.hn.away{justify-content:flex-end}
.rows{flex:1;display:flex;flex-direction:column;justify-content:space-evenly}
.vals{display:grid;grid-template-columns:calc(220px*var(--s)) 1fr calc(220px*var(--s));align-items:baseline}
.v1,.v2{font-size:calc(64px*var(--s));font-weight:800;color:rgba(240,244,250,.75)}
.v2{text-align:right}
.lh .v1,.la .v2{color:#fff}
.lab{text-align:center;font-size:calc(40px*var(--s));font-weight:600;text-transform:uppercase;letter-spacing:.1em;color:rgba(220,228,240,.8)}
.bars{display:grid;grid-template-columns:1fr 1fr;gap:calc(14px*var(--s));margin-top:calc(10px*var(--s))}
.bars>div{height:calc(20px*var(--s));background:rgba(255,255,255,.09);border-radius:99px;overflow:hidden;display:flex}
.b1{justify-content:flex-end}
.b1 i{background:linear-gradient(90deg,transparent,var(--home-vis) 30%);border-radius:99px}
.b2 i{background:linear-gradient(270deg,transparent,var(--away-vis) 30%);border-radius:99px}
.la .b1 i,.lh .b2 i{opacity:.55}
.v .head{grid-template-columns:1fr 1fr;grid-template-rows:auto auto}
.v .ttl{grid-column:1/3;grid-row:1;font-size:calc(110px*var(--s))}
.v .hn{font-size:calc(46px*var(--s));grid-row:2}
.v .vals{grid-template-columns:calc(170px*var(--s)) 1fr calc(170px*var(--s))}
.v .lab{font-size:calc(34px*var(--s))}
.v .v1,.v .v2{font-size:calc(58px*var(--s))}
`;
  return shell(match, opts, body, css);
}

function momentCard(match: SportsMatch, opts: CardRenderOptions, spec: SportsCardSpec): string {
  const m = spec.moment ?? effectiveMoments(match)[0] ?? { minute: "", title: "Kritik an", text: "" };
  const side = m.team;
  const color = side ? `var(--${side}-vis)` : "var(--accent)";
  const teamName = side ? teamOf(match, side).name : "";
  const body = `<div class="mo"><div class="min num" style="--c:${color}">${esc(m.minute)}<span>'</span></div>
    <div class="txt"><div class="label">${teamName ? `${esc(teamName)} · ` : ""}Kritik an</div>
    <div class="h1 t">${esc(m.title)}</div>${m.text ? `<div class="d">${esc(m.text)}</div>` : ""}</div></div>
    <div class="ctx"><span class="sw" style="background:var(--home)"></span>${esc(match.home.name)} <b class="num">${match.score.home}-${match.score.away}</b> ${esc(match.away.name)}<span class="sw" style="background:var(--away)"></span></div>`;
  const css = `
.mo{flex:1;display:grid;grid-template-columns:auto 1fr;align-items:center;gap:calc(90px*var(--s))}
.min{font-family:Impact,"Haettenschweiler",sans-serif;font-size:calc(620px*var(--s));line-height:.8;color:#EAE4D7;text-shadow:calc(12px*var(--s)) calc(9px*var(--s)) 0 var(--c)}
.min span{color:var(--c);text-shadow:none}
.txt{min-width:0;border-left:calc(10px*var(--s)) solid ${color};padding-left:calc(60px*var(--s))}
.t{font-size:calc(132px*var(--s));margin:calc(20px*var(--s)) 0 calc(30px*var(--s));overflow-wrap:anywhere}
.d{font-size:calc(58px*var(--s));line-height:1.25;color:rgba(232,238,246,.88);max-width:calc(1300px*var(--s))}
.ctx{display:flex;align-items:center;gap:calc(18px*var(--s));font-size:calc(40px*var(--s));font-weight:700;color:rgba(230,236,245,.8)}
.ctx b{color:var(--accent);margin:0 calc(6px*var(--s))}
.v .mo{grid-template-columns:1fr;gap:calc(50px*var(--s));align-content:center}
.v .min{font-size:calc(440px*var(--s))}
.v .t{font-size:calc(110px*var(--s))}
.v .d{font-size:calc(52px*var(--s))}
.v .ctx{flex-wrap:wrap;font-size:calc(34px*var(--s))}
`;
  return shell(match, opts, body, css);
}

const PITCH_SVG = `<svg class="pitch-lines" viewBox="0 0 1050 680" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
<g fill="none" stroke="rgba(234,228,215,.7)" stroke-width="3.5">
<rect x="4" y="4" width="1042" height="672"/><line x1="525" y1="4" x2="525" y2="676"/><circle cx="525" cy="340" r="91.5"/>
<rect x="4" y="138.5" width="165" height="403"/><rect x="4" y="248.5" width="55" height="183"/>
<rect x="881" y="138.5" width="165" height="403"/><rect x="991" y="248.5" width="55" height="183"/>
<path d="M169 267 A91.5 91.5 0 0 1 169 413"/><path d="M881 267 A91.5 91.5 0 0 0 881 413"/></g>
<g fill="rgba(255,255,255,.6)"><circle cx="525" cy="340" r="5"/><circle cx="114" cy="340" r="4"/><circle cx="936" cy="340" r="4"/></g></svg>`;

const PITCH_CSS = `
.pitch{position:relative;overflow:hidden;background:rgba(234,228,215,.035)}
.pitch-lines{position:absolute;inset:0;width:100%;height:100%}
.pl{position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:calc(8px*var(--s));width:calc(260px*var(--s))}
.dot{width:calc(var(--d)*var(--s));height:calc(var(--d)*var(--s));border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;
  font-size:calc(var(--d)*.44*var(--s));border:calc(5px*var(--s)) solid}
.pl.home .dot{background:var(--home);color:var(--home-ink);border-color:var(--home2)}
.pl.away .dot{background:var(--away);color:var(--away-ink);border-color:var(--away2)}
.pn{font-size:calc(var(--fn)*var(--s));font-weight:700;font-stretch:75%;background:#151413;padding:calc(3px*var(--s)) calc(12px*var(--s));
  max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`;

function playerPos(p: LineupPlayer, lines: number, mode: "full" | "home" | "away"): { x: number; y: number } {
  const outfieldLines = Math.max(1, lines - 1);
  let x: number;
  if (p.line === 0) x = 5;
  else {
    const t = outfieldLines === 1 ? 0.5 : (p.line - 1) / (outfieldLines - 1);
    x = 20 + t * 66;
  }
  // sag kanat once: hucum yonune (saga) bakan takimin sagi asagidir
  const spread = p.of <= 2 ? 40 : p.of === 3 ? 60 : 76;
  const y = p.of === 1 ? 50 : 50 - spread / 2 + ((p.of - 1 - p.index) / (p.of - 1)) * spread;
  if (mode === "home") return { x: 3 + x * 0.47, y };
  if (mode === "away") return { x: 100 - (3 + x * 0.47), y: 100 - y };
  return { x, y };
}

function pitchPlayers(match: SportsMatch, side: Side, mode: "full" | "home" | "away", dot: number, fontPx: number): string {
  const lineup = match.lineups[side];
  if (!lineup) return "";
  const lines = Math.max(...lineup.players.map((p) => p.line), 0) + 1;
  return lineup.players
    .map((p) => {
      const { x, y } = playerPos(p, lines, mode);
      return `<div class="pl ${side}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;--d:${dot}px;--fn:${fontPx}px"><div class="dot num">${p.number ?? ""}</div><div class="pn">${esc(p.name)}</div></div>`;
    })
    .join("");
}

function lineupsCard(match: SportsMatch, opts: CardRenderOptions): string {
  const hl = match.lineups.home;
  const al = match.lineups.away;
  const body = `<div class="lhead"><div class="chip"><span class="sw" style="background:var(--home)"></span>${esc(match.home.name)} <span class="fm num">${esc(hl?.formation || "")}</span></div>
    <div class="h1 ttl">İlk 11'ler</div>
    <div class="chip r"><span class="fm num">${esc(al?.formation || "")}</span> ${esc(match.away.name)}<span class="sw" style="background:var(--away)"></span></div></div>
    <div class="pitch">${PITCH_SVG}${pitchPlayers(match, "home", "home", 96, 30)}${pitchPlayers(match, "away", "away", 96, 30)}</div>
    <div class="coaches muted"><span>${hl?.coach ? `TD: ${esc(hl.coach)}` : ""}</span><span>${al?.coach ? `TD: ${esc(al.coach)}` : ""}</span></div>`;
  const css = `${PITCH_CSS}
.content{padding-top:calc(110px*var(--s));padding-bottom:calc(60px*var(--s))}
.lhead{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;margin-bottom:calc(26px*var(--s))}
.lhead .chip{font-size:calc(52px*var(--s))}.lhead .r{justify-content:flex-end}
.fm{color:var(--accent);margin-left:calc(8px*var(--s))}
.ttl{font-size:calc(84px*var(--s))}
.pitch{flex:1}
.coaches{display:flex;justify-content:space-between;font-size:calc(34px*var(--s));margin-top:calc(18px*var(--s))}
`;
  return shell(match, opts, body, css);
}

function boardCard(match: SportsMatch, opts: CardRenderOptions, spec: SportsCardSpec): string {
  const side = spec.side ?? match.focus;
  const team = teamOf(match, side);
  const lineup = match.lineups[side];
  const subs = match.substitutions.filter((s) => s.team === side);
  const xi = (lineup?.players ?? []).slice().sort((a, b) => a.line - b.line || a.index - b.index);
  const body = `<div class="bwrap"><div class="pitch">${PITCH_SVG}${pitchPlayers(match, side, "full", 120, 36)}</div>
    <div class="panel glass"><div class="label">Taktik tahtası</div><div class="h1 tn">${esc(team.name)}</div>
      <div class="fm num">${esc(lineup?.formation || "")}</div>${lineup?.coach ? `<div class="coach muted">TD: ${esc(lineup.coach)}</div>` : ""}
      <div class="xi">${xi.map((p) => `<div class="xr"><span class="xn num">${p.number ?? ""}</span><span class="ell">${esc(p.name)}</span></div>`).join("")}</div>
      ${subs.length ? `<div class="subs">${subs.map((s) => `<div class="sr"><span class="num m">${esc(s.minute)}'</span><span class="up">▲</span><span class="ell">${esc(s.in)}</span></div>`).join("")}</div>` : ""}
    </div></div>`;
  const css = `${PITCH_CSS}
.content{padding-top:calc(130px*var(--s));padding-bottom:calc(80px*var(--s))}
.bwrap{flex:1;display:grid;grid-template-columns:1fr calc(600px*var(--s));gap:calc(50px*var(--s))}
.panel{padding:calc(44px*var(--s));display:flex;flex-direction:column;min-width:0;border-top:calc(10px*var(--s)) solid var(--${side})}
.tn{font-size:calc(80px*var(--s));margin-top:calc(10px*var(--s));overflow-wrap:anywhere}
.fm{font-size:calc(110px*var(--s));font-weight:800;font-stretch:75%;color:var(--accent);line-height:1;margin:calc(10px*var(--s)) 0}
.coach{font-size:calc(34px*var(--s));margin-bottom:calc(16px*var(--s))}
.xi{display:flex;flex-direction:column;gap:calc(6px*var(--s));font-size:calc(36px*var(--s));margin-top:calc(10px*var(--s))}
.xr{display:flex;gap:calc(18px*var(--s))}
.xn{min-width:calc(56px*var(--s));color:var(--${side}-vis);font-weight:800;text-align:right}
.subs{margin-top:auto;padding-top:calc(20px*var(--s));border-top:1px solid rgba(255,255,255,.14);display:flex;flex-direction:column;gap:calc(6px*var(--s));font-size:calc(32px*var(--s))}
.sr{display:flex;gap:calc(14px*var(--s))}.m{color:var(--accent);min-width:calc(70px*var(--s))}.up{color:#16C784}
`;
  return shell(match, opts, body, css);
}

function ratingsCard(match: SportsMatch, opts: CardRenderOptions, spec: SportsCardSpec): string {
  const side = spec.side ?? match.focus;
  const team = teamOf(match, side);
  const list = sortedRatings(match, side).slice(0, 16);
  const two = list.length > 8;
  const row = (r: (typeof list)[number]) =>
    `<div class="rr"><div class="rb num" style="background:${ratingColor(r.rating)}">${formatNumberTr(r.rating)}</div>
     <div class="rn"><div class="ell nm">${esc(r.name)}</div>${r.comment ? `<div class="ell cm">${esc(r.comment)}</div>` : ""}</div>
     <div class="rbar"><i style="width:${(r.rating * 10).toFixed(0)}%;background:${ratingColor(r.rating)}"></i></div></div>`;
  const half = Math.ceil(list.length / 2);
  const cols = two ? [list.slice(0, half), list.slice(half)] : [list];
  const body = `<div class="title-row"><div><div class="label">Oyuncu notları · 10 üzerinden</div><div class="h1">${esc(team.name)}</div></div>
    <div class="chip"><span class="sw" style="background:var(--home)"></span>${esc(match.home.name)} <b class="num sc">${match.score.home}-${match.score.away}</b> ${esc(match.away.name)}<span class="sw" style="background:var(--away)"></span></div></div>
    <div class="cols ${two ? "two" : ""}">${cols.map((c) => `<div class="col">${c.map(row).join("")}</div>`).join("")}</div>`;
  const css = `
.title-row .h1{font-size:calc(100px*var(--s));margin-top:calc(8px*var(--s))}
.sc{color:var(--accent);margin:0 calc(8px*var(--s))}
.cols{flex:1;display:grid;grid-template-columns:1fr;gap:calc(50px*var(--s))}
.cols.two{grid-template-columns:1fr 1fr}
.col{display:flex;flex-direction:column;gap:calc(18px*var(--s))}
.rr{display:grid;grid-template-columns:calc(130px*var(--s)) 1fr calc(${two ? 200 : 520}px*var(--s));align-items:center;gap:calc(30px*var(--s));
  background:linear-gradient(90deg,rgba(255,255,255,.07),rgba(255,255,255,.02));border-radius:calc(18px*var(--s));padding:calc(14px*var(--s)) calc(24px*var(--s));
  border-left:calc(8px*var(--s)) solid var(--${side}-vis)}
.rb{height:calc(${two ? 76 : 92}px*var(--s));border-radius:calc(14px*var(--s));display:flex;align-items:center;justify-content:center;font-weight:800;font-size:calc(${two ? 46 : 56}px*var(--s));color:#07110B}
.rn{min-width:0}
.nm{font-size:calc(${two ? 44 : 54}px*var(--s));font-weight:700}
.cm{font-size:calc(${two ? 28 : 34}px*var(--s));color:rgba(220,228,240,.72);margin-top:calc(2px*var(--s))}
.rbar{height:calc(14px*var(--s));background:rgba(255,255,255,.09);border-radius:99px;overflow:hidden}.rbar i{display:block;height:100%;border-radius:99px}
`;
  return shell(match, opts, body, css);
}

function motmCard(match: SportsMatch, opts: CardRenderOptions): string {
  const m = manOfTheMatch(match);
  const side: Side = m?.team ?? match.focus;
  const team = teamOf(match, side);
  const body = `<div class="mw"><div class="label">Maçın adamı</div>
    <div class="h1 nm">${esc(m?.name ?? "")}</div>
    <div class="team"><span class="sw" style="background:var(--${side})"></span>${esc(team.name)}</div>
    ${m?.rating ? `<div class="badge num" style="--c:${ratingColor(m.rating)}">${formatNumberTr(m.rating)}<small>/10</small></div>` : ""}
    ${m?.comment ? `<div class="cm">“${esc(m.comment)}”</div>` : ""}</div>`;
  const css = `
.mw{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:calc(30px*var(--s))}
.mw .label{font-size:calc(52px*var(--s))}
.nm{font-size:calc(230px*var(--s));text-shadow:0 0 calc(80px*var(--s)) color-mix(in srgb,var(--${side}-vis) 45%,transparent);overflow-wrap:anywhere;max-width:100%}
.team{display:flex;align-items:center;gap:calc(16px*var(--s));font-size:calc(50px*var(--s));font-weight:700;color:rgba(232,238,246,.85)}
.badge{font-size:calc(170px*var(--s));font-weight:800;font-stretch:75%;color:var(--c);line-height:1;border:calc(8px*var(--s)) solid var(--c);border-radius:calc(40px*var(--s));
  padding:calc(10px*var(--s)) calc(56px*var(--s));box-shadow:0 0 calc(60px*var(--s)) color-mix(in srgb,var(--c) 40%,transparent)}
.badge small{font-size:.35em;color:rgba(232,238,246,.7);margin-left:calc(10px*var(--s))}
.cm{font-size:calc(56px*var(--s));color:rgba(232,238,246,.9);max-width:calc(1800px*var(--s));font-style:italic}
.v .nm{font-size:calc(160px*var(--s))}
`;
  return shell(match, opts, body, css);
}

function subsCard(match: SportsMatch, opts: CardRenderOptions): string {
  const col = (side: Side) => {
    const team = teamOf(match, side);
    const list = match.substitutions.filter((s) => s.team === side);
    return `<div class="sc2 glass" style="border-top:calc(10px*var(--s)) solid var(--${side})"><div class="h1 tn">${esc(team.name)}</div>
      ${list.length ? list.map((s) => `<div class="sb"><div class="mn num">${esc(s.minute)}'</div><div class="io"><div class="in"><span>▲</span>${esc(s.in)}</div><div class="out"><span>▼</span>${esc(s.out)}</div></div></div>`).join("") : `<div class="none muted">Değişiklik yok</div>`}
    </div>`;
  };
  const body = `<div class="title-row"><div class="h1">Değişiklikler</div><div class="label">Kulübe</div></div>
    <div class="two">${col(match.focus)}${col(otherSide(match.focus))}</div>`;
  const css = `
.two{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:calc(50px*var(--s))}
.sc2{padding:calc(44px*var(--s));display:flex;flex-direction:column;gap:calc(22px*var(--s))}
.tn{font-size:calc(70px*var(--s));margin-bottom:calc(10px*var(--s))}
.sb{display:grid;grid-template-columns:calc(150px*var(--s)) 1fr;align-items:center;gap:calc(24px*var(--s));padding:calc(14px*var(--s)) 0;border-bottom:1px solid rgba(255,255,255,.1)}
.mn{font-size:calc(64px*var(--s));font-weight:800;color:var(--accent)}
.in,.out{display:flex;align-items:center;gap:calc(16px*var(--s));font-size:calc(46px*var(--s));font-weight:700}
.out{font-size:calc(38px*var(--s));color:rgba(220,228,240,.65);font-weight:600}
.in span{color:#16C784}.out span{color:#E5484D}
.none{font-size:calc(42px*var(--s))}
`;
  return shell(match, opts, body, css);
}

function standingsCard(match: SportsMatch, opts: CardRenderOptions): string {
  const rows = match.standings.slice(0, 12);
  const sideOf = (name: string): Side | null => {
    const n = foldKey(name);
    if (n === foldKey(match.home.name) || (match.home.short && n === foldKey(match.home.short))) return "home";
    if (n === foldKey(match.away.name) || (match.away.short && n === foldKey(match.away.short))) return "away";
    return null;
  };
  const showPlayed = rows.some((r) => r.played !== undefined);
  const showGd = rows.some((r) => r.gd !== undefined);
  const big = rows.length <= 8;
  const body = `<div class="title-row"><div><div class="label">${esc(match.competition || "Puan durumu")}</div><div class="h1">${esc(match.standingsTitle || "Puan durumu")}</div></div></div>
    <div class="tbl glass"><div class="tr th"><span>#</span><span>Takım</span>${showPlayed ? "<span>O</span>" : ""}${showGd ? "<span>AV</span>" : ""}<span>P</span></div>
    ${rows
      .map((r) => {
        const side = sideOf(r.team);
        return `<div class="tr ${side ? `hl ${side}` : ""}"><span class="num pos">${r.pos}</span><span class="ell tm">${esc(r.team)}</span>${showPlayed ? `<span class="num">${r.played ?? ""}</span>` : ""}${showGd ? `<span class="num">${r.gd === undefined ? "" : r.gd > 0 ? `+${r.gd}` : r.gd}</span>` : ""}<span class="num pts">${r.pts}</span></div>`;
      })
      .join("")}</div>`;
  const cols = `calc(110px*var(--s)) 1fr${showPlayed ? " calc(150px*var(--s))" : ""}${showGd ? " calc(170px*var(--s))" : ""} calc(170px*var(--s))`;
  const css = `
.title-row .h1{font-size:calc(100px*var(--s));margin-top:calc(8px*var(--s))}
.tbl{flex:1;padding:calc(20px*var(--s)) calc(40px*var(--s));display:flex;flex-direction:column;justify-content:space-evenly}
.tr{display:grid;grid-template-columns:${cols};align-items:center;gap:calc(20px*var(--s));font-size:calc(${big ? 56 : 44}px*var(--s));padding:calc(${big ? 14 : 8}px*var(--s)) calc(24px*var(--s));border-radius:calc(14px*var(--s))}
.tr>span:not(.tm){text-align:center}
.th{font-size:calc(32px*var(--s));letter-spacing:.14em;color:rgba(220,228,240,.6);font-weight:700;text-transform:uppercase}
.pos{color:rgba(220,228,240,.7);font-weight:700}
.pts{font-weight:800}
.tm{font-weight:600}
.tr.hl{font-weight:800}
.tr.hl.home{background:linear-gradient(90deg,color-mix(in srgb,var(--home) 65%,transparent),transparent 85%)}
.tr.hl.away{background:linear-gradient(90deg,color-mix(in srgb,var(--away) 65%,transparent),transparent 85%)}
.tr:not(.th)+.tr{border-top:1px solid rgba(255,255,255,.06)}
`;
  return shell(match, opts, body, css);
}

function nextCard(match: SportsMatch, opts: CardRenderOptions): string {
  const n = match.next;
  const colorFor = (name: string) => {
    const f = foldKey(name);
    if (f === foldKey(match.home.name)) return "var(--home)";
    if (f === foldKey(match.away.name)) return "var(--away)";
    return "rgba(255,255,255,.35)";
  };
  const body = `<div class="nw"><div class="label">Sıradaki maç</div>
    <div class="vs"><div class="t"><span class="bar" style="background:${colorFor(n?.home ?? "")}"></span><span class="h1">${esc(n?.home ?? "")}</span></div>
    <div class="x">–</div>
    <div class="t"><span class="h1">${esc(n?.away ?? "")}</span><span class="bar" style="background:${colorFor(n?.away ?? "")}"></span></div></div>
    <div class="info">${[n?.competition, n?.date, n?.venue].filter(Boolean).map((s) => `<span>${esc(s)}</span>`).join("<b>·</b>")}</div></div>`;
  const css = `
.nw{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:calc(60px*var(--s));text-align:center}
.nw .label{font-size:calc(56px*var(--s))}
.vs{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:calc(70px*var(--s));width:100%}
.t{display:flex;align-items:center;gap:calc(30px*var(--s));justify-content:flex-end;min-width:0}
.t:last-child{justify-content:flex-start}
.t .h1{font-size:calc(140px*var(--s));overflow-wrap:anywhere}
.bar{width:calc(24px*var(--s));height:calc(160px*var(--s));border-radius:calc(6px*var(--s));transform:skewX(-12deg);flex:none}
.x{font-size:calc(110px*var(--s));font-weight:800;color:var(--accent);font-stretch:75%}
.info{display:flex;gap:calc(24px*var(--s));font-size:calc(50px*var(--s));color:rgba(232,238,246,.85);flex-wrap:wrap;justify-content:center}
.info b{color:var(--accent)}
.v .vs{grid-template-columns:1fr;gap:calc(40px*var(--s))}
.v .t,.v .t:last-child{justify-content:center}
.v .t .h1{font-size:calc(120px*var(--s))}
.v .info{flex-direction:column;gap:calc(10px*var(--s))}.v .info b{display:none}
`;
  return shell(match, opts, body, css);
}

function outroCard(match: SportsMatch, opts: CardRenderOptions): string {
  const body = `<div class="ow"><div class="label">Son söz</div>
    <div class="h1 q">Sence maçın adamı kim?</div>
    <div class="sc"><span class="sw" style="background:var(--home)"></span>${esc(match.home.name)} <b class="num">${match.score.home}-${match.score.away}</b> ${esc(match.away.name)}<span class="sw" style="background:var(--away)"></span></div>
    <div class="cta"><span class="b1">BEĞEN</span><span class="b2">ABONE OL</span><span class="b3">YORUM YAZ</span></div></div>`;
  const css = `
.ow{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:calc(56px*var(--s));text-align:center}
.ow .label{font-size:calc(56px*var(--s))}
.q{font-size:calc(170px*var(--s));max-width:calc(2100px*var(--s))}
.sc{display:flex;align-items:center;gap:calc(18px*var(--s));font-size:calc(56px*var(--s));font-weight:700}
.sc b{color:var(--accent);margin:0 calc(8px*var(--s))}
.cta{display:flex;gap:calc(36px*var(--s))}
.cta span{font-size:calc(52px*var(--s));font-weight:800;letter-spacing:.08em;padding:calc(22px*var(--s)) calc(56px*var(--s));border-radius:calc(16px*var(--s));transform:skewX(-8deg)}
.b1{background:rgba(255,255,255,.12);border:2px solid rgba(255,255,255,.35)}
.b2{background:var(--accent2);color:#fff}
.b3{background:var(--accent);color:var(--accent-ink)}
`;
  return shell(match, opts, body, css);
}

function sectionCard(match: SportsMatch, opts: CardRenderOptions, spec: SportsCardSpec): string {
  const body = `<div class="sw2"><div class="lab">${esc(spec.label ?? "")}</div><div class="line"></div><div class="h1 st">${esc(spec.title ?? "")}</div>
    <div class="sub muted">${esc(match.home.name)} ${match.score.home}-${match.score.away} ${esc(match.away.name)}</div></div>`;
  const css = `
.sw2{flex:1;display:flex;flex-direction:column;justify-content:center;gap:calc(34px*var(--s))}
.lab{font-size:calc(70px*var(--s));font-weight:800;letter-spacing:.22em;color:var(--accent)}
.line{width:calc(380px*var(--s));height:calc(14px*var(--s));background:linear-gradient(90deg,var(--accent),var(--accent2));transform:skewX(-20deg)}
.st{font-size:calc(240px*var(--s))}
.sub{font-size:calc(48px*var(--s));font-weight:600}
`;
  return shell(match, opts, body, css);
}

// ---------------------------------------------------------------------------
// Fotografli kartlar (yalniz Wikimedia Commons ozgur lisansli fotograflar; kartta atif cizilmez, 28.10.2026)

/** Yalniz data: veya https: gorsel kaynagi (HTML'e ham adres girmesin). */
function safeImageSrc(src: string): string {
  if (/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(src)) return src;
  if (/^https:\/\/upload\.wikimedia\.org\/[^"'<>\s]+$/.test(src)) return src;
  return "";
}

/** Turkce harfli adda Turkce buyuk harf (Barış → BARIŞ), digerlerinde Ingilizce (Victor → VICTOR, VİCTOR degil). */
export function upperName(name: string): string {
  return /[ğışçöüĞŞÇÖÜİı]/.test(name) ? name.toLocaleUpperCase("tr-TR") : name.toUpperCase();
}

function splitName(name: string): { first: string; last: string } {
  const parts = upperName(name.trim()).split(/\s+/);
  if (parts.length < 2) return { first: "", last: parts[0] ?? "" };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

function photoImg(p: PhotoCardPlayer): string {
  const src = safeImageSrc(p.src);
  return src ? `<img src="${src}" alt="" style="object-position:50% ${p.focusY ?? 25}%">` : "";
}

function bigValue(p: PhotoCardPlayer): string {
  if (!p.big) return "";
  const color = p.rating ? ratingColor(p.rating) : "var(--accent)";
  return `<div class="big num" style="--c:${color}">${esc(p.big)}</div>`;
}

export const PHOTO_CSS = `
.photo{position:absolute;overflow:hidden;background:#0A0F1A}
.photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.photo::after{content:"";position:absolute;inset:0;pointer-events:none}
.tagp{display:inline-block;font-weight:800;letter-spacing:.14em;text-transform:uppercase;padding:calc(10px*var(--s)) calc(28px*var(--s));border-radius:calc(8px*var(--s));
  transform:skewX(-10deg);font-size:calc(40px*var(--s))}
.tagp>span{display:inline-block;transform:skewX(10deg)}
.tagp.home{background:var(--home);color:var(--home-ink);box-shadow:inset 0 calc(-6px*var(--s)) 0 var(--home2)}
.tagp.away{background:var(--away);color:var(--away-ink);box-shadow:inset 0 calc(-6px*var(--s)) 0 var(--away2)}
.big{font-weight:800;font-stretch:72%;line-height:.82;color:var(--c);text-shadow:0 0 calc(70px*var(--s)) color-mix(in srgb,var(--c) 35%,transparent)}
.fn{font-weight:600;color:rgba(232,238,246,.86);letter-spacing:.04em;line-height:1}
.ln{font-weight:800;font-stretch:78%;line-height:.9;letter-spacing:-.005em;overflow-wrap:anywhere}
.teamc{display:flex;align-items:center;gap:calc(16px*var(--s));font-weight:700;color:rgba(232,238,246,.85)}
.lines{display:flex;flex-direction:column;gap:calc(8px*var(--s));color:rgba(226,232,242,.86);font-weight:600}
.ctx{display:flex;align-items:center;gap:calc(18px*var(--s));font-weight:700;color:rgba(230,236,245,.8)}
.ctx b{color:var(--accent);margin:0 calc(6px*var(--s))}
`;

function scoreContext(match: SportsMatch): string {
  return `<div class="ctx"><span class="sw" style="background:var(--home)"></span>${esc(match.home.name)} <b class="num">${match.score.home}-${match.score.away}</b> ${esc(match.away.name)}<span class="sw" style="background:var(--away)"></span></div>`;
}

function playerCard(match: SportsMatch, opts: CardRenderOptions, spec: SportsCardSpec): string {
  const p = spec.players?.[0];
  if (!p) return sectionCard(match, opts, { ...spec, kind: "section", label: "", title: "" });
  const side = p.side;
  const team = teamOf(match, side);
  const { first, last } = splitName(p.name);
  const lastLen = last.length;
  const body = `<div class="pwrap">
    <div class="stripe2"></div><div class="stripe"></div>
    <div class="photo main">${photoImg(p)}</div>
    
    <div class="info">
      <div class="r1"><div class="tagp ${side}"><span>${esc(p.tag)}</span></div>${bigValue(p)}</div>
      <div class="nm">${first ? `<div class="fn">${esc(first)}</div>` : ""}<div class="ln" style="--ls:${lastLen > 12 ? 0.62 : lastLen > 9 ? 0.78 : 1}">${esc(last)}</div></div>
      <div class="teamc"><span class="sw" style="background:var(--${side})"></span>${esc(team.name)}</div>
      ${p.lines?.length ? `<div class="lines">${p.lines.slice(0, 3).map((l) => `<div class="ell">${esc(l)}</div>`).join("")}</div>` : ""}
      <div class="sp"></div>${scoreContext(match)}
    </div></div>`;
  const css = `${PHOTO_CSS}
.content{padding:0}
.topbar{z-index:4}
.pwrap{position:absolute;inset:0}
.r1{display:flex;flex-direction:column;align-items:flex-start;gap:calc(26px*var(--s))}
.v .r1{flex-direction:row;align-items:center;justify-content:space-between;width:100%}
.h .photo.main{left:0;top:0;bottom:0;width:calc(1240px*var(--s));clip-path:polygon(0 0,100% 0,80% 100%,0 100%)}
.h .photo.main::after{background:linear-gradient(180deg,rgba(4,6,11,.55) 0,transparent 16%,transparent 78%,rgba(4,6,11,.55) 100%)}
.h .stripe{position:absolute;left:0;top:0;bottom:0;width:calc(1280px*var(--s));clip-path:polygon(0 0,100% 0,80.6% 100%,0 100%);background:var(--${side}-vis)}
.h .stripe2{position:absolute;left:0;top:0;bottom:0;width:calc(1310px*var(--s));clip-path:polygon(0 0,100% 0,81% 100%,0 100%);background:var(--accent);opacity:.9}
.h .info{position:absolute;left:calc(1290px*var(--s));right:calc(130px*var(--s));top:calc(170px*var(--s));bottom:calc(110px*var(--s));
  display:flex;flex-direction:column;align-items:flex-start;gap:calc(26px*var(--s));min-width:0}
.h .big{font-size:calc(280px*var(--s));margin-top:calc(10px*var(--s))}
.h .fn{font-size:calc(64px*var(--s))}
.h .ln{font-size:calc(190px*var(--s)*var(--ls))}
.nm{display:flex;flex-direction:column;gap:calc(12px*var(--s));max-width:100%}
.h .teamc{font-size:calc(46px*var(--s))}
.h .lines{font-size:calc(48px*var(--s));max-width:100%}
.sp{flex:1}
.h .ctx{font-size:calc(38px*var(--s))}
.v .photo.main{left:0;right:0;top:0;height:calc(1130px*var(--s));clip-path:polygon(0 0,100% 0,100% 86%,0 100%)}
.v .photo.main::after{background:linear-gradient(180deg,rgba(4,6,11,.6) 0,transparent 18%)}
.v .stripe{position:absolute;left:0;right:0;top:0;height:calc(1150px*var(--s));clip-path:polygon(0 0,100% 0,100% 86.2%,0 100%);background:var(--${side}-vis)}
.v .stripe2{position:absolute;left:0;right:0;top:0;height:calc(1172px*var(--s));clip-path:polygon(0 0,100% 0,100% 86.5%,0 100%);background:var(--accent);opacity:.9}
.v .info{position:absolute;left:calc(70px*var(--s));right:calc(70px*var(--s));top:calc(1090px*var(--s));bottom:calc(150px*var(--s));
  display:flex;flex-direction:column;align-items:flex-start;gap:calc(18px*var(--s))}
.v .tagp{font-size:calc(36px*var(--s))}
.v .big{font-size:calc(150px*var(--s))}
.v .fn{font-size:calc(52px*var(--s))}
.v .ln{font-size:calc(140px*var(--s)*var(--ls))}
.v .teamc{font-size:calc(40px*var(--s))}
.v .lines{font-size:calc(40px*var(--s))}
.v .ctx{font-size:calc(32px*var(--s));flex-wrap:wrap}
`;
  return shell(match, opts, body, css);
}

function duoCard(match: SportsMatch, opts: CardRenderOptions, spec: SportsCardSpec): string {
  const ps = (spec.players ?? []).slice(0, 2);
  if (ps.length < 2) return playerCard(match, opts, spec);
  const col = (p: PhotoCardPlayer, i: number) => {
    const { first, last } = splitName(p.name);
    return `<div class="dc d${i}"><div class="frame ${p.side}"><div class="photo">${photoImg(p)}</div></div>
      <div class="dinfo"><div class="tagp ${p.side}"><span>${esc(p.tag)}</span></div>
      <div class="nm">${first ? `<div class="fn">${esc(first)}</div>` : ""}<div class="ln" style="--ls:${last.length > 12 ? 0.66 : last.length > 9 ? 0.8 : 1}">${esc(last)}</div></div>
      ${p.lines?.length ? `<div class="lines">${p.lines.slice(0, 2).map((l) => `<div class="ell">${esc(l)}</div>`).join("")}</div>` : ""}</div></div>`;
  };
  const body = `<div class="dhead"><div class="h1 dt">${esc(spec.title ?? "")}</div>${scoreContext(match)}</div>
    <div class="duo">${ps.map(col).join("")}</div>`;
  const css = `${PHOTO_CSS}
.dhead{display:flex;align-items:flex-end;justify-content:space-between;gap:calc(40px*var(--s));margin-bottom:calc(40px*var(--s))}
.dt{font-size:calc(120px*var(--s));color:var(--accent);margin-top:calc(40px*var(--s))}
.duo{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:calc(80px*var(--s));min-height:0}
.dc{display:grid;grid-template-columns:calc(560px*var(--s)) 1fr;gap:calc(44px*var(--s));align-items:center;min-width:0}
.frame{position:relative;height:100%;max-height:calc(860px*var(--s));aspect-ratio:auto;transform:skewX(-6deg);border-radius:calc(22px*var(--s));overflow:hidden;
  box-shadow:0 calc(30px*var(--s)) calc(70px*var(--s)) rgba(0,0,0,.55)}
.frame.home{border-bottom:calc(14px*var(--s)) solid var(--home-vis)}
.frame.away{border-bottom:calc(14px*var(--s)) solid var(--away-vis)}
.frame .photo{inset:0 calc(-60px*var(--s));transform:skewX(6deg)}
.frame .photo::after{background:linear-gradient(180deg,transparent 70%,rgba(4,6,11,.6))}
.dinfo{display:flex;flex-direction:column;align-items:flex-start;gap:calc(22px*var(--s));min-width:0}
.dinfo .tagp{font-size:calc(34px*var(--s))}
.fn{font-size:calc(46px*var(--s))}
.ln{font-size:calc(108px*var(--s)*var(--ls))}
.nm{display:flex;flex-direction:column;gap:calc(10px*var(--s));max-width:100%}
.lines{font-size:calc(38px*var(--s));max-width:100%}
.ctx{font-size:calc(38px*var(--s))}
.v .dhead{flex-direction:column;align-items:flex-start;gap:calc(16px*var(--s))}
.v .dt{font-size:calc(100px*var(--s))}
.v .ctx{font-size:calc(32px*var(--s));flex-wrap:wrap}
.v .duo{grid-template-columns:1fr;grid-template-rows:1fr 1fr;gap:calc(50px*var(--s))}
.v .dc{grid-template-columns:calc(470px*var(--s)) 1fr;gap:calc(34px*var(--s))}
.v .frame{max-height:calc(640px*var(--s))}
.v .ln{font-size:calc(84px*var(--s)*var(--ls))}
.v .fn{font-size:calc(38px*var(--s))}
.v .lines{font-size:calc(32px*var(--s))}
`;
  return shell(match, opts, body, css);
}

export function renderCardHtml(match: SportsMatch, spec: SportsCardSpec, opts: CardRenderOptions): string {
  switch (spec.kind) {
    case "score":
      return scoreCard(match, opts);
    case "agenda":
      return agendaCard(match, opts);
    case "timeline":
      return timelineCard(match, opts);
    case "stats":
      return statsCard(match, opts);
    case "moment":
      return momentCard(match, opts, spec);
    case "lineups":
      return lineupsCard(match, opts);
    case "board":
      return boardCard(match, opts, spec);
    case "ratings":
      return ratingsCard(match, opts, spec);
    case "motm":
      return motmCard(match, opts);
    case "subs":
      return subsCard(match, opts);
    case "standings":
      return standingsCard(match, opts);
    case "next":
      return nextCard(match, opts);
    case "outro":
      return outroCard(match, opts);
    case "section":
      return sectionCard(match, opts, spec);
    case "player":
      return playerCard(match, opts, spec);
    case "duo":
      return duoCard(match, opts, spec);
  }
}

export const CARD_LABELS: Record<SportsCardSpec["kind"], string> = {
  score: "Skor kartı",
  agenda: "Bu videoda",
  timeline: "Gol zaman çizelgesi",
  stats: "İstatistikler",
  moment: "Kritik an",
  lineups: "İlk 11'ler",
  board: "Taktik tahtası",
  ratings: "Oyuncu notları",
  motm: "Maçın adamı",
  subs: "Değişiklikler",
  standings: "Puan durumu",
  next: "Sıradaki maç",
  outro: "Son söz",
  section: "Bölüm kartı",
  player: "Oyuncu (fotoğraflı)",
  duo: "İki oyuncu (fotoğraflı)",
};
