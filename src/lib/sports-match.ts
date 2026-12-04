import { z } from "zod";

/**
 * Mac sonu yorum — mac verisi (saf; sunucu, istemci ve test ortak).
 *
 * Telif kurali: burada yalnizca metin, sayi ve renk tutulur. Arma, logo, oyuncu fotografi YOK.
 * Veriyi kullanici girer; uretici hicbir sonucu kendisi uydurmaz.
 *
 * Hizli giris bicimi (her satir "Anahtar: deger", ogeler "|" ile ayrilir):
 *   Lille 1-2 Galatasaray | Sampiyonlar Ligi 4. hafta | 21.10.2026 | Stade Pierre-Mauroy
 *   Renkler: Lille #E01E37 #1B2A4A | Galatasaray #A90432 #FDB912
 *   Kisaltma: Lille LIL | Galatasaray GS
 *   Takim: Galatasaray            (kanalin takip ettigi taraf; yoksa ev sahibi)
 *   Ilk yari: 1-0
 *   Gol: 23' Lille - David | 58' Galatasaray - Osimhen (pen) | 81' Galatasaray - Baris Alper (asist: Sara)
 *   Kart: 34' Galatasaray - Torreira (sari) | 77' Lille - Andre (kirmizi)
 *   Istatistik: Topa sahip olma 54-46 | Sut 14-11 | Isabetli sut 4-6 | xG 1.3-1.9 | Korner 6-3
 *   Dizilis Galatasaray 4-2-3-1: 1 Muslera; Boey, Nelsson, Sanchez, Angelino; Torreira, Lemina; Sara, Mertens, Baris Alper; Osimhen
 *   TD: Lille - Genesio | Galatasaray - Okan Buruk
 *   Degisiklik: 67' Galatasaray - Mertens > Yilmaz | 75' Lille - Zhegrova yerine Haraldsson
 *   Not: Osimhen 8.5 Macin adami | Galatasaray - Sara 7 Oyunu kurdu
 *   Macin adami: Osimhen
 *   Kritik: 67' Degisiklik oyunu cevirdi - Iki forvetle baski artti
 *   Puan: 1 Galatasaray 4 9 +5 | 2 Lille 4 7 +2
 *   Siradaki: Galatasaray - Fenerbahce | Super Lig 10. hafta | 25.10.2026 20:00 | RAMS Park
 *   Hukum: Galatasaray Fransa'dan uc puanla donuyor
 *   Kaynak: UEFA, Mackolik
 *   Kanal: Doksan Arti #F5B700 #E63946
 * Dizilis oyuncu sirasi: kaleci, sonra her hat SAGDAN SOLA (sag bek once). ";" hat ayirir; yoksa dizilise gore bolunur.
 */

export type Side = "home" | "away";

const hex = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .transform((s) => s.toUpperCase());

export const teamSchema = z.object({
  name: z.string().min(1),
  short: z.string().default(""),
  primary: hex.default("#D7263D"),
  secondary: hex.default("#FFFFFF"),
});
export type SportsTeam = z.infer<typeof teamSchema>;

const sideSchema = z.enum(["home", "away"]);

export const goalSchema = z.object({
  minute: z.string(),
  team: sideSchema,
  player: z.string(),
  assist: z.string().optional(),
  note: z.string().optional(),
  penalty: z.boolean().optional(),
  ownGoal: z.boolean().optional(),
});
export type SportsGoal = z.infer<typeof goalSchema>;

export const cardSchema = z.object({
  minute: z.string(),
  team: sideSchema,
  player: z.string(),
  type: z.enum(["yellow", "red", "second_yellow"]).default("yellow"),
});
export type SportsCard = z.infer<typeof cardSchema>;

export const statSchema = z.object({
  label: z.string(),
  home: z.number(),
  away: z.number(),
  percent: z.boolean().optional(),
});
export type SportsStat = z.infer<typeof statSchema>;

export const lineupPlayerSchema = z.object({
  name: z.string(),
  number: z.number().int().optional(),
  /** 0 = kaleci, 1.. = hatlar (defans → forvet) */
  line: z.number().int().min(0),
  /** hat icindeki sira (0 = sag kanat) */
  index: z.number().int().min(0),
  /** hattaki oyuncu sayisi */
  of: z.number().int().min(1),
});
export type LineupPlayer = z.infer<typeof lineupPlayerSchema>;

export const lineupSchema = z.object({
  formation: z.string().default(""),
  coach: z.string().optional(),
  players: z.array(lineupPlayerSchema).default([]),
});
export type SportsLineup = z.infer<typeof lineupSchema>;

export const substitutionSchema = z.object({
  minute: z.string(),
  team: sideSchema,
  out: z.string(),
  in: z.string(),
});
export type SportsSubstitution = z.infer<typeof substitutionSchema>;

export const ratingSchema = z.object({
  name: z.string(),
  team: sideSchema.optional(),
  rating: z.number().min(0).max(10),
  comment: z.string().optional(),
});
export type SportsRating = z.infer<typeof ratingSchema>;

export const momentSchema = z.object({
  minute: z.string(),
  title: z.string(),
  text: z.string().default(""),
  team: sideSchema.optional(),
});
export type SportsMoment = z.infer<typeof momentSchema>;

export const standingRowSchema = z.object({
  pos: z.number().int(),
  team: z.string(),
  played: z.number().int().optional(),
  pts: z.number().int(),
  gd: z.number().int().optional(),
});
export type StandingRow = z.infer<typeof standingRowSchema>;

export const nextMatchSchema = z.object({
  home: z.string(),
  away: z.string(),
  competition: z.string().optional(),
  date: z.string().optional(),
  venue: z.string().optional(),
});
export type NextMatch = z.infer<typeof nextMatchSchema>;

export const brandSchema = z.object({
  name: z.string().default(""),
  accent: hex.default("#F5B700"),
  accent2: hex.default("#E63946"),
});
export type SportsBrand = z.infer<typeof brandSchema>;

export const matchSchema = z.object({
  home: teamSchema,
  away: teamSchema,
  competition: z.string().default(""),
  date: z.string().default(""),
  venue: z.string().default(""),
  score: z.object({ home: z.number().int().min(0), away: z.number().int().min(0) }),
  halftime: z.object({ home: z.number().int().min(0), away: z.number().int().min(0) }).optional(),
  focus: sideSchema.default("home"),
  verdict: z.string().optional(),
  goals: z.array(goalSchema).default([]),
  cards: z.array(cardSchema).default([]),
  stats: z.array(statSchema).default([]),
  lineups: z.object({ home: lineupSchema.optional(), away: lineupSchema.optional() }).default({}),
  substitutions: z.array(substitutionSchema).default([]),
  ratings: z.array(ratingSchema).default([]),
  manOfTheMatch: z.string().optional(),
  moments: z.array(momentSchema).default([]),
  standings: z.array(standingRowSchema).default([]),
  standingsTitle: z.string().optional(),
  next: nextMatchSchema.optional(),
  sources: z.array(z.string()).default([]),
  brand: brandSchema.default({}),
});
export type SportsMatch = z.infer<typeof matchSchema>;

export const DEFAULT_HOME_COLORS = { primary: "#D7263D", secondary: "#FFFFFF" };
export const DEFAULT_AWAY_COLORS = { primary: "#1F6FEB", secondary: "#FFFFFF" };

/** Hizli giris sablonu (bos form icin ornek; takimlar ve oyuncular uydurma). */
export const QUICK_ENTRY_TEMPLATE = [
  "Ev Sahibi FC 1-2 Deplasman SK | Lig 4. hafta | 21.10.2026 | Örnek Stadyumu",
  "Renkler: Ev Sahibi FC #E01E37 #1B2A4A | Deplasman SK #F2B705 #0B3D91",
  "Kısaltma: Ev Sahibi FC EVS | Deplasman SK DEP",
  "Takım: Deplasman SK",
  "İlk yarı: 1-0",
  "Gol: 23' Ev Sahibi FC - Kaya | 58' Deplasman SK - Demir (pen) | 81' Deplasman SK - Şahin (asist: Öztürk)",
  "Kart: 34' Deplasman SK - Yıldız (sarı) | 88' Ev Sahibi FC - Aydın (kırmızı)",
  "İstatistik: Topa sahip olma 54-46 | Şut 14-11 | İsabetli şut 4-6 | xG 1.3-1.9 | Korner 6-3 | Faul 12-9 | Pas isabeti 86-81",
  "Diziliş Ev Sahibi FC 4-3-3: 1 Arslan; 2 Koç, 4 Kurt, 5 Özdemir, 3 Çelik; 8 Aslan, 6 Polat, 10 Kılıç; 7 Doğan, 9 Kaya, 11 Erdem",
  "Diziliş Deplasman SK 4-2-3-1: 1 Güneş; 2 Aksoy, 4 Bulut, 5 Tekin, 3 Ateş; 6 Yıldız, 8 Bozkurt; 7 Öztürk, 10 Demir, 11 Şahin; 9 Uçar",
  "TD: Ev Sahibi FC - Ahmet Hoca | Deplasman SK - Mehmet Hoca",
  "Değişiklik: 67' Deplasman SK - Bozkurt > Keskin | 75' Ev Sahibi FC - Erdem > Turan",
  "Not: Deplasman SK - Demir 8.5 Maçın adamı | Deplasman SK - Şahin 7.5 Golü attı | Deplasman SK - Yıldız 5.5 Kartı erken gördü | Ev Sahibi FC - Kaya 7 Golünü attı",
  "Kritik: 67' Değişiklik oyunu çevirdi - Orta saha tazelendi, baskı arttı | 81' Galibiyet golü - Kontra atakta net bitiricilik",
  "Puan: 1 Deplasman SK 4 9 +5 | 2 Ev Sahibi FC 4 7 +2 | 3 Üçüncü Spor 4 6 +1 | 4 Dördüncü FK 4 4 -2",
  "Sıradaki: Deplasman SK - Üçüncü Spor | Lig 5. hafta | 25.10.2026 20:00 | Örnek Arena",
  "Hüküm: Deplasman SK zor deplasmandan üç puanla dönüyor",
  "Kaynak: Resmî maç raporu",
].join("\n");

// ---------------------------------------------------------------------------
// Yardimcilar

/** Turkce duyarsiz anahtar: "İstatistik" → "istatistik", "Diziliş" → "dizilis" */
export function foldKey(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/â/g, "a")
    .replace(/î/g, "i")
    .replace(/û/g, "u")
    .replace(/\s+/g, " ")
    .trim();
}

function num(text: string): number {
  return Number(text.replace(",", "."));
}

function splitItems(value: string): string[] {
  return value
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** "23'", "45+2'", "90+4" → "23", "45+2", "90+4" */
const MINUTE = /^\s*(\d{1,3}(?:\s*\+\s*\d{1,2})?)\s*['’′.]?\s*(?:dk\.?)?\s*/i;

export function minuteValue(minute: string): number {
  const m = /^(\d+)(?:\+(\d+))?/.exec(minute.replace(/\s/g, ""));
  if (!m) return 0;
  return Number(m[1]) + (m[2] ? Number(m[2]) / 100 : 0);
}

export function parseFormation(formation: string): number[] {
  const parts = formation
    .split(/[-–.\s]+/)
    .map((p) => Number(p))
    .filter((n) => Number.isInteger(n) && n > 0);
  return parts.reduce((a, b) => a + b, 0) === 10 ? parts : [];
}

/**
 * Oyuncu listesini hatlara yerlestirir. groups verilirse (";" ile ayrilmis hatlar) once kaleci,
 * sonra hatlar; yoksa duz listeyi diziliste gore boler.
 */
export function assignLineupSlots(
  names: { name: string; number?: number }[],
  formation: string,
  groups?: { name: string; number?: number }[][]
): { formation: string; players: LineupPlayer[] } {
  let lines: { name: string; number?: number }[][] = [];
  if (groups && groups.length >= 2 && groups.reduce((a, g) => a + g.length, 0) === names.length) {
    lines = groups;
  } else {
    const shape = parseFormation(formation);
    if (shape.length > 0 && names.length === 11) {
      lines = [names.slice(0, 1)];
      let at = 1;
      for (const n of shape) {
        lines.push(names.slice(at, at + n));
        at += n;
      }
    } else if (names.length > 0) {
      // Dizilis yok/uyumsuz: kaleci + 4-4-2 benzeri kaba dagilim
      const rest = names.slice(1);
      const per = Math.max(1, Math.ceil(rest.length / 3));
      lines = [names.slice(0, 1)];
      for (let i = 0; i < rest.length; i += per) lines.push(rest.slice(i, i + per));
    }
  }
  const players: LineupPlayer[] = [];
  lines.forEach((line, li) =>
    line.forEach((p, idx) => players.push({ name: p.name, number: p.number, line: li, index: idx, of: line.length }))
  );
  const derived = lines
    .slice(1)
    .map((l) => l.length)
    .join("-");
  const validGiven = parseFormation(formation).length > 0;
  return { formation: validGiven ? formation.replace(/\s+/g, "") : derived, players };
}

function parsePlayerToken(raw: string): { name: string; number?: number } | null {
  const t = raw.trim().replace(/\s+/g, " ");
  if (!t) return null;
  const lead = /^(\d{1,2})[.)]?\s+(.+)$/.exec(t);
  if (lead) return { number: Number(lead[1]), name: lead[2].trim() };
  const trail = /^(.+?)\s*\((\d{1,2})\)$/.exec(t);
  if (trail) return { number: Number(trail[2]), name: trail[1].trim() };
  return { name: t };
}

export function parseLineupText(text: string, formation: string): { formation: string; players: LineupPlayer[] } {
  const groups = text
    .split(";")
    .map((g) =>
      g
        .split(",")
        .map(parsePlayerToken)
        .filter((p): p is { name: string; number?: number } => !!p)
    )
    .filter((g) => g.length > 0);
  const flat = groups.flat();
  return assignLineupSlots(flat, formation, groups.length >= 2 ? groups : undefined);
}

const PERCENT_LABEL = /sahip|isabet(i| orani| yuzdesi)|oran|yuzde|basari|%/;

export function parseStatItem(item: string): SportsStat | null {
  const m = /^(.*?)\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)\s*(%?)\s*(?:-|–|—|:|\/|vs)\s*(-?\d+(?:[.,]\d+)?)\s*(%?)\s*$/i.exec(item.trim());
  if (!m || !m[1].trim()) return null;
  const label = m[1].trim().replace(/[:=]$/, "").trim();
  const percent = !!(m[3] || m[5]) || PERCENT_LABEL.test(foldKey(label));
  return { label, home: num(m[2]), away: num(m[4]), ...(percent ? { percent: true } : {}) };
}

/** "Lille 1-2 Galatasaray" → takimlar + skor */
function parseScoreLine(text: string): { home: string; away: string; h: number; a: number } | null {
  const m = /^(.+?)\s+(\d{1,2})\s*[-–:]\s*(\d{1,2})\s+(.+)$/.exec(text.trim());
  if (!m) return null;
  return { home: m[1].trim(), h: Number(m[2]), a: Number(m[3]), away: m[4].trim() };
}

/** "Ev Sahibi FC - Kaya" icinden takim tarafini bulur; takim yazilmamissa null. */
export function resolveSide(token: string, home: { name: string; short?: string }, away: { name: string; short?: string }): Side | null {
  const t = foldKey(token);
  if (!t) return null;
  if (/^(ev|ev sahibi|home|1)$/.test(t)) return "home";
  if (/^(dep|deplasman|away|konuk|2)$/.test(t)) return "away";
  const candidates: [Side, string][] = [
    ["home", foldKey(home.name)],
    ["away", foldKey(away.name)],
    ["home", foldKey(home.short || "")],
    ["away", foldKey(away.short || "")],
  ];
  for (const [side, name] of candidates) if (name && t === name) return side;
  for (const [side, name] of candidates) if (name && name.length >= 3 && (name.startsWith(t) || t.startsWith(name))) return side;
  return null;
}

/** "Takim - icerik" ya da "Takim: icerik" → [taraf, icerik]; takim yoksa [null, tumu]. */
function splitTeamPrefix(
  text: string,
  home: { name: string; short?: string },
  away: { name: string; short?: string }
): [Side | null, string] {
  const m = /^(.+?)\s*(?:\s-\s|\s–\s|\s—\s|:)\s*(.+)$/.exec(text);
  if (m) {
    const side = resolveSide(m[1], home, away);
    if (side) return [side, m[2].trim()];
  }
  return [null, text.trim()];
}

function parseHexes(text: string): string[] {
  return (text.match(/#[0-9a-f]{6}\b/gi) || []).map((h) => h.toUpperCase());
}

// ---------------------------------------------------------------------------
// Hizli giris

export interface QuickEntryResult {
  match: SportsMatch | null;
  /** Anlasilmayan satirlar / ogeler (kullaniciya gosterilir). */
  warnings: string[];
}

/** Satir basindaki anahtar → alan */
function keyOf(rawKey: string): string | null {
  const k = foldKey(rawKey);
  if (/^renk(ler)?$/.test(k)) return "colors";
  if (/^(kisaltma|kisa ad|kisa adlar)$/.test(k)) return "short";
  if (/^(takim|takimim|odak)$/.test(k)) return "focus";
  if (/^(ilk yari|iy|devre)$/.test(k)) return "halftime";
  if (/^gol(ler)?$/.test(k)) return "goals";
  if (/^kart(lar)?$/.test(k)) return "cards";
  if (/^(istatistik|istatistikler|stat)$/.test(k)) return "stats";
  if (/^(dizilis|ilk 11|kadro)\b/.test(k)) return "lineup";
  if (/^(td|teknik direktor|teknik direktorler)$/.test(k)) return "coach";
  if (/^(degisiklik|degisiklikler|oyuncu degisikligi)$/.test(k)) return "subs";
  if (/^(not|notlar|oyuncu notlari|puanlama)$/.test(k)) return "ratings";
  if (/^(macin adami|mvp)$/.test(k)) return "motm";
  if (/^(kritik|kritik an|kritik anlar|an)$/.test(k)) return "moments";
  if (/^(puan|puan durumu|puan tablosu|tablo)$/.test(k)) return "standings";
  if (/^(puan durumu basligi|tablo basligi)$/.test(k)) return "standingsTitle";
  if (/^(siradaki|siradaki mac|sonraki mac)$/.test(k)) return "next";
  if (/^(hukum|ozet)$/.test(k)) return "verdict";
  if (/^(kaynak|kaynaklar)$/.test(k)) return "sources";
  if (/^kanal$/.test(k)) return "brand";
  return null;
}

export function parseQuickEntry(text: string): QuickEntryResult {
  const warnings: string[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("//"));

  let header: ReturnType<typeof parseScoreLine> = null;
  let headerRest: string[] = [];
  const body: { key: string; head: string; value: string; raw: string }[] = [];
  for (const line of lines) {
    const kv = /^([^:#|]{1,40}?)\s*:\s*(.*)$/.exec(line);
    const key = kv ? keyOf(kv[1]) : null;
    if (kv && key) {
      body.push({ key, head: kv[1], value: kv[2].trim(), raw: line });
      continue;
    }
    if (!header) {
      const parts = splitItems(line);
      const score = parts.length ? parseScoreLine(parts[0]) : null;
      if (score) {
        header = score;
        headerRest = parts.slice(1);
        continue;
      }
    }
    warnings.push(`Anlaşılmadı: ${line}`);
  }
  if (!header) {
    return { match: null, warnings: ["İlk satır skor olmalı: \"Ev Sahibi 1-2 Deplasman | Lig | tarih | stadyum\"", ...warnings] };
  }

  const home: SportsTeam = { name: header.home, short: "", ...DEFAULT_HOME_COLORS };
  const away: SportsTeam = { name: header.away, short: "", ...DEFAULT_AWAY_COLORS };
  const draft: Record<string, unknown> & {
    goals: SportsGoal[];
    cards: SportsCard[];
    stats: SportsStat[];
    substitutions: SportsSubstitution[];
    ratings: SportsRating[];
    moments: SportsMoment[];
    standings: StandingRow[];
    lineups: { home?: SportsLineup; away?: SportsLineup };
    sources: string[];
  } = {
    home,
    away,
    competition: headerRest[0] ?? "",
    date: headerRest[1] ?? "",
    venue: headerRest[2] ?? "",
    score: { home: header.h, away: header.a },
    goals: [],
    cards: [],
    stats: [],
    substitutions: [],
    ratings: [],
    moments: [],
    standings: [],
    lineups: {},
    sources: [],
  };

  // Renk ve kisaltma once: diger satirlar takim adini kisaltmayla da yazabilir.
  for (const row of body.filter((r) => r.key === "colors" || r.key === "short")) {
    for (const item of splitItems(row.value)) {
      if (row.key === "colors") {
        const colors = parseHexes(item);
        const name = item.replace(/#[0-9a-f]{6}\b/gi, "").trim();
        const side = resolveSide(name, home, away);
        if (!side || colors.length === 0) {
          warnings.push(`Renk anlaşılmadı: ${item}`);
          continue;
        }
        const team = side === "home" ? home : away;
        team.primary = colors[0];
        if (colors[1]) team.secondary = colors[1];
      } else {
        const m = /^(.+)\s+(\S{2,5})$/.exec(item);
        const side = m ? resolveSide(m[1], home, away) : null;
        if (!m || !side) {
          warnings.push(`Kısaltma anlaşılmadı: ${item}`);
          continue;
        }
        (side === "home" ? home : away).short = m[2].toLocaleUpperCase("tr-TR");
      }
    }
  }

  for (const row of body) {
    const items = splitItems(row.value);
    switch (row.key) {
      case "colors":
      case "short":
        break;
      case "focus": {
        const side = resolveSide(row.value, home, away);
        if (side) draft.focus = side;
        else warnings.push(`Takım anlaşılmadı: ${row.value}`);
        break;
      }
      case "halftime": {
        const m = /(\d{1,2})\s*[-–:]\s*(\d{1,2})/.exec(row.value);
        if (m) draft.halftime = { home: Number(m[1]), away: Number(m[2]) };
        else warnings.push(`İlk yarı skoru anlaşılmadı: ${row.value}`);
        break;
      }
      case "goals":
        for (const item of items) {
          const g = parseGoalItem(item, home, away);
          if (g) draft.goals.push(g);
          else warnings.push(`Gol anlaşılmadı: ${item}`);
        }
        break;
      case "cards":
        for (const item of items) {
          const c = parseCardItem(item, home, away);
          if (c) draft.cards.push(c);
          else warnings.push(`Kart anlaşılmadı: ${item}`);
        }
        break;
      case "stats":
        for (const item of items) {
          const s = parseStatItem(item);
          if (s) draft.stats.push(s);
          else warnings.push(`İstatistik anlaşılmadı: ${item}`);
        }
        break;
      case "lineup": {
        // "Dizilis Galatasaray 4-2-3-1" (anahtar) + oyuncular (deger)
        const headText = row.head.replace(/^\s*(diziliş|dizilis|ilk 11|kadro)\s*/i, "").trim();
        const fm = /(\d(?:\s*-\s*\d){2,4})\s*$/.exec(headText);
        const formation = fm ? fm[1].replace(/\s+/g, "") : "";
        const teamText = fm ? headText.slice(0, fm.index).trim() : headText;
        const side = resolveSide(teamText, home, away);
        if (!side) {
          warnings.push(`Diziliş takımı anlaşılmadı: ${row.head}`);
          break;
        }
        const parsed = parseLineupText(row.value, formation);
        if (parsed.players.length !== 11) warnings.push(`${side === "home" ? home.name : away.name}: ilk 11'de ${parsed.players.length} oyuncu var`);
        draft.lineups[side] = { ...(draft.lineups[side] ?? {}), formation: parsed.formation, players: parsed.players };
        break;
      }
      case "coach":
        for (const item of items) {
          const [side, rest] = splitTeamPrefix(item, home, away);
          if (!side) {
            warnings.push(`TD anlaşılmadı: ${item}`);
            continue;
          }
          draft.lineups[side] = { formation: "", players: [], ...(draft.lineups[side] ?? {}), coach: rest };
        }
        break;
      case "subs":
        for (const item of items) {
          const s = parseSubItem(item, home, away);
          if (s) draft.substitutions.push(s);
          else warnings.push(`Değişiklik anlaşılmadı: ${item}`);
        }
        break;
      case "ratings":
        for (const item of items) {
          const r = parseRatingItem(item, home, away);
          if (r) {
            draft.ratings.push(r);
            if (/ma[cç][iı]n adam[iı]/i.test(r.comment || "") && !draft.manOfTheMatch) draft.manOfTheMatch = r.name;
          } else warnings.push(`Not anlaşılmadı: ${item}`);
        }
        break;
      case "motm":
        draft.manOfTheMatch = row.value;
        break;
      case "moments":
        for (const item of items) {
          const m = parseMomentItem(item, home, away);
          if (m) draft.moments.push(m);
          else warnings.push(`Kritik an anlaşılmadı: ${item}`);
        }
        break;
      case "standings":
        for (const item of items) {
          const m = /^(\d{1,2})[.)]?\s+(.+?)\s+(\d{1,2})\s+(\d{1,3})(?:\s+([+-]?\d{1,3}))?$/.exec(item);
          if (m) {
            draft.standings.push({
              pos: Number(m[1]),
              team: m[2].trim(),
              played: Number(m[3]),
              pts: Number(m[4]),
              ...(m[5] !== undefined ? { gd: Number(m[5]) } : {}),
            });
          } else warnings.push(`Puan satırı anlaşılmadı: ${item} (sıra takım oynanan puan averaj)`);
        }
        break;
      case "standingsTitle":
        draft.standingsTitle = row.value;
        break;
      case "next": {
        const teams = items[0] ? /^(.+?)\s+(?:-|–|—|vs\.?)\s+(.+)$/i.exec(items[0]) : null;
        if (!teams) {
          warnings.push(`Sıradaki maç anlaşılmadı: ${row.value}`);
          break;
        }
        draft.next = {
          home: teams[1].trim(),
          away: teams[2].trim(),
          ...(items[1] ? { competition: items[1] } : {}),
          ...(items[2] ? { date: items[2] } : {}),
          ...(items[3] ? { venue: items[3] } : {}),
        };
        break;
      }
      case "verdict":
        draft.verdict = row.value;
        break;
      case "sources":
        draft.sources.push(...row.value.split(/[|,]/).map((s) => s.trim()).filter(Boolean));
        break;
      case "brand": {
        const colors = parseHexes(row.value);
        draft.brand = {
          name: row.value.replace(/#[0-9a-f]{6}\b/gi, "").trim(),
          ...(colors[0] ? { accent: colors[0] } : {}),
          ...(colors[1] ? { accent2: colors[1] } : {}),
        };
        break;
      }
    }
  }

  draft.goals.sort((a, b) => minuteValue(a.minute) - minuteValue(b.minute));
  draft.cards.sort((a, b) => minuteValue(a.minute) - minuteValue(b.minute));
  draft.substitutions.sort((a, b) => minuteValue(a.minute) - minuteValue(b.minute));
  draft.moments.sort((a, b) => minuteValue(a.minute) - minuteValue(b.minute));
  draft.standings.sort((a, b) => a.pos - b.pos);

  const goalCount = (side: Side) => draft.goals.filter((g) => g.team === side).length;
  if (draft.goals.length > 0 && (goalCount("home") !== header.h || goalCount("away") !== header.a)) {
    warnings.push(`Gol listesi skorla uyuşmuyor (${goalCount("home")}-${goalCount("away")} gol girildi, skor ${header.h}-${header.a})`);
  }

  const parsed = matchSchema.safeParse(draft);
  if (!parsed.success) {
    return { match: null, warnings: [...warnings, ...parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`)] };
  }
  return { match: parsed.data, warnings };
}

function stripParens(text: string): { body: string; parens: string[] } {
  const parens: string[] = [];
  const body = text.replace(/\(([^)]*)\)/g, (_m, inner: string) => {
    parens.push(inner.trim());
    return " ";
  });
  return { body: body.replace(/\s+/g, " ").trim(), parens };
}

function parseGoalItem(item: string, home: SportsTeam, away: SportsTeam): SportsGoal | null {
  const mm = MINUTE.exec(item);
  if (!mm) return null;
  const minute = mm[1].replace(/\s/g, "");
  const { body, parens } = stripParens(item.slice(mm[0].length));
  const [side, player] = splitTeamPrefix(body, home, away);
  if (!side || !player) return null;
  const goal: SportsGoal = { minute, team: side, player };
  const notes: string[] = [];
  for (const p of parens) {
    const f = foldKey(p);
    const assist = /^(asist|as\.?|assist)\s*[:\-]?\s*(.+)$/i.exec(p);
    if (assist) goal.assist = assist[2].trim();
    else if (/^(pen|penalti|penaltı|p)$/.test(f) || f === "penalti") goal.penalty = true;
    else if (/^(kk|kendi kalesine|own goal|og)$/.test(f)) goal.ownGoal = true;
    else if (p) notes.push(p);
  }
  if (notes.length) goal.note = notes.join(", ");
  return goal;
}

function parseCardItem(item: string, home: SportsTeam, away: SportsTeam): SportsCard | null {
  const mm = MINUTE.exec(item);
  if (!mm) return null;
  const { body, parens } = stripParens(item.slice(mm[0].length));
  const [side, player] = splitTeamPrefix(body, home, away);
  if (!side || !player) return null;
  const f = foldKey(parens.join(" "));
  const type: SportsCard["type"] = /ikinci sari|2\. sari|cift sari/.test(f) ? "second_yellow" : /kirmizi|red/.test(f) ? "red" : "yellow";
  return { minute: mm[1].replace(/\s/g, ""), team: side, player, type };
}

function parseSubItem(item: string, home: SportsTeam, away: SportsTeam): SportsSubstitution | null {
  const mm = MINUTE.exec(item);
  if (!mm) return null;
  const [side, rest] = splitTeamPrefix(item.slice(mm[0].length).trim(), home, away);
  if (!side) return null;
  let out = "";
  let inn = "";
  const arrow = /^(.+?)\s*(?:->|→|>|⇒|=>)\s*(.+)$/.exec(rest);
  const yerine = /^(.+?)\s+yerine\s+(.+)$/i.exec(rest);
  const commaYerine = /^(.+?),\s*(.+?)\s+yerine$/i.exec(rest);
  if (arrow) [out, inn] = [arrow[1], arrow[2]];
  else if (commaYerine) [inn, out] = [commaYerine[1], commaYerine[2]];
  else if (yerine) [out, inn] = [yerine[1], yerine[2]];
  else return null;
  out = out.replace(/['’](n[ıiuü]n|[ıiuü]n)$/i, "").trim();
  return { minute: mm[1].replace(/\s/g, ""), team: side, out, in: inn.trim() };
}

function parseRatingItem(item: string, home: SportsTeam, away: SportsTeam): SportsRating | null {
  const [side, rest] = splitTeamPrefix(item, home, away);
  const m = /^(.+?)\s+(\d{1,2}(?:[.,]\d{1,2})?)(?:\s*\/\s*10)?(?:\s+[-–:]?\s*(.*))?$/.exec(rest);
  if (!m) return null;
  const rating = num(m[2]);
  if (!(rating >= 0 && rating <= 10)) return null;
  return {
    name: m[1].trim(),
    rating,
    ...(side ? { team: side } : {}),
    ...(m[3]?.trim() ? { comment: m[3].trim() } : {}),
  };
}

function parseMomentItem(item: string, home: SportsTeam, away: SportsTeam): SportsMoment | null {
  const mm = MINUTE.exec(item);
  if (!mm) return null;
  let rest = item.slice(mm[0].length).trim();
  let team: Side | undefined;
  const tagged = /^\[([^\]]+)\]\s*(.*)$/.exec(rest);
  if (tagged) {
    const side = resolveSide(tagged[1], home, away);
    if (side) {
      team = side;
      rest = tagged[2];
    }
  }
  const sep = /\s(?:-|–|—)\s|:\s/.exec(rest);
  const title = (sep ? rest.slice(0, sep.index) : rest).trim();
  const text = sep ? rest.slice(sep.index + sep[0].length).trim() : "";
  if (!title) return null;
  return { minute: mm[1].replace(/\s/g, ""), title, text, ...(team ? { team } : {}) };
}

/** Metin ya da JSON → mac verisi. */
export function parseMatchInput(input: { text?: string; match?: unknown }): QuickEntryResult {
  if (input.match && typeof input.match === "object") {
    const parsed = matchSchema.safeParse(input.match);
    if (parsed.success) return { match: parsed.data, warnings: [] };
    return { match: null, warnings: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  }
  const text = (input.text ?? "").trim();
  if (text.startsWith("{")) {
    try {
      return parseMatchInput({ match: JSON.parse(text) });
    } catch {
      return { match: null, warnings: ["JSON okunamadı"] };
    }
  }
  if (!text) return { match: null, warnings: ["Maç verisi boş"] };
  return parseQuickEntry(text);
}

// ---------------------------------------------------------------------------
// Bicim yardimcilari (grafik + senaryo)

/** 1.3 → "1,3"; 54 → "54"; 8.25 → "8,25" */
export function formatNumberTr(n: number): string {
  if (!Number.isFinite(n)) return "";
  const rounded = Math.round(n * 100) / 100;
  return String(rounded).replace(".", ",");
}

export function teamOf(match: SportsMatch, side: Side): SportsTeam {
  return side === "home" ? match.home : match.away;
}

export function otherSide(side: Side): Side {
  return side === "home" ? "away" : "home";
}

export function shortName(team: SportsTeam): string {
  if (team.short) return team.short;
  const letters = team.name.replace(/[^\p{L}\s]/gu, "").trim();
  return letters.slice(0, 3).toLocaleUpperCase("tr-TR");
}

export type MatchResult = "home" | "away" | "draw";

export function matchResult(match: SportsMatch): MatchResult {
  if (match.score.home > match.score.away) return "home";
  if (match.score.home < match.score.away) return "away";
  return "draw";
}

/** Gollerden turetilen kritik anlar (kullanici kritik an girmediyse). */
export function effectiveMoments(match: SportsMatch): SportsMoment[] {
  if (match.moments.length > 0) return match.moments;
  let h = 0;
  let a = 0;
  return match.goals.map((g) => {
    if (g.team === "home") h += 1;
    else a += 1;
    const team = teamOf(match, g.team);
    return {
      minute: g.minute,
      title: `${team.name} golü: ${g.player}`,
      text: `Skor ${h}-${a}${g.assist ? ` · Asist: ${g.assist}` : ""}${g.penalty ? " · Penaltı" : ""}`,
      team: g.team,
    };
  });
}

export function sortedRatings(match: SportsMatch, side?: Side): SportsRating[] {
  return match.ratings
    .filter((r) => !side || r.team === side || (!r.team && side === match.focus))
    .slice()
    .sort((x, y) => y.rating - x.rating);
}

export function manOfTheMatch(match: SportsMatch): SportsRating | null {
  if (match.manOfTheMatch) {
    const found = match.ratings.find((r) => foldKey(r.name) === foldKey(match.manOfTheMatch!));
    return found ?? { name: match.manOfTheMatch, rating: 0 };
  }
  const best = sortedRatings(match)[0];
  return best ?? null;
}
