import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { HttpError } from "@/server/lib/api";
import { logger, recordEvent } from "@/server/lib/logger";
import {
  ESPN_BASE,
  ESPN_LEAGUES,
  TRACKED_TEAMS,
  espnSummaryToMatch,
  eventTitle,
  trackedFinishedEvents,
  type EspnScoreboardEvent,
  type EspnSummary,
} from "@/lib/sports-espn";
import { matchSchema, type SportsMatch } from "@/lib/sports-match";
import { unfilledPlaceholders } from "@/lib/sports-script";
import {
  longformSettingsSource,
  parseLongformSettings,
  parseVoiceStudioSettings,
  serializeLongformSettings,
  DEFAULT_LONGFORM_SETTINGS,
} from "@/lib/longform-catalog";
import { assignProject, channelProjectIds } from "@/lib/channels";
import { loadChannelStore, updateChannelStore } from "@/server/services/channels";
import { applyChannelDefaults, channelVoiceDefaults } from "@/server/services/channel-setup";
import { createProject, createProjectSchema } from "@/server/services/projects";
import { generateSportsGraphics, writeSportsScript } from "@/server/services/sports-project";
import { saveEditedStory } from "@/server/services/story";
import { refreshAfterImageUpload, runLongformProduction } from "@/server/services/longform";
import { FOOTBALL_VOICE, lockFootballVoice } from "@/lib/football-voice";
import { startShortsRender, suggestShortsSpec } from "@/server/services/longform-shorts";
import { uploadDirs } from "@/server/services/longform-uploads";
import { autoPickThumbnail } from "@/server/services/thumbnails";
import { autoPublishEnabled, autoPublishSafe, soonPublishAt } from "@/server/services/auto-publish";
import { appendLanguageLexicon, readLanguageLexicon } from "@/server/services/pronunciation-lexicon";
import { missingForeignNames } from "@/lib/pronunciation-lexicon";

/**
 * Otomatik mac sonu hatti (Kirilma Ani spor kanali):
 *   tara     → ESPN'de takip edilen takimlarin (GS, FB, BJK) biten maclari
 *   hazirla  → proje + mac verisi + grafikler + iskelet + haber listesi + yazar brifi (longform/yazar-brifi.md)
 *   teslim   → yazarin senaryosu (longform/senaryo-yazar.md) + ek veri (longform/mac-ek.json) → grafik yenile,
 *              senaryoyu kaydet, Turkce ses varsa ses + render + Shorts (YouTube'a YUKLEMEZ)
 * Yazar: Windows zamanlanmis gorevinde calisan Claude.
 * Kayit: data/spor-otomatik.json.
 */

export const SPORTS_CHANNEL_ID = "kanal-8f76cf80";
/** Calisma aninda birlestirilir (derleme izleyicisi klasoru taramasin). */
const registryFile = () => path.join(process.cwd(), "data", "spor-otomatik.json");
/** Yazim rehberi: ortam degiskeni > data/spor-yazim-rehberi.md > Emre'nin klasoru; hicbiri yoksa brifte satir olmaz. */
function styleGuidePath(): string {
  const candidates = [
    process.env.TUFANBEYLI_YAZIM_REHBERI || "",
    path.join(process.cwd(), "data", "spor-yazim-rehberi.md"),
    path.join(process.cwd(), "data", "spor-yazim-rehberi.md"),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) ?? "";
}

export type AutoStage = "prepared" | "written" | "waiting-voice" | "producing" | "done" | "failed" | "skipped";

export interface AutoEntry {
  eventId: string;
  league: string;
  title: string;
  date: string;
  projectId?: string;
  stage: AutoStage;
  note?: string;
  updatedAt: string;
}

interface Registry {
  events: Record<string, AutoEntry>;
}

function readRegistry(): Registry {
  try {
    const parsed = JSON.parse(fs.readFileSync(registryFile(), "utf8")) as Registry;
    return { events: parsed.events ?? {} };
  } catch {
    return { events: {} };
  }
}

function writeEntry(entry: Omit<AutoEntry, "updatedAt">): AutoEntry {
  const reg = readRegistry();
  const full = { ...reg.events[entry.eventId], ...entry, updatedAt: new Date().toISOString() };
  reg.events[entry.eventId] = full;
  fs.mkdirSync(path.dirname(registryFile()), { recursive: true });
  fs.writeFileSync(registryFile(), JSON.stringify(reg, null, 2), "utf8");
  return full;
}

export function autoRegistry(): AutoEntry[] {
  return Object.values(readRegistry().events).sort((a, b) => b.date.localeCompare(a.date));
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return (await res.json()) as T;
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

/** Son `days` gundeki biten maclar (takip edilen takimlar); kayittaki asamayla birlikte. */
export async function scanFinishedMatches(days = 3): Promise<(AutoEntry & { processed: boolean })[]> {
  const reg = readRegistry();
  const found = new Map<string, AutoEntry & { processed: boolean }>();
  for (const league of ESPN_LEAGUES) {
    for (let i = 0; i < days; i++) {
      const day = ymd(new Date(Date.now() - i * 86_400_000));
      let events: EspnScoreboardEvent[] = [];
      try {
        events = (await fetchJson<{ events?: EspnScoreboardEvent[] }>(`${ESPN_BASE}/${league.slug}/scoreboard?dates=${day}`)).events ?? [];
      } catch (err) {
        logger.warn(`ESPN tarama hatasi (${league.slug} ${day}): ${err instanceof Error ? err.message : err}`);
        continue;
      }
      for (const { event } of trackedFinishedEvents(events)) {
        const prev = reg.events[event.id];
        found.set(event.id, {
          eventId: event.id,
          league: league.slug,
          title: eventTitle(event),
          date: event.date,
          stage: prev?.stage ?? "prepared",
          ...(prev?.projectId ? { projectId: prev.projectId } : {}),
          ...(prev?.note ? { note: prev.note } : {}),
          updatedAt: prev?.updatedAt ?? "",
          processed: !!prev,
        });
      }
    }
  }
  return [...found.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** Odak takimin sonraki maci (takip edilen liglerde, 14 gun icinde). */
async function findNextMatch(teamEspnId: string, afterIso: string): Promise<SportsMatch["next"] | undefined> {
  const after = new Date(afterIso).getTime() + 3 * 3600_000;
  let best = null as { at: number; ev: EspnScoreboardEvent; league: string } | null;
  for (let i = 0; i < 14; i++) {
    const day = ymd(new Date(after + i * 86_400_000));
    for (const league of ESPN_LEAGUES) {
      let events: EspnScoreboardEvent[] = [];
      try {
        events = (await fetchJson<{ events?: EspnScoreboardEvent[] }>(`${ESPN_BASE}/${league.slug}/scoreboard?dates=${day}`)).events ?? [];
      } catch {
        continue;
      }
      for (const ev of events) {
        const ids = ev.competitions?.[0]?.competitors?.map((c) => c.team.id) ?? [];
        const at = new Date(ev.date).getTime();
        if (ids.includes(teamEspnId) && at > after && (!best || at < best.at)) best = { at, ev, league: league.name };
      }
    }
    if (best) break;
  }
  if (!best) return undefined;
  const title = eventTitle({ ...best.ev, competitions: best.ev.competitions.map((c) => ({ ...c, competitors: c.competitors.map((x) => ({ ...x, score: undefined })) })) });
  const [home, away] = title.split(/\s*-\s*/);
  const when = new Date(best.at).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
  return {
    home: home?.trim() || title,
    away: away?.trim() || "",
    competition: best.league,
    date: when,
    ...(best.ev.competitions?.[0]?.venue?.fullName ? { venue: best.ev.competitions[0].venue.fullName } : {}),
  };
}

// ---------------------------------------------------------------------------
// Haberler (yalniz baslik + kaynak + baglanti; metin kopyalanmaz)

export interface NewsItem {
  title: string;
  source: string;
  link: string;
  date: string;
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function rssItems(xml: string): { title: string; link: string; date: string; source: string }[] {
  const items: { title: string; link: string; date: string; source: string }[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const body = m[1];
    const tag = (name: string) => decodeXml(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(body)?.[1] ?? "");
    items.push({ title: tag("title"), link: tag("link"), date: tag("pubDate"), source: tag("source") });
  }
  return items;
}

export async function fetchMatchNews(match: SportsMatch, kickoffIso: string): Promise<NewsItem[]> {
  const kickoff = new Date(kickoffIso).getTime() || Date.now();
  // Yalniz mac sonu haberleri (bitis dudugu ~105. dakika) ve sonraki 2 gun
  const from = kickoff + 105 * 60_000;
  const to = kickoff + 48 * 3600_000;
  const focusName = match.focus === "home" ? match.home.name : match.away.name;
  const rival = match.focus === "home" ? match.away.name : match.home.name;
  const queries = [
    `${match.home.name} ${match.away.name}`,
    `${focusName} ${rival} maç sonu`,
    `${focusName} ${rival} yorum`,
    `${focusName} teknik direktör açıklama`,
  ];
  // Mac oncesi / yayin / bahis basliklari bilgi tasimaz
  const junk = /canl[ıi]|izle|hangi kanal|saat ka[çc]|şifresiz|sifresiz|bahis|misli|iddaa|ilk 11|muhtemel|tahmin|ne zaman|yay[ıi]n saat|hava durumu/i;
  const out = new Map<string, NewsItem>();
  for (const q of queries) {
    try {
      const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=tr&gl=TR&ceid=TR:tr`;
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) continue;
      for (const it of rssItems(await res.text())) {
        const t = new Date(it.date).getTime();
        if (!Number.isFinite(t) || t < from || t > to) continue;
        // Google basliga " - Kaynak" ekler
        const source = it.source || /\s-\s([^-]+)$/.exec(it.title)?.[1]?.trim() || "";
        const title = source ? it.title.replace(new RegExp(`\\s-\\s${source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "") : it.title;
        if (junk.test(title)) continue;
        if (!out.has(title)) out.set(title, { title, source, link: it.link, date: new Date(t).toISOString() });
      }
    } catch (err) {
      logger.warn(`Haber akisi okunamadi (${q}): ${err instanceof Error ? err.message : err}`);
    }
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 60);
}

// ---------------------------------------------------------------------------
// Hazirla

function autoPaths(slug: string) {
  const dirs = uploadDirs(slug);
  return {
    ...dirs,
    brief: path.join(dirs.longform, "yazar-brifi.md"),
    news: path.join(dirs.longform, "haberler.json"),
    writerScript: path.join(dirs.longform, "senaryo-yazar.md"),
    extras: path.join(dirs.longform, "mac-ek.json"),
    espn: path.join(dirs.longform, "espn-ozet.json"),
  };
}

async function createMatchProject(match: SportsMatch): Promise<string> {
  const name = `${match.home.name} ${match.score.home}-${match.score.away} ${match.away.name} | Maç sonu`;
  const body = createProjectSchema.parse({
    name,
    topic: `${match.home.name} – ${match.away.name} maç sonu yorumu (${match.competition}, ${match.date})`,
    genre: "Spor",
    targetDurationSeconds: 720,
    storyLanguage: "Turkish",
    speechLanguage: "Turkish",
    speechPace: "normal",
    templateType: "longform",
    aspectRatio: "16:9",
    clipSeconds: 10,
    visualStyle: "documentary-stills",
    allowSubtitles: true,
    longformSettings: serializeLongformSettings({
      ...DEFAULT_LONGFORM_SETTINGS,
      genreId: "ozel",
      customGenre: "Maç sonu yorum",
      stillIntervalSeconds: 10,
      imageProvider: "upload",
    } as typeof DEFAULT_LONGFORM_SETTINGS),
  });
  const channelIds = channelProjectIds(await loadChannelStore(), SPORTS_CHANNEL_ID).map((x) => x.projectId);
  const channelVoice = await channelVoiceDefaults(SPORTS_CHANNEL_ID).catch(() => null);
  const project = await createProject(body, { channelProjectIds: channelIds, channelVoice });
  await updateChannelStore((store) => assignProject(store, project.id, SPORTS_CHANNEL_ID));
  await applyChannelDefaults(SPORTS_CHANNEL_ID, project.id);
  return project.id;
}

function lineFor(match: SportsMatch): string[] {
  const t = (side: "home" | "away") => (side === "home" ? match.home.name : match.away.name);
  const lines: string[] = [];
  lines.push(`Skor: ${match.home.name} ${match.score.home}-${match.score.away} ${match.away.name}` + (match.halftime ? ` (ilk yarı ${match.halftime.home}-${match.halftime.away})` : ""));
  lines.push(`Organizasyon: ${match.competition} · ${match.date} · ${match.venue}`);
  lines.push(`Kanalın odak takımı: ${t(match.focus)}`);
  lines.push("", "Goller:");
  for (const g of match.goals) lines.push(`- ${g.minute}' ${t(g.team)}: ${g.player}${g.ownGoal ? " (kendi kalesine)" : ""}${g.penalty ? " (penaltı)" : ""}${g.assist ? ` · asist ${g.assist}` : ""}${g.note ? ` · ${g.note}` : ""}`);
  lines.push("", "Kartlar:");
  for (const c of match.cards) lines.push(`- ${c.minute}' ${t(c.team)}: ${c.player} (${c.type === "yellow" ? "sarı" : c.type === "red" ? "kırmızı" : "ikinci sarıdan kırmızı"})`);
  lines.push("", "İstatistik (ev - deplasman):");
  for (const s of match.stats) lines.push(`- ${s.label}: ${s.home}${s.percent ? "%" : ""} - ${s.away}${s.percent ? "%" : ""}`);
  for (const side of ["home", "away"] as const) {
    const l = match.lineups[side];
    if (!l) continue;
    lines.push("", `${t(side)} ilk 11 (${l.formation}):`, `- ${l.players.map((p) => p.name).join(", ")}`);
  }
  lines.push("", "Değişiklikler:");
  for (const s of match.substitutions) lines.push(`- ${s.minute}' ${t(s.team)}: ${s.out} çıktı, ${s.in} girdi`);
  if (match.standings.length) {
    lines.push("", `${match.standingsTitle ?? "Puan durumu"}:`);
    for (const r of match.standings) lines.push(`- ${r.pos}. ${r.team} ${r.pts} puan${r.played !== undefined ? ` (${r.played} maç)` : ""}`);
  }
  if (match.next) {
    lines.push("", `Sıradaki maç: ${match.next.home} - ${match.next.away} · ${match.next.competition ?? ""} · ${match.next.date ?? ""}${match.next.venue ? ` · ${match.next.venue}` : ""}`);
  }
  return lines;
}

function writeBrief(slug: string, match: SportsMatch, news: NewsItem[], skeleton: string): string {
  const p = autoPaths(slug);
  const md = [
    `# Yazar brifi: ${match.home.name} ${match.score.home}-${match.score.away} ${match.away.name}`,
    "",
    ...(styleGuidePath() ? [`Yazım rehberi (önce oku, kurallar bağlayıcı): ${styleGuidePath()}`, ""] : []),
    "## Görev",
    `1. Aşağıdaki veriye ve haberlere bakarak senaryoyu yaz: ${p.writerScript}`,
    "   - Biçim iskeletteki gibi: `# Başlık`, `## [S01] ...` sahneleri AYNI kodlarla (grafikler bu kodlara bağlı). Sahne silme/ekleme yapma.",
    "   - Hiçbir `[YORUM...]` yeri kalmasın. 10-13 dakika (~1500-1900 kelime). Dil Türkçe, Emre'nin ağzından birinci tekil.",
    "   - Oyuncu adlarını Türkçe doğru yaz (Barış Alper Yılmaz, Uğurcan Çakır ...).",
    "   - İLK 30 SN (rehber §3): 0-5 sn skor + en büyük olay tek cümle, 5-15 sn gerilim/soru, 15-30 sn vaat; selam/künye yok, abone çağrısı 30. sn sonrası.",
    `2. İsteğe bağlı ek veri: ${p.extras}  (JSON: { "verdict": "...", "manOfTheMatch": "...", "ratings": [{"name":"...","team":"home|away","rating":7.5,"comment":"..."}], "moments": [{"minute":"61","title":"...","text":"...","team":"away"}], "names": {"Baris Alper Yilmaz":"Barış Alper Yılmaz"} })`,
    "   - **telaffuz (zorunlu):** senaryoda geçen TÜM yabancı özel isimler (oyuncu, hoca, takım, şehir, stat) için Türkçe okunuş yazımı: \"telaffuz\": {\"Osimhen\":\"Osimen\",\"Lille\":\"Lil\",\"Greenwood\":\"Grinvud\"}. Tek kelime (soyad) ya da tam ad; yalnız sese gider, altyazı doğru yazımda kalır. Türkçe isimleri yazma.",
    "   - ratings ve moments grafiklere de basılır; yalnız veriye dayanan notlar ver. ratings en fazla 7 oyuncu (kart 7 satır alır), moments en fazla 4.",
    `3. Teslim: POST /api/sports/auto {"action":"submit","projectId":"<id>"} (x-panel-key ile).`,
    "",
    "## Maç verisi (ESPN)",
    ...lineFor(match),
    "",
    "## Haber başlıkları (bilgi ve hava için; cümle KOPYALAMA, alıntıyı kaynağıyla ve kısaltarak ver)",
    ...news.map((n) => `- ${n.title} — ${n.source} (${n.date.slice(0, 16).replace("T", " ")}) ${n.link}`),
    "",
    "## Mevcut iskelet (sahne kodları ve grafik yerleşimi buna göre)",
    "",
    skeleton,
  ].join("\n");
  fs.writeFileSync(p.brief, md, "utf8");
  return p.brief;
}

/** Grafiklerdeki marka = kanal kaydindaki ad (kanal yeniden adlandirilirsa kendiliginden degisir). */
async function sportsChannelName(): Promise<string> {
  const store = await loadChannelStore().catch(() => null);
  return store?.channels.find((c) => c.id === SPORTS_CHANNEL_ID)?.name ?? "Kırılma Anı";
}

export async function prepareMatch(input: { eventId: string; league: string; projectId?: string }): Promise<{
  projectId: string;
  brief: string;
  writerScript: string;
  extras: string;
  title: string;
}> {
  const league = ESPN_LEAGUES.find((l) => l.slug === input.league);
  if (!league) throw new HttpError(400, "Lig takip listesinde yok");
  if (!/^\d{4,12}$/.test(input.eventId)) throw new HttpError(400, "Geçersiz maç kimliği");
  const summary = await fetchJson<EspnSummary>(`${ESPN_BASE}/${league.slug}/summary?event=${input.eventId}`);
  if (!summary.header?.competitions?.[0]?.status?.type?.completed) throw new HttpError(409, "Maç henüz bitmedi");
  const ids = summary.header.competitions[0].competitors?.map((c) => c.team.id) ?? [];
  const focus = TRACKED_TEAMS.find((t) => ids.includes(t.espnId));
  let match = espnSummaryToMatch(summary, {
    focusEspnId: focus?.espnId,
    competitionName: league.name,
    brand: { name: await sportsChannelName() },
  });
  const kickoff = summary.header.competitions[0].date ?? new Date().toISOString();
  if (focus) {
    const next = await findNextMatch(focus.espnId, kickoff).catch(() => undefined);
    if (next) match = { ...match, next };
  }

  const reg = readRegistry();
  const projectId = input.projectId ?? reg.events[input.eventId]?.projectId ?? (await createMatchProject(match));
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const p = autoPaths(project.slug);
  fs.mkdirSync(p.longform, { recursive: true });
  fs.writeFileSync(p.espn, JSON.stringify(summary), "utf8");

  await generateSportsGraphics(projectId, { match });
  const skeleton = await writeSportsScript(projectId, { match, save: false });
  const news = await fetchMatchNews(match, kickoff);
  fs.writeFileSync(p.news, JSON.stringify(news, null, 2), "utf8");
  const brief = writeBrief(project.slug, match, news, skeleton.script);

  const title = `${match.home.name} ${match.score.home}-${match.score.away} ${match.away.name}`;
  writeEntry({ eventId: input.eventId, league: league.slug, title, date: kickoff, projectId, stage: "prepared" });
  await recordEvent({ projectId, step: "longform", message: `Otomatik maç sonu: veri + ${news.length} haber + grafikler hazır, senaryo bekleniyor` });
  return { projectId, brief, writerScript: p.writerScript, extras: p.extras, title };
}

// ---------------------------------------------------------------------------
// Teslim

interface Extras {
  verdict?: string;
  manOfTheMatch?: string;
  ratings?: unknown[];
  moments?: unknown[];
  names?: Record<string, string>;
  /** Senaryodaki yabanci ozel isimlerin Turkce okunusu {"Osimhen":"Osimen"}; ortak telaffuz sozlugune eklenir */
  telaffuz?: Record<string, string>;
}

/** Mac verisindeki kisi/takim/stat adlari (telaffuz kontrolu icin). */
function matchPersonNames(match: SportsMatch): string[] {
  const out = new Set<string>([match.home.name, match.away.name, match.venue]);
  for (const g of match.goals) [g.player, g.assist].forEach((n) => n && out.add(n));
  for (const c of match.cards) out.add(c.player);
  for (const sub of match.substitutions) [sub.in, sub.out].forEach((n) => n && out.add(n));
  for (const side of [match.lineups.home, match.lineups.away]) {
    side?.players.forEach((p) => out.add(p.name));
    if (side?.coach) out.add(side.coach);
  }
  match.ratings.forEach((r) => out.add(r.name));
  if (match.manOfTheMatch) out.add(match.manOfTheMatch);
  return [...out].filter(Boolean);
}

function renameAll<T>(value: T, names: Record<string, string>): T {
  const entries = Object.entries(names).filter(([a, b]) => a && b && a !== b);
  if (!entries.length) return value;
  let text = JSON.stringify(value);
  for (const [from, to] of entries) text = text.split(JSON.stringify(from).slice(1, -1)).join(JSON.stringify(to).slice(1, -1));
  return JSON.parse(text) as T;
}

/** Futbol projesine SABİT futbol sesini yazar (Emre 24.10.2026; src/lib/football-voice.ts). ses-profilleri.json'a bakılmaz. */
export async function applyTurkishVoice(projectId: string): Promise<string | null> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const settings = parseLongformSettings(longformSettingsSource(project));
  settings.voiceSource = "voicestudio";
  settings.voiceStudio = parseVoiceStudioSettings(lockFootballVoice({ ...settings.voiceStudio }));
  await prisma.project.update({ where: { id: projectId }, data: { longformSettings: serializeLongformSettings(settings) } });
  return FOOTBALL_VOICE.profileId;
}

export async function submitWrittenScript(projectId: string, opts: { produce?: boolean } = {}): Promise<{
  saved: boolean;
  voice: string | null;
  producing: boolean;
  warnings: string[];
}> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const p = autoPaths(project.slug);
  if (!fs.existsSync(p.writerScript)) throw new HttpError(400, `Senaryo dosyası yok: ${p.writerScript}`);
  let script = fs.readFileSync(p.writerScript, "utf8").replace(/^\uFEFF/, "");
  const left = unfilledPlaceholders(script);
  if (left.length) throw new HttpError(400, `Senaryoda ${left.length} doldurulmamış [YORUM] yeri var`);
  const warnings: string[] = [];

  // Ek veri → mac verisine; grafikler yenilenir (notlar, kritik anlar, macin adami, dogru isimler)
  const saved = JSON.parse(fs.readFileSync(path.join(p.longform, "mac.json"), "utf8")) as { match: SportsMatch };
  let match: SportsMatch = { ...saved.match, brand: { ...saved.match.brand, name: await sportsChannelName() } };
  if (fs.existsSync(p.extras)) {
    try {
      const extras = JSON.parse(fs.readFileSync(p.extras, "utf8").replace(/^\uFEFF/, "")) as Extras;
      const next = {
        ...match,
        ...(extras.verdict ? { verdict: extras.verdict } : {}),
        ...(extras.manOfTheMatch ? { manOfTheMatch: extras.manOfTheMatch } : {}),
        ...(Array.isArray(extras.ratings) ? { ratings: extras.ratings } : {}),
        ...(Array.isArray(extras.moments) ? { moments: extras.moments } : {}),
      };
      const renamed = extras.names ? renameAll(next, extras.names) : next;
      const parsed = matchSchema.safeParse(renamed);
      if (parsed.success) match = parsed.data;
      else warnings.push(`Ek veri okunamadı: ${parsed.error.issues[0]?.message ?? ""}`);
      if (extras.names) script = renameAll(script, extras.names);
      if (extras.telaffuz && typeof extras.telaffuz === "object") {
        const added = appendLanguageLexicon("tr", Object.entries(extras.telaffuz).map(([word, say]) => ({ word, say: String(say) })), `${match.home.name}-${match.away.name}`);
        if (added.length) await recordEvent({ projectId, step: "longform", message: `Telaffuz sözlüğüne ${added.length} isim eklendi` });
      }
    } catch (err) {
      warnings.push(`mac-ek.json okunamadı: ${err instanceof Error ? err.message : err}`);
    }
  }
  // Sozlukte okunusu olmayan yabanci gorunumlu isimler: uyari (yazar mac-ek.json "telaffuz"a eklemeli)
  const missing = missingForeignNames(matchPersonNames(match), readLanguageLexicon("tr")).filter((n) => script.includes(n));
  if (missing.length) warnings.push(`Telaffuzu sözlükte olmayan isimler: ${missing.join(", ")} (mac-ek.json "telaffuz")`);
  const graphics = await generateSportsGraphics(projectId, { match });
  warnings.push(...graphics.warnings);

  const title = /^\s*#\s+(.+)$/m.exec(script)?.[1]?.trim();
  await saveEditedStory(projectId, { fullStory: script, ...(title ? { title } : {}) });
  try {
    await refreshAfterImageUpload(projectId);
  } catch {
    /* sahneler sonra eslesir */
  }

  const eventId = Object.values(readRegistry().events).find((e) => e.projectId === projectId)?.eventId;
  const voice = await applyTurkishVoice(projectId);
  const produce = opts.produce !== false;
  if (!voice) {
    if (eventId) writeEntry({ ...readRegistry().events[eventId], stage: "waiting-voice", note: "Türkçe ses (Ses Stüdyosu › Türkçe sesim) seçilmemiş" });
    await recordEvent({ projectId, step: "longform", message: "Senaryo hazır; Türkçe ses seçilmediği için seslendirme bekliyor (Ses Stüdyosu › Türkçe sesim)" });
    return { saved: true, voice: null, producing: false, warnings };
  }
  if (!produce) {
    if (eventId) writeEntry({ ...readRegistry().events[eventId], stage: "written" });
    return { saved: true, voice, producing: false, warnings };
  }
  if (eventId) writeEntry({ ...readRegistry().events[eventId], stage: "producing" });
  void produceAndShorts(projectId, eventId);
  return { saved: true, voice, producing: true, warnings };
}

/** Ses + render, sonra Shorts onerisi + render; otomatik yayin acikken (data/otomatik-yayin.json) YouTube'a gizli + ~20 dk sonra planli. */
async function produceAndShorts(projectId: string, eventId: string | undefined): Promise<void> {
  try {
    await runLongformProduction(projectId, { step: "all" });
    // Kapak: 4 tasarim uretilir, ilki secilir (Emre YouTube sekmesinde degistirebilir)
    await autoPickThumbnail(projectId, { overwrite: true }).catch((err) =>
      logger.warn(`Otomatik kapak üretilemedi (${projectId}): ${err instanceof Error ? err.message : err}`)
    );
    await suggestShortsSpec(projectId, { replace: true, count: 3 });
    await startShortsRender(projectId);
    const auto = autoPublishEnabled(SPORTS_CHANNEL_ID);
    if (eventId) writeEntry({ ...readRegistry().events[eventId], stage: "done", note: auto ? "Video, kapak ve Shorts hazır; otomatik yayınlanıyor (gizli + planlı)" : "Video, kapak ve Shorts hazır; ana videoyu yükleyince Shorts linkiyle planlanır" });
    // Mac sonu sicakken: ~20 dk sonra yayin (Emre 24.10.2026 kanallari ajana birakti)
    if (auto) await autoPublishSafe(projectId, { publishAt: soonPublishAt(20), label: "Kırılma Anı" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (eventId) writeEntry({ ...readRegistry().events[eventId], stage: "failed", note: msg.slice(0, 300) });
    logger.warn(`Otomatik maç sonu üretimi başarısız (${projectId}): ${msg}`);
  }
}

export function markSkipped(eventId: string, note: string): AutoEntry {
  const prev = readRegistry().events[eventId];
  if (!prev) throw new HttpError(404, "Kayıt yok");
  return writeEntry({ ...prev, stage: "skipped", note });
}
