import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { HttpError } from "@/server/lib/api";
import { logger, recordEvent } from "@/server/lib/logger";
import {
  DEFAULT_LONGFORM_SETTINGS,
  longformSettingsSource,
  parseLongformSettings,
  parseVoiceStudioSettings,
  serializeLongformSettings,
} from "@/lib/longform-catalog";
import { assignProject, channelProjectIds } from "@/lib/channels";
import { loadChannelStore, updateChannelStore } from "@/server/services/channels";
import { applyChannelDefaults, channelVoiceDefaults } from "@/server/services/channel-setup";
import { createProject, createProjectSchema } from "@/server/services/projects";
import { saveEditedStory } from "@/server/services/story";
import { refreshAfterImageUpload, runLongformProduction } from "@/server/services/longform";
import { startShortsRender, suggestShortsSpec } from "@/server/services/longform-shorts";
import { uploadDirs } from "@/server/services/longform-uploads";
import { autoPickThumbnail } from "@/server/services/thumbnails";
import { autoPublishEnabled, autoPublishSafe, soonPublishAt } from "@/server/services/auto-publish";
import { polishTennisShortsSpec } from "@/lib/tennis-cards";
import { generateTennisCards, generateTennisThumbnail, readTennisDeck, tennisPaths } from "@/server/services/tennis-graphics";

/**
 * Court Lore otomatik hatti (24.10.2026), Kirilma Ani hattinin (sports-auto.ts) tenis karsiligi:
 *   olustur → Court Lore kanalinda Ingilizce proje + yazar brifi (longform/yazar-brifi.md)
 *   teslim  → yazarin senaryosu (longform/senaryo-yazar.md) + kart destesi (longform/tenis-kartlari.json)
 *             + ek (longform/tenis-ek.json: {"telaffuz": {"Ivanisevic": "Ee-vah-nee-sheh-vitch"}})
 *             → kartlar, senaryo, telaffuz, kanal sesi → ses + render + kapak + Shorts (YouTube'a YUKLEMEZ)
 * Iki seri: "legends" (tenis tarihi) ve "weekly" (pazar, haftanin tenisi). Yazar: zamanlanmis gorevde calisan Claude.
 * Kurallar: data/court-lore-yazim-rehberi.md (ilk saniyeden carpici giris).
 */

export const COURT_LORE_CHANNEL_ID = "kanal-65be347a";
export type TennisSeries = "legends" | "weekly";

function guidePath(): string {
  const candidates = [path.join(process.cwd(), "data", "court-lore-yazim-rehberi.md")];
  return candidates.find((p) => fs.existsSync(p)) ?? "";
}

function autoPaths(slug: string) {
  const dirs = uploadDirs(slug);
  return {
    ...dirs,
    brief: path.join(dirs.longform, "yazar-brifi.md"),
    writerScript: path.join(dirs.longform, "senaryo-yazar.md"),
    extras: path.join(dirs.longform, "tenis-ek.json"),
    deck: tennisPaths(slug).deck,
  };
}

const CARD_HELP = [
  "Kart destesi JSON: {\"brand\":\"Court Lore\",\"cards\":[{\"file\":\"S01\",\"spec\":{...}}, ...]}. file = sahne kodu (S01, S05a, S05b …);",
  "aynı sahnenin harfli kartları anlatım boyunca sırayla gösterilir. Her sahneye en az bir kart. Türler (surface: clay|grass|hard|indoor|neutral):",
  "- hook {big:\"14\", line:\"titles. One man.\", kicker?, sub?}  — S01 için: tek dev rakam/kelime",
  "- score {event, round?, date?, players:[{name,country?},{name,country?}], sets:[[6,4],[6,7,5]], winner:0|1, duration?, note?}  — tie-break: 3. sayı kaybedenin puanı",
  "- stats {title, items:[{value,label}] (1-4)}",
  "- timeline {title, items:[{year,text,highlight?}] (2-8)}",
  "- table {title, kicker?, columns:[…], rows:[[…]], highlight?}  — şampiyonlar, sıralama",
  "- quote {text, who, where?, direct?}  — direct:false (varsayılan) dolaylı anlatım; direct:true en çok bir kısa cümle, kaynaklı",
  "- chapter {number?:\"Chapter 1\", title, sub?}  — bölüm ilk sahnesi",
  "- photo {name, caption?}  — Wikimedia'dan özgür lisanslı fotoğraf aranır; bulunamazsa kart atlanır (sahnede başka kart da olsun)",
  "Kartta skor/rakam yalnız doğrulanmış veriden. Logo, maç görüntüsü yok.",
];

function writeBrief(slug: string, series: TennisSeries, title: string, topic: string): string {
  const p = autoPaths(slug);
  const words = series === "weekly" ? "1000-1300 kelime (6-8 dk)" : "1400-1900 kelime (8-11 dk)";
  const md = [
    `# Yazar brifi: ${title}`,
    "",
    ...(guidePath() ? [`Yazım rehberi (önce oku, kurallar bağlayıcı): ${guidePath()}`, ""] : []),
    `Seri: ${series === "weekly" ? "This Week in Tennis (pazar derlemesi)" : "Legends of the Court (tenis tarihi)"}`,
    `Konu: ${topic}`,
    "",
    "## Görev",
    `1. Senaryoyu İngilizce yaz: ${p.writerScript}`,
    "   - `# Başlık` (YouTube başlığı), sonra `## [S01] Sahne adı` sahneleri. Bölüm ilk sahnesi `## [S04] Chapter 1: …`, son bölüm `Epilogue: …`.",
    `   - ${words}. İLK CÜMLE en çarpıcı an (rehber §1). S02 sonunda erken abone çağrısı, son sahnenin sonunda kapanış çağrısı + yorum sorusu.`,
    "   - İLK 30 SN (rehber §1a): 0-5 sn en çarpıcı an/rakam, 5-15 sn gerilim/soru, 15-30 sn vaat; selam/künye yok, abone çağrısı 30. sn sonrası.",
    "   - Başlık: aranan ad ilk kelimelerde + merak, sonucu ele verme, ≤65 karakter (rehber §1b).",
    "   - TTS: rakamları yazıyla yaz (\"fourteen\", \"six-four\"), kısaltma/parantez/tırnak yok; skor \"six-four, six-three\".",
    "   - Her rakam ve olgu iki kaynakla doğrulanır; sondaki `## Sources` bölümüne kaynak adlarını yaz (okunmaz).",
    `2. Kart destesi: ${p.deck}`,
    ...CARD_HELP.map((l) => `   ${l}`),
    `3. Ek: ${p.extras}  {"telaffuz": {"Ivanišević": "Ee-vah-nee-sheh-vitch"}, "shorts": {"S04": "Federer Won Everything. Except Paris.", "S08": "…"}}`,
    "   - telaffuz: senaryodaki bütün zor isimler (İngilizce okuyucu için). shorts: her sahne için güçlü, dürüst bir Shorts başlığı (en çok 70 karakter, cümle parçası değil; panel o sahneden çıkan Short'a koyar).",
    "   - Kart destesine isteğe bağlı \"thumbnail\": {\"big\":\"112-4\",\"top\":\"Rafael Nadal · Roland Garros\",\"bottom\":\"He owned Paris\",\"photo\":\"Rafael Nadal\"} (yoksa S01 hook kartından).",
    "4. Teslim: POST /api/tennis/auto {\"action\":\"submit\",\"projectId\":\"<id>\"} (x-panel-key ile) ya da scripts/court-lore.ps1 teslim.",
  ].join("\n");
  fs.mkdirSync(p.longform, { recursive: true });
  fs.writeFileSync(p.brief, md, "utf8");
  return p.brief;
}

export async function createTennisProject(input: { title: string; series: TennisSeries; topic?: string }): Promise<{
  projectId: string;
  brief: string;
  writerScript: string;
  deck: string;
  extras: string;
}> {
  const topic = input.topic?.trim() || input.title;
  const body = createProjectSchema.parse({
    name: input.title,
    topic,
    genre: "Spor",
    targetDurationSeconds: input.series === "weekly" ? 420 : 600,
    storyLanguage: "English",
    speechLanguage: "English",
    speechPace: "normal",
    templateType: "longform",
    aspectRatio: "16:9",
    clipSeconds: 10,
    visualStyle: "documentary-stills",
    allowSubtitles: true,
    longformSettings: serializeLongformSettings({
      ...DEFAULT_LONGFORM_SETTINGS,
      genreId: "ozel",
      customGenre: input.series === "weekly" ? "This Week in Tennis" : "Tennis history",
      stillIntervalSeconds: 10,
      imageProvider: "upload",
    } as typeof DEFAULT_LONGFORM_SETTINGS),
  });
  const channelIds = channelProjectIds(await loadChannelStore(), COURT_LORE_CHANNEL_ID).map((x) => x.projectId);
  const channelVoice = await channelVoiceDefaults(COURT_LORE_CHANNEL_ID).catch(() => null);
  const project = await createProject(body, { channelProjectIds: channelIds, channelVoice });
  await updateChannelStore((store) => assignProject(store, project.id, COURT_LORE_CHANNEL_ID));
  await applyChannelDefaults(COURT_LORE_CHANNEL_ID, project.id);
  const p = autoPaths(project.slug);
  const brief = writeBrief(project.slug, input.series, input.title, topic);
  await recordEvent({ projectId: project.id, step: "longform", message: `Court Lore: proje açıldı (${input.series}), senaryo bekleniyor` });
  return { projectId: project.id, brief, writerScript: p.writerScript, deck: p.deck, extras: p.extras };
}

/** Court Lore sesi: kanal profili (Sunrise sesi, tempo 0.97) + cumleye gore tempo. Telaffuz listesi projeye yazilir. */
async function applyCourtLoreVoice(projectId: string, pronunciations: Record<string, string>): Promise<void> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const settings = parseLongformSettings(longformSettingsSource(project));
  const voice = await channelVoiceDefaults(COURT_LORE_CHANNEL_ID).catch(() => null);
  const lines = Object.entries(pronunciations)
    .filter(([a, b]) => a.trim() && String(b).trim())
    .map(([a, b]) => `${a.trim()} = ${String(b).trim()}`);
  settings.voiceSource = "voicestudio";
  settings.voiceStudio = parseVoiceStudioSettings({
    ...settings.voiceStudio,
    ...(voice ? { ...voice.settings, tempo: voice.tempo, language: voice.language } : {}),
    ...(voice?.voice ? { profileId: voice.voice, profileName: voice.voice, sadProfileId: voice.voice, sadProfileName: voice.voice } : {}),
    tempoVariation: true,
    accentFix: false,
    // Whisper telaffuz denetimi Türkçe kurallı (spor hattından devralınıyor); İngilizce anlatımda boşuna yeniden okutur
    pronunciationCheck: false,
    pronunciations: lines.join("\n"),
  });
  await prisma.project.update({ where: { id: projectId }, data: { longformSettings: serializeLongformSettings(settings) } });
}

export async function submitTennisScript(projectId: string, opts: { produce?: boolean; publishAt?: string | null } = {}): Promise<{
  saved: boolean;
  producing: boolean;
  cards: number;
  warnings: string[];
}> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const p = autoPaths(project.slug);
  if (!fs.existsSync(p.writerScript)) throw new HttpError(400, `Senaryo dosyası yok: ${p.writerScript}`);
  const script = fs.readFileSync(p.writerScript, "utf8").replace(/^\uFEFF/, "");
  if (!/^\s*##\s*\[S01\]/m.test(script)) throw new HttpError(400, "Senaryoda ## [S01] sahnesi yok");
  const deck = readTennisDeck(project.slug);
  if (!deck) throw new HttpError(400, `Kart destesi yok: ${p.deck}`);
  const warnings: string[] = [];

  // Her sahnenin en az bir karti olmali (yoksa gorsel slayt hatti o sahnede bos kalir)
  const scenes = [...script.matchAll(/^\s*##\s*\[(S\d{2})\]/gm)].map((m) => m[1]);
  const covered = new Set(deck.cards.filter((c) => c.spec.kind !== "photo").map((c) => c.file.slice(0, 3)));
  const bare = scenes.filter((s) => !covered.has(s));
  if (bare.length) throw new HttpError(400, `Kartsız sahne (fotoğraf kartı tek başına yetmez): ${bare.join(", ")}`);

  let telaffuz: Record<string, string> = {};
  let shortsTitles: Record<string, string> = {};
  if (fs.existsSync(p.extras)) {
    try {
      const ek = JSON.parse(fs.readFileSync(p.extras, "utf8").replace(/^\uFEFF/, "")) as { telaffuz?: Record<string, string>; shorts?: Record<string, string> };
      telaffuz = ek.telaffuz ?? {};
      shortsTitles = ek.shorts ?? {};
    } catch (err) {
      warnings.push(`tenis-ek.json okunamadı: ${err instanceof Error ? err.message : err}`);
    }
  }

  const graphics = await generateTennisCards(projectId);
  warnings.push(...graphics.warnings);
  const title = /^\s*#\s+(.+)$/m.exec(script)?.[1]?.trim();
  await saveEditedStory(projectId, { fullStory: script, ...(title ? { title } : {}) });
  try {
    await refreshAfterImageUpload(projectId);
  } catch {
    /* sahneler sonra eslesir */
  }
  await applyCourtLoreVoice(projectId, telaffuz);
  const produce = opts.produce !== false;
  if (produce) void produceAndShorts(projectId, { shortsTitles, publishAt: opts.publishAt ?? null });
  await recordEvent({ projectId, step: "longform", message: `Court Lore: senaryo + ${graphics.cards} kart teslim edildi${produce ? ", üretim başladı" : ""}` });
  return { saved: true, producing: produce, cards: graphics.cards, warnings };
}

/** Ses + render, kapak, Shorts (8) + render; otomatik yayin aciksa YouTube'a gizli + planli (Shorts/Instagram ardindan). */
async function produceAndShorts(projectId: string, opts: { shortsTitles: Record<string, string>; publishAt: string | null }): Promise<void> {
  try {
    await runLongformProduction(projectId, { step: "all" });
    // Kapak desteden (S01 hook + ilk fotograf karti); olmazsa genel belgesel kapagi
    const kapak = await generateTennisThumbnail(projectId).catch((err) => {
      logger.warn(`Court Lore kapağı üretilemedi (${projectId}): ${err instanceof Error ? err.message : err}`);
      return null;
    });
    if (!kapak) await autoPickThumbnail(projectId, { overwrite: true }).catch(() => undefined);
    // Spor kanalı günde 3 Short ister (Emre 24.10.2026): video başına 8
    await suggestShortsSpec(projectId, { replace: true, count: 8 });
    const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    const specFile = path.join(uploadDirs(project.slug).longform, "shorts.md");
    const script = fs.readFileSync(autoPaths(project.slug).writerScript, "utf8");
    if (fs.existsSync(specFile)) fs.writeFileSync(specFile, polishTennisShortsSpec(fs.readFileSync(specFile, "utf8"), script, opts.shortsTitles), "utf8");
    await startShortsRender(projectId);
    if (autoPublishEnabled(COURT_LORE_CHANNEL_ID)) {
      await autoPublishSafe(projectId, { publishAt: opts.publishAt || soonPublishAt(30), label: "Court Lore" });
    }
  } catch (err) {
    logger.warn(`Court Lore üretimi başarısız (${projectId}): ${err instanceof Error ? err.message : String(err)}`);
    await recordEvent({ projectId, step: "longform", message: `Court Lore üretimi durdu: ${err instanceof Error ? err.message : String(err)}` }).catch(() => undefined);
  }
}

/** Court Lore projeleri (rutinin "bu hafta yapıldı mı" kontrolü için) */
export async function courtLoreProjects(): Promise<Array<{ projectId: string; name: string; createdAt: string }>> {
  const ids = channelProjectIds(await loadChannelStore(), COURT_LORE_CHANNEL_ID).map((x) => x.projectId);
  const rows = await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, createdAt: true }, orderBy: { createdAt: "desc" } });
  return rows.map((r) => ({ projectId: r.id, name: r.name, createdAt: r.createdAt.toISOString() }));
}
