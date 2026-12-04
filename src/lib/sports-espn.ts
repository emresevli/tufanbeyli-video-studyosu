import { matchSchema, type Side, type SportsMatch, type SportsStat, type StandingRow } from "@/lib/sports-match";

/**
 * ESPN'in herkese acik futbol verisi (site.api.espn.com, anahtar gerektirmez) → panelin mac modeli.
 * Saf: ag istegi yok. Sunucu tarafi `src/server/services/sports-auto.ts`.
 * Telif: yalniz sayilar, isimler, dakikalar. ESPN'in metinleri/gorselleri kullanilmaz.
 */

export const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";

/** Takip edilen ligler (Turkiye Kupasi ESPN'de yok). */
export const ESPN_LEAGUES: { slug: string; name: string }[] = [
  { slug: "tur.1", name: "Süper Lig" },
  { slug: "uefa.champions", name: "Şampiyonlar Ligi" },
  { slug: "uefa.europa", name: "Avrupa Ligi" },
  { slug: "uefa.europa.conf", name: "Konferans Ligi" },
];

export interface TrackedTeam {
  espnId: string;
  name: string;
  short: string;
  primary: string;
  secondary: string;
}

/** Kanalin takip ettigi takimlar (Emre: uc buyukler, tum maclar). */
export const TRACKED_TEAMS: TrackedTeam[] = [
  { espnId: "432", name: "Galatasaray", short: "GS", primary: "#A90432", secondary: "#FDB912" },
  { espnId: "436", name: "Fenerbahçe", short: "FB", primary: "#FFED00", secondary: "#002D72" },
  { espnId: "1895", name: "Beşiktaş", short: "BJK", primary: "#111111", secondary: "#FFFFFF" },
];

/** ESPN'in aksansiz yazdigi Turk takim adlari. */
const TEAM_NAMES_TR: Record<string, string> = {
  Besiktas: "Beşiktaş",
  Fenerbahce: "Fenerbahçe",
  "Caykur Rizespor": "Çaykur Rizespor",
  Eyupspor: "Eyüpspor",
  Genclerbirligi: "Gençlerbirliği",
  Goztepe: "Göztepe",
  "Istanbul Basaksehir": "Başakşehir",
  Kasimpasa: "Kasımpaşa",
  "Corum FK": "Çorum FK",
  "Çorum FK": "Çorum FK",
  "Erzurum BB": "Erzurumspor",
  "Gaziantep FK": "Gaziantep FK",
};

const SHORT_TR: Record<string, string> = {
  Galatasaray: "GS",
  Fenerbahçe: "FB",
  Beşiktaş: "BJK",
  Trabzonspor: "TS",
  Başakşehir: "İBFK",
};

const COMPETITION_TR: Record<string, string> = {
  "UEFA Champions League": "Şampiyonlar Ligi",
  "UEFA Europa League": "Avrupa Ligi",
  "UEFA Europa Conference League": "Konferans Ligi",
  "UEFA Conference League": "Konferans Ligi",
  "Turkish Super Lig": "Süper Lig",
  "Turkish Süper Lig": "Süper Lig",
};

/** Istatistik eslemesi: ESPN adi → Turkce etiket (sira grafikteki siradir). */
const STAT_MAP: { name: string; label: string; percent?: boolean; scale?: number }[] = [
  { name: "possessionPct", label: "Topa sahip olma", percent: true },
  { name: "totalShots", label: "Şut" },
  { name: "shotsOnTarget", label: "İsabetli şut" },
  { name: "wonCorners", label: "Korner" },
  { name: "passPct", label: "Pas isabeti", percent: true },
  { name: "accuratePasses", label: "İsabetli pas" },
  { name: "saves", label: "Kurtarış" },
  { name: "foulsCommitted", label: "Faul" },
  { name: "offsides", label: "Ofsayt" },
  { name: "effectiveTackles", label: "Başarılı müdahale" },
  { name: "interceptions", label: "Top kapma" },
];

export function turkishTeamName(name: string): string {
  return TEAM_NAMES_TR[name] ?? name;
}

export function turkishCompetition(name: string): string {
  return COMPETITION_TR[name] ?? name;
}

// ---------------------------------------------------------------------------
// ESPN yanit tipleri (yalniz kullanilan alanlar)

interface EspnTeamRef {
  id: string;
  displayName: string;
  color?: string;
  alternateColor?: string;
}

interface EspnCompetitor {
  homeAway: "home" | "away";
  score?: string;
  team: EspnTeamRef;
}

export interface EspnScoreboardEvent {
  id: string;
  date: string;
  name: string;
  status: { type: { completed?: boolean; state?: string; description?: string } };
  competitions: { competitors: EspnCompetitor[]; venue?: { fullName?: string } }[];
}

interface EspnStat {
  name: string;
  displayValue?: string;
}

interface EspnKeyEvent {
  type?: { text?: string; type?: string };
  clock?: { displayValue?: string };
  team?: { id?: string; displayName?: string };
  participants?: { athlete?: { displayName?: string } }[];
  text?: string;
  shortText?: string;
  scoringPlay?: boolean;
}

interface EspnRosterEntry {
  starter?: boolean;
  jersey?: string;
  formationPlace?: string;
  position?: { abbreviation?: string };
  athlete?: { displayName?: string };
}

export interface EspnSummary {
  header?: {
    league?: { name?: string };
    season?: { name?: string };
    competitions?: {
      date?: string;
      competitors?: EspnCompetitor[];
      status?: { type?: { completed?: boolean } };
    }[];
  };
  boxscore?: { teams?: { team: EspnTeamRef; statistics?: EspnStat[] }[] };
  keyEvents?: EspnKeyEvent[];
  rosters?: { team: EspnTeamRef; formation?: string; roster?: EspnRosterEntry[] }[];
  gameInfo?: { venue?: { fullName?: string } };
  standings?: {
    groups?: {
      header?: string;
      standings?: { entries?: { team: string; id?: string; stats?: { name: string; value?: number }[] }[] };
    }[];
  };
}

// ---------------------------------------------------------------------------
// Yardimcilar

function hexColor(value: string | undefined, fallback: string): string {
  const v = (value ?? "").replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/i.test(v) || /^0{6}$/.test(v)) return fallback;
  return `#${v.toUpperCase()}`;
}

/** "45'+3'" → "45+3"; "61'" → "61" */
export function espnMinute(display: string | undefined): string {
  const m = /(\d{1,3})['’]?\s*(?:\+\s*(\d{1,2}))?/.exec(display ?? "");
  if (!m) return "";
  return m[2] ? `${m[1]}+${m[2]}` : m[1];
}

function dateTr(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Istanbul" });
}

/** Mevki derinligi: kaleci 0 → forvet 5 (dizilis hatlarina bolmek icin). */
function positionDepth(abbr: string): number {
  const a = abbr.toUpperCase();
  if (a === "G" || a === "GK") return 0;
  if (/^(RB|LB|CB|CD|CD-[LR]|SW|RWB|LWB|D)$/.test(a)) return 1;
  if (/^(DM|CDM|DM-[LR])$/.test(a)) return 2;
  if (/^(M|CM|CM-[LR]|RM|LM)$/.test(a)) return 3;
  if (/^(AM|AM-[LR]|CAM|RW|LW)$/.test(a)) return 4;
  return 5;
}

/** Hat icinde sag → sol (grafik modeli: index 0 = sag kanat). */
function positionSide(abbr: string): number {
  // RB 0 · CD-R 1 · CD 2 · CD-L 3 · LB 4 (kenar oyuncusu ic oyuncudan once)
  const a = abbr.toUpperCase();
  if (/^R/.test(a)) return 0;
  if (/-R$/.test(a)) return 1;
  if (/-L$/.test(a)) return 3;
  if (/^L/.test(a)) return 4;
  return 2;
}

function lineupFrom(entry: { formation?: string; roster?: EspnRosterEntry[] } | undefined) {
  if (!entry?.roster) return undefined;
  const starters = entry.roster.filter((r) => r.starter && r.athlete?.displayName);
  if (starters.length !== 11) return undefined;
  const shape = (entry.formation ?? "")
    .split("-")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const valid = shape.reduce((a, b) => a + b, 0) === 10;
  const sorted = starters
    .map((r) => ({ r, depth: positionDepth(r.position?.abbreviation ?? ""), side: positionSide(r.position?.abbreviation ?? "") }))
    .sort((x, y) => x.depth - y.depth || Number(x.r.formationPlace ?? 0) - Number(y.r.formationPlace ?? 0));
  const lines: (typeof sorted)[] = [sorted.slice(0, 1)];
  if (valid) {
    let at = 1;
    for (const n of shape) {
      lines.push(sorted.slice(at, at + n));
      at += n;
    }
  } else {
    lines.push(sorted.slice(1));
  }
  const players = lines.flatMap((line, li) =>
    line
      .slice()
      .sort((x, y) => x.side - y.side)
      .map((p, idx) => ({
        name: p.r.athlete!.displayName!,
        ...(p.r.jersey && /^\d{1,2}$/.test(p.r.jersey) ? { number: Number(p.r.jersey) } : {}),
        line: li,
        index: idx,
        of: line.length,
      }))
  );
  return { formation: valid ? shape.join("-") : "", players };
}

function statsFrom(summary: EspnSummary, homeId: string, awayId: string): SportsStat[] {
  const teams = summary.boxscore?.teams ?? [];
  const byId = (id: string) => teams.find((t) => t.team.id === id)?.statistics ?? [];
  const home = byId(homeId);
  const away = byId(awayId);
  const value = (list: EspnStat[], name: string) => {
    const raw = list.find((s) => s.name === name)?.displayValue;
    const n = raw === undefined ? NaN : Number(String(raw).replace("%", ""));
    return Number.isFinite(n) ? n : null;
  };
  // ESPN pas yuzdesini 0.9 diye yuvarlar; sayilardan hesapla.
  const passPct = (list: EspnStat[]) => {
    const ok = value(list, "accuratePasses");
    const all = value(list, "totalPasses");
    return ok !== null && all ? (ok / all) * 100 : null;
  };
  const out: SportsStat[] = [];
  for (const s of STAT_MAP) {
    let h = s.name === "passPct" ? passPct(home) : value(home, s.name);
    let a = s.name === "passPct" ? passPct(away) : value(away, s.name);
    if (h === null || a === null) continue;
    if (s.scale) {
      h = Math.round(h * s.scale);
      a = Math.round(a * s.scale);
    } else if (s.percent) {
      h = Math.round(h);
      a = Math.round(a);
    }
    out.push({ label: s.label, home: h, away: a, ...(s.percent ? { percent: true } : {}) });
  }
  return out;
}

function standingsFrom(summary: EspnSummary, focusName: string, focusId: string): { rows: StandingRow[]; title?: string } {
  for (const group of summary.standings?.groups ?? []) {
    const entries = group.standings?.entries ?? [];
    const idx = entries.findIndex((e) => e.id === focusId || e.team === focusName);
    if (idx < 0) continue;
    const stat = (e: (typeof entries)[number], name: string) => e.stats?.find((s) => s.name === name)?.value;
    // Odak takim ve cevresi (en fazla 5 satir)
    const start = Math.max(0, Math.min(idx - 2, entries.length - 5));
    const rows = entries.slice(start, start + 5).map((e, i) => {
      const gd = stat(e, "pointDifferential");
      return {
        pos: start + i + 1,
        team: turkishTeamName(e.team),
        ...(stat(e, "gamesPlayed") !== undefined ? { played: Math.round(stat(e, "gamesPlayed")!) } : {}),
        pts: Math.round(stat(e, "points") ?? 0),
        ...(gd !== undefined ? { gd: Math.round(gd) } : {}),
      };
    });
    return { rows, title: group.header };
  }
  return { rows: [] };
}

// ---------------------------------------------------------------------------
// Ana donusum

export interface EspnToMatchOptions {
  /** Takip edilen takim (yoksa ev sahibi odak). */
  focusEspnId?: string;
  brand?: { name: string; accent?: string; accent2?: string };
  competitionName?: string;
}

export function espnSummaryToMatch(summary: EspnSummary, opts: EspnToMatchOptions = {}): SportsMatch {
  const comp = summary.header?.competitions?.[0];
  const competitors = comp?.competitors ?? [];
  const homeC = competitors.find((c) => c.homeAway === "home");
  const awayC = competitors.find((c) => c.homeAway === "away");
  if (!homeC || !awayC) throw new Error("ESPN yanıtında takımlar yok");

  const tracked = (id: string) => TRACKED_TEAMS.find((t) => t.espnId === id);
  const team = (c: EspnCompetitor, fallback: { primary: string; secondary: string }) => {
    const t = tracked(c.team.id);
    const name = t?.name ?? turkishTeamName(c.team.displayName);
    return {
      name,
      short: t?.short ?? SHORT_TR[name] ?? "",
      primary: t?.primary ?? hexColor(c.team.color, fallback.primary),
      secondary: t?.secondary ?? hexColor(c.team.alternateColor, fallback.secondary),
    };
  };
  const home = team(homeC, { primary: "#D7263D", secondary: "#FFFFFF" });
  const away = team(awayC, { primary: "#1F6FEB", secondary: "#FFFFFF" });
  const sideOf = (teamId: string | undefined): Side | null =>
    teamId === homeC.team.id ? "home" : teamId === awayC.team.id ? "away" : null;

  const focus: Side = opts.focusEspnId && awayC.team.id === opts.focusEspnId ? "away" : "home";

  const goals: SportsMatch["goals"] = [];
  const cards: SportsMatch["cards"] = [];
  const substitutions: SportsMatch["substitutions"] = [];
  let halftime: { home: number; away: number } | undefined;
  let h = 0;
  let a = 0;
  for (const ev of summary.keyEvents ?? []) {
    const kind = (ev.type?.text ?? "").toLowerCase();
    const minute = espnMinute(ev.clock?.displayValue);
    const names = (ev.participants ?? []).map((p) => p.athlete?.displayName ?? "").filter(Boolean);
    const text = ev.text ?? "";
    if (kind === "halftime") {
      halftime = { home: h, away: a };
      continue;
    }
    if (ev.scoringPlay || kind.startsWith("goal") || kind.includes("own goal") || kind.includes("penalty - scored")) {
      const ownGoal = kind.includes("own goal");
      // ESPN golu (kendi kalesine dahil) golden yararlanan takima yazar; ikinci katilimci asisttir.
      const side = sideOf(ev.team?.id);
      if (!side) continue;
      if (side === "home") h += 1;
      else a += 1;
      const assist = ownGoal ? undefined : names[1];
      goals.push({
        minute,
        team: side,
        player: names[0] ?? (/Own Goal by ([^,]+)/.exec(text)?.[1] ?? "?"),
        ...(assist ? { assist } : {}),
        ...(kind.includes("penalty") || /penalty/i.test(text) ? { penalty: true } : {}),
        ...(ownGoal ? { ownGoal: true } : {}),
        ...(kind.includes("header") ? { note: "kafa" } : {}),
      });
      continue;
    }
    if (kind.includes("yellow card") || kind.includes("red card")) {
      const side = sideOf(ev.team?.id);
      if (!side || !names[0]) continue;
      const type = kind.includes("red") ? (/second yellow/i.test(text) ? "second_yellow" : "red") : "yellow";
      cards.push({ minute, team: side, player: names[0], type });
      continue;
    }
    if (kind === "substitution") {
      const side = sideOf(ev.team?.id);
      const m = /Substitution, [^.]+\.\s*(.+?) replaces (.+?)\.?$/.exec(text);
      if (!side || !m) continue;
      substitutions.push({ minute, team: side, in: m[1].trim(), out: m[2].trim() });
    }
  }

  const score = { home: Number(homeC.score ?? h) || 0, away: Number(awayC.score ?? a) || 0 };
  const rosterOf = (id: string) => summary.rosters?.find((r) => r.team.id === id);
  const focusTeam = focus === "home" ? homeC : awayC;
  const standings = standingsFrom(summary, focusTeam.team.displayName, focusTeam.team.id);
  const competition = opts.competitionName ?? turkishCompetition(summary.header?.league?.name ?? "");

  const draft = {
    home,
    away,
    competition,
    date: dateTr(comp?.date),
    venue: summary.gameInfo?.venue?.fullName ?? "",
    score,
    ...(halftime ? { halftime } : {}),
    focus,
    goals,
    cards,
    stats: statsFrom(summary, homeC.team.id, awayC.team.id),
    lineups: {
      ...(lineupFrom(rosterOf(homeC.team.id)) ? { home: lineupFrom(rosterOf(homeC.team.id)) } : {}),
      ...(lineupFrom(rosterOf(awayC.team.id)) ? { away: lineupFrom(rosterOf(awayC.team.id)) } : {}),
    },
    substitutions,
    standings: standings.rows,
    ...(standings.rows.length ? { standingsTitle: competition ? `${competition} puan durumu` : "Puan durumu" } : {}),
    sources: ["ESPN maç verisi"],
    brand: opts.brand ?? { name: "" },
  };
  return matchSchema.parse(draft);
}

/** Skor tablosundaki tamamlanmis ve takip edilen takimi iceren maclar. */
export function trackedFinishedEvents(events: EspnScoreboardEvent[]): { event: EspnScoreboardEvent; team: TrackedTeam }[] {
  const out: { event: EspnScoreboardEvent; team: TrackedTeam }[] = [];
  for (const event of events) {
    if (!event.status?.type?.completed) continue;
    const ids = event.competitions?.[0]?.competitors?.map((c) => c.team.id) ?? [];
    const team = TRACKED_TEAMS.find((t) => ids.includes(t.espnId));
    if (team) out.push({ event, team });
  }
  return out;
}

/** "Galatasaray 4-2 Lille" gibi kisa baslik (odak takim once degil, ev sahibi once). */
export function eventTitle(event: EspnScoreboardEvent): string {
  const cs = event.competitions?.[0]?.competitors ?? [];
  const home = cs.find((c) => c.homeAway === "home");
  const away = cs.find((c) => c.homeAway === "away");
  if (!home || !away) return event.name;
  const name = (c: EspnCompetitor) => TRACKED_TEAMS.find((t) => t.espnId === c.team.id)?.name ?? turkishTeamName(c.team.displayName);
  return `${name(home)} ${home.score ?? ""}-${away.score ?? ""} ${name(away)}`.replace(/\s+/g, " ").trim();
}
