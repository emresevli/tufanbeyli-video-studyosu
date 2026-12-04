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
import { prunePromptsByDuration, sceneDurations, type TimedSentence } from "@/lib/sunrise-auto";
import { parseFlowPromptFile } from "@/lib/flow-prompt-file";
import { polishTennisShortsSpec } from "@/lib/tennis-cards";
import { loadChannelStore, updateChannelStore } from "@/server/services/channels";
import { applyChannelDefaults, channelVoiceDefaults } from "@/server/services/channel-setup";
import { createProject, createProjectSchema } from "@/server/services/projects";
import { saveEditedStory } from "@/server/services/story";
import { longformDirs, refreshAfterImageUpload, runLongformProduction } from "@/server/services/longform";
import { flowPromptsSummary, saveFlowPromptFile, startFlowPromptsJob } from "@/server/services/longform-flow-prompts";
import { startShortsRender, suggestShortsSpec } from "@/server/services/longform-shorts";
import { autoPickThumbnail } from "@/server/services/thumbnails";
import { autoPublishEnabled, autoPublishSafe, soonPublishAt } from "@/server/services/auto-publish";
import { notify } from "@/server/services/notifications";

/**
 * The Sunrise Lands otomatik hatti (24.10.2026, Emre: "sunrise lands i de otomatik flowda uret"):
 *   olustur → kanalda Ingilizce anlati (gorsel kaynagi Flow kendi promptlarim, ses kanalin son anlatisindan) + yazar brifi
 *   teslim  → senaryo (longform/senaryo-yazar.md) + istemler (longform/istemler-yazar.md; her sahneye 3: S05a/b/c)
 *             + ek (longform/sunrise-ek.json {"telaffuz": {...}}) → sahne bolme → ses → sureye gore istem budama →
 *             Flow'da gorseller (stil referansi kanalin) → montaj → kapak → Shorts → otomatik yayin (gizli + planli).
 * Kurallar: data/sunrise-kurallar.md (sakin anlatim, carpici ilk cumle, beğen/abone cagrilari, kaynaklar).
 */

export const SUNRISE_CHANNEL_ID = "kanal-4d05af25";

function autoPaths(slug: string) {
  const d = longformDirs(slug);
  return {
    longform: d.longform,
    brief: path.join(d.longform, "yazar-brifi.md"),
    writerScript: path.join(d.longform, "senaryo-yazar.md"),
    prompts: path.join(d.longform, "istemler-yazar.md"),
    extras: path.join(d.longform, "sunrise-ek.json"),
    timestamps: path.join(d.longform, "timestamps.json"),
  };
}

function writeBrief(slug: string, title: string, topic: string): string {
  const p = autoPaths(slug);
  const md = [
    `# Yazar brifi: ${title}`,
    "",
    "Kurallar (önce oku, bağlayıcı): data/sunrise-kurallar.md ve son videonun yol haritası (Midas/Alexander).",
    `Konu: ${topic}`,
    "",
    "## Görev",
    `1. Senaryo (İngilizce, sakin anlatım): ${p.writerScript}`,
    "   - `# Başlık` (YouTube başlığı olur): aranan ad ilk kelimelerde + merak, sonu söylenmez, ≤65 karakter, '| History Documentary' eki yok",
    "     (\"Alexander and the Gordian Knot: What Really Happened in 333 BC\"). Sonra `## [S01] Sahne adı` … 24-28 sahne, 1700-2000 kelime (~13 dk).",
    "   - İLK CÜMLE en çarpıcı an/soru (\"For four hundred years, no one had been able to untie it.\"). S02 sonunda erken abone çağrısı",
    "     (\"If you enjoy forgotten stories from Anatolia's past, subscribe to The Sunrise Lands, so you don't miss the next one.\"),",
    "     son sahnenin sonunda kapanış çağrısı (beğen + abone + yorumda sıradaki hikâye). Bölüm ilk sahnesi `## [S05] Chapter II: …`, son `Epilogue: …`.",
    "   - İLK 30 SN: 0-5 sn soğuk açılış (en çarpıcı an/soru), 5-15 sn gerilim, 15-30 sn vaat; selam/kanal adı yok; abone çağrısı 30. sn sonrası.",
    "   - Her sahne güçlü bir cümleyle başlar (Shorts sahne başından kesilir).",
    "   - Her sahnenin altına `Kaynak: Herodotus 1.30` gibi satır (okunmaz). Efsane ile tarihi ayır; uydurma yok.",
    `2. Görsel istemleri: ${p.prompts}`,
    "   - HER sahneye 3 istem: `### S05a — kısa ad`, ``` içinde İngilizce istem; sonra S05b, S05c. Panel ses süresine göre fazlasını atar",
    "     (20 sn altı 1, 20–32 sn 2, üstü 3) → a en önemli görüntü olsun.",
    "   - İstem kalıbı (Midas prompts.md gibi): sahne + `Composition: wide 16:9 landscape …` + `Style: 19th-century oil painting on canvas,",
    "     visible brushstrokes, warm golden light, muted earth tones, soft focus, atmospheric haze, matching my reference image.`",
    "     + `Avoid: text, letters, watermarks, modern objects, photorealism.` Aynı karakter tekrar ederse aynı tarif.",
    `3. Ek: ${p.extras}  {"telaffuz": {"Halicarnassus": "Halicar-nassus"}} — kanal listesinde olmayan zor isimler.`,
    "4. Teslim: scripts/sunrise.ps1 teslim -ProjeId <id> (panel ses → görsel → video → yayın zincirini kendisi yürütür).",
  ].join("\n");
  fs.mkdirSync(p.longform, { recursive: true });
  fs.writeFileSync(p.brief, md, "utf8");
  return p.brief;
}

export async function createSunriseProject(input: { title: string; topic?: string }) {
  const topic = input.topic?.trim() || input.title;
  const body = createProjectSchema.parse({
    name: input.title,
    topic,
    genre: "Tarih Belgeseli",
    targetDurationSeconds: 780,
    storyLanguage: "English",
    speechLanguage: "English",
    speechPace: "normal",
    templateType: "longform",
    aspectRatio: "16:9",
    clipSeconds: 15,
    visualStyle: "documentary-stills",
    allowSubtitles: true,
  });
  const channelIds = channelProjectIds(await loadChannelStore(), SUNRISE_CHANNEL_ID).map((x) => x.projectId);
  const channelVoice = await channelVoiceDefaults(SUNRISE_CHANNEL_ID).catch(() => null);
  const project = await createProject(body, { channelProjectIds: channelIds, channelVoice });
  await updateChannelStore((store) => assignProject(store, project.id, SUNRISE_CHANNEL_ID));
  await applyChannelDefaults(SUNRISE_CHANNEL_ID, project.id);
  // Sunrise duzeni (Midas/Alexander): Flow kendi istemlerim, antik dunya muzigi, 0.6 sn gecis
  const fresh = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
  const s = parseLongformSettings(longformSettingsSource(fresh));
  const next = { ...s, genreId: "ozel", customGenre: "Tarih Belgeseli", imageProvider: "flow-prompts", musicFileName: "tema:antik-dunya", crossfadeSeconds: 0.6 } as typeof DEFAULT_LONGFORM_SETTINGS;
  await prisma.project.update({ where: { id: project.id }, data: { longformSettings: serializeLongformSettings(next) } });
  const p = autoPaths(project.slug);
  const brief = writeBrief(project.slug, input.title, topic);
  await recordEvent({ projectId: project.id, step: "longform", message: "Sunrise: proje açıldı, senaryo bekleniyor" });
  return { projectId: project.id, brief, writerScript: p.writerScript, prompts: p.prompts, extras: p.extras };
}

async function addPronunciations(projectId: string, extra: Record<string, string>): Promise<void> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const settings = parseLongformSettings(longformSettingsSource(project));
  const lines = (settings.voiceStudio.pronunciations || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const have = new Set(lines.map((l) => l.split("=")[0].trim().toLowerCase()));
  for (const [a, b] of Object.entries(extra)) if (a.trim() && String(b).trim() && !have.has(a.trim().toLowerCase())) lines.push(`${a.trim()} = ${String(b).trim()}`);
  settings.voiceStudio = parseVoiceStudioSettings({ ...settings.voiceStudio, pronunciations: lines.join("\n") });
  await prisma.project.update({ where: { id: projectId }, data: { longformSettings: serializeLongformSettings(settings) } });
}

export async function submitSunriseScript(projectId: string, opts: { publishAt?: string | null; produce?: boolean } = {}) {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const p = autoPaths(project.slug);
  if (!fs.existsSync(p.writerScript)) throw new HttpError(400, `Senaryo dosyası yok: ${p.writerScript}`);
  if (!fs.existsSync(p.prompts)) throw new HttpError(400, `İstem dosyası yok: ${p.prompts}`);
  const script = fs.readFileSync(p.writerScript, "utf8").replace(/^\uFEFF/, "");
  const promptText = fs.readFileSync(p.prompts, "utf8").replace(/^\uFEFF/, "");
  const scenes = [...script.matchAll(/^\s*##\s*\[(S\d{2})\]/gm)].map((m) => m[1]);
  if (!scenes.length) throw new HttpError(400, "Senaryoda ## [S01] sahnesi yok");
  const codes = new Set(parseFlowPromptFile(promptText).entries.map((e) => e.code.slice(0, 3).toUpperCase()));
  const bare = scenes.filter((s) => !codes.has(s));
  if (bare.length) throw new HttpError(400, `İstemi olmayan sahne: ${bare.join(", ")}`);
  let telaffuz: Record<string, string> = {};
  try {
    if (fs.existsSync(p.extras)) telaffuz = (JSON.parse(fs.readFileSync(p.extras, "utf8").replace(/^\uFEFF/, "")) as { telaffuz?: Record<string, string> }).telaffuz ?? {};
  } catch {
    /* ek okunamadi */
  }
  const title = /^\s*#\s+(.+)$/m.exec(script)?.[1]?.trim();
  await saveEditedStory(projectId, { fullStory: script, ...(title ? { title } : {}) });
  await addPronunciations(projectId, telaffuz);
  if (opts.produce !== false) void sunriseChain(projectId, { publishAt: opts.publishAt ?? null, promptText, fromStep: "beats" });
  await recordEvent({ projectId, step: "longform", message: `Sunrise: senaryo teslim edildi (${scenes.length} sahne), zincir başladı` });
  return { saved: true, scenes: scenes.length, producing: opts.produce !== false };
}

const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Zincir: (beats → tts) → istem budama → Flow → montaj → kapak → Shorts → yayin. fromStep "images": ses hazir projede gorselden devam.
 * promptText verilmezse longform/istemler-yazar.md okunur.
 */
export async function sunriseChain(projectId: string, opts: { publishAt: string | null; promptText?: string; fromStep?: "beats" | "images" }): Promise<void> {
  try {
    const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    const p = autoPaths(project.slug);
    if ((opts.fromStep ?? "beats") === "beats") {
      await runLongformProduction(projectId, { step: "beats" });
      await runLongformProduction(projectId, { step: "tts" });
    }
    const story = await prisma.story.findUnique({ where: { projectId_languageVariant: { projectId, languageVariant: "primary" } } });
    // Gorsel eklendikce panel sahneleri yeniden bolup voice.wav/timestamps.json'u silebiliyor (24.10.2026 Alexander);
    // ses cumle onbellegindeyse "tts" saniyeler icinde yeniden kurar
    if (!fs.existsSync(p.timestamps)) {
      await runLongformProduction(projectId, { step: "beats" });
      await runLongformProduction(projectId, { step: "tts" });
    }
    const timestamps = JSON.parse(fs.readFileSync(p.timestamps, "utf8")) as TimedSentence[];
    const durations = sceneDurations(story?.fullStory || "", timestamps);
    const pruned = prunePromptsByDuration(opts.promptText ?? fs.readFileSync(p.prompts, "utf8"), durations);
    await saveFlowPromptFile(projectId, pruned.text);
    await recordEvent({ projectId, step: "longform", message: `Sunrise: ${pruned.kept.length} görsel istemi (sahne süresine göre; ${pruned.dropped.length} fazla istem atıldı)` });

    // Flow: eksikleri uret, bitene kadar bekle; eksik kalanlari iki kez daha dene
    for (let deneme = 0; deneme < 3; deneme++) {
      const sum = await flowPromptsSummary(projectId);
      if (!sum.missing.length) break;
      await startFlowPromptsJob(projectId);
      for (let i = 0; i < 1440; i++) {
        await bekle(15_000);
        if (!(await flowPromptsSummary(projectId)).job?.running) break;
      }
    }
    const left = (await flowPromptsSummary(projectId)).missing;
    if (left.length) throw new Error(`Flow ${left.length} görseli üretemedi: ${left.slice(0, 8).join(", ")}`);
    await refreshAfterImageUpload(projectId);
    await runLongformProduction(projectId, { step: "all" });
    await autoPickThumbnail(projectId, { overwrite: true }).catch((err) => logger.warn(`Sunrise kapak üretilemedi: ${err instanceof Error ? err.message : err}`));
    await suggestShortsSpec(projectId, { replace: true, count: 5 });
    // Yazarin sahne basina Shorts basliklari (sunrise-ek.json "shorts": {"S04": "…"}); cumle parcasi basliklar yerine
    try {
      const ek = fs.existsSync(p.extras) ? (JSON.parse(fs.readFileSync(p.extras, "utf8").replace(/^﻿/, "")) as { shorts?: Record<string, string> }) : {};
      const specFile = path.join(p.longform, "shorts.md");
      if (fs.existsSync(specFile))
        fs.writeFileSync(specFile, polishTennisShortsSpec(fs.readFileSync(specFile, "utf8"), story?.fullStory || "", ek.shorts ?? {}, { tagReplace: "history shorts, ancient history, the sunrise lands", hashtags: "#History #AncientHistory #Shorts" }), "utf8");
    } catch {
      /* tarif oldugu gibi kalir */
    }
    await startShortsRender(projectId);
    if (autoPublishEnabled(SUNRISE_CHANNEL_ID)) await autoPublishSafe(projectId, { publishAt: opts.publishAt || soonPublishAt(30), label: "The Sunrise Lands" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.warn(`Sunrise zinciri durdu (${projectId}): ${msg}`);
    await recordEvent({ projectId, step: "longform", message: `Sunrise zinciri durdu: ${msg}`.slice(0, 300) }).catch(() => undefined);
    notify({ platform: "youtube", level: "error", title: "The Sunrise Lands: üretim durdu", detail: msg.slice(0, 200), projectId, actions: [{ label: "Projeyi aç", href: `/anlatici/${projectId}` }] });
  }
}

export async function sunriseProjects(): Promise<Array<{ projectId: string; name: string; createdAt: string }>> {
  const ids = channelProjectIds(await loadChannelStore(), SUNRISE_CHANNEL_ID).map((x) => x.projectId);
  const rows = await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, createdAt: true }, orderBy: { createdAt: "desc" } });
  return rows.map((r) => ({ projectId: r.id, name: r.name, createdAt: r.createdAt.toISOString() }));
}
