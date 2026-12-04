import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { prisma } from "@/server/db";
import { HttpError } from "@/server/lib/api";
import { logger, recordEvent } from "@/server/lib/logger";
import { previewSchema, renderPreviewCardHtml, type MatchPreview, type PreviewCardSpec, type PreviewPhoto } from "@/lib/preview-cards";
import { cardCredit, foldName, photoFocusY } from "@/lib/player-photos";
import { serializeLongformSettings, DEFAULT_LONGFORM_SETTINGS } from "@/lib/longform-catalog";
import { assignProject, channelProjectIds } from "@/lib/channels";
import { missingForeignNames } from "@/lib/pronunciation-lexicon";
import { loadChannelStore, updateChannelStore } from "@/server/services/channels";
import { applyChannelDefaults, channelVoiceDefaults } from "@/server/services/channel-setup";
import { createProject, createProjectSchema } from "@/server/services/projects";
import { saveUploadedImages, uploadDirs } from "@/server/services/longform-uploads";
import { refreshAfterImageUpload, runLongformProduction } from "@/server/services/longform";
import { saveEditedStory } from "@/server/services/story";
import { renderHtmlCards } from "@/server/services/sports-graphics";
import { runFfmpeg } from "@/server/services/ffmpeg";
import { getSettings } from "@/server/services/settings";
import { findPlayerPhoto, photoDataUrl, photoSourcesFile, type ProjectPhotoSources } from "@/server/services/player-photos";
import { applyTurkishVoice, SPORTS_CHANNEL_ID } from "@/server/services/sports-auto";
import { appendLanguageLexicon, readLanguageLexicon } from "@/server/services/pronunciation-lexicon";
import { startShortsRender, suggestShortsSpec } from "@/server/services/longform-shorts";

/**
 * Mac ONU (onizleme) videosu (Emre, 22.10.2026: GS–FB derbisi; sonraki derbiler icin de).
 * Veri: longform/onizleme.json (lib/preview-cards.ts previewSchema; yazar/ajan arastirmadan doldurur, uydurma yok).
 * Kartlar sahne koduyla my-images'a (S01 VS … S14 kapanis), dikeyler longform/onizleme-grafikleri/dikey-*.png.
 * Senaryo longform/senaryo-yazar.md (ayni sahne kodlari), telaffuz onizleme.json "telaffuz" → ortak sozluk.
 */

export const PREVIEW_SCENES: Array<{ code: string; title: string; spec: PreviewCardSpec }> = [
  { code: "S01", title: "Giriş", spec: { kind: "vs" } },
  { code: "S02", title: "Zirve", spec: { kind: "standings" } },
  { code: "S03", title: "Bölüm 1: Form durumu", spec: { kind: "form" } },
  { code: "S04", title: "Golcüler", spec: { kind: "scorers" } },
  { code: "S05", title: "Bölüm 2: Son derbiler", spec: { kind: "h2h" } },
  { code: "S06", title: "Stat karnesi", spec: { kind: "venue" } },
  { code: "S07", title: "Bölüm 3: Eksikler ve muhtemel 11'ler", spec: { kind: "absences" } },
  { code: "S08", title: "Son ilk 11'ler", spec: { kind: "lineups" } },
  { code: "S09", title: "Bölüm 4: Taktik savaşı", spec: { kind: "tactics" } },
  { code: "S10", title: "Bölüm 5: Kilit düellolar", spec: { kind: "duel", index: 0 } },
  { code: "S11", title: "İkinci düello", spec: { kind: "duel", index: 1 } },
  { code: "S12", title: "Üçüncü düello", spec: { kind: "duel", index: 2 } },
  { code: "S13", title: "Bölüm 6: Kim kazanır?", spec: { kind: "verdict" } },
  { code: "S14", title: "Son söz", spec: { kind: "outro" } },
];

/** Shorts icin dikey kartlar */
const VERTICAL: PreviewCardSpec[] = [{ kind: "vs" }, { kind: "duel", index: 0 }, { kind: "duel", index: 1 }, { kind: "verdict" }];

function paths(slug: string) {
  const dirs = uploadDirs(slug);
  return {
    ...dirs,
    data: path.join(dirs.longform, "onizleme.json"),
    graphics: path.join(dirs.longform, "onizleme-grafikleri"),
    writerScript: path.join(dirs.longform, "senaryo-yazar.md"),
  };
}

export async function createPreviewProject(input: unknown): Promise<{ projectId: string }> {
  const p = previewSchema.parse(input);
  const name = `${p.home.name} – ${p.away.name} | Maç önü`;
  const body = createProjectSchema.parse({
    name,
    topic: `${p.home.name} – ${p.away.name} maç önü analizi (${p.competition}, ${p.date})`,
    genre: "Spor",
    targetDurationSeconds: 660,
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
      customGenre: "Maç önü analiz",
      stillIntervalSeconds: 10,
      imageProvider: "upload",
    } as typeof DEFAULT_LONGFORM_SETTINGS),
  });
  const channelIds = channelProjectIds(await loadChannelStore(), SPORTS_CHANNEL_ID).map((x) => x.projectId);
  const channelVoice = await channelVoiceDefaults(SPORTS_CHANNEL_ID).catch(() => null);
  const project = await createProject(body, { channelProjectIds: channelIds, channelVoice });
  await updateChannelStore((store) => assignProject(store, project.id, SPORTS_CHANNEL_ID));
  await applyChannelDefaults(SPORTS_CHANNEL_ID, project.id);
  const dir = paths(project.slug);
  fs.mkdirSync(dir.longform, { recursive: true });
  fs.writeFileSync(dir.data, JSON.stringify(p, null, 2), "utf8");
  return { projectId: project.id };
}

export function readPreview(slug: string): MatchPreview | null {
  try {
    const parsed = previewSchema.safeParse(JSON.parse(fs.readFileSync(paths(slug).data, "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Kartlari uretir: sahne kartlari my-images'a, dikeyler + kontak sayfasi onizleme-grafikleri'ne; foto atiflari foto-kaynaklari.json'a. */
export async function generatePreviewGraphics(projectId: string, input?: unknown): Promise<{ saved: string[]; vertical: string[]; photos: number; warnings: string[] }> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dir = paths(project.slug);
  const preview = input ? previewSchema.parse(input) : readPreview(project.slug);
  if (!preview) throw new HttpError(400, "onizleme.json yok ya da okunamadı");
  if (input) fs.writeFileSync(dir.data, JSON.stringify(preview, null, 2), "utf8");
  const warnings: string[] = [];

  // Duello fotograflari: once guncel kulup fotografi (guncel forma), yoksa Wikidata
  const photoOf = new Map<string, PreviewPhoto & { meta: Awaited<ReturnType<typeof findPlayerPhoto>> }>();
  for (const d of preview.duels) {
    for (const side of ["home", "away"] as const) {
      const name = d[side].name;
      if (photoOf.has(foldName(name))) continue;
      const found = await findPlayerPhoto(name, { team: preview[side].name }).catch(() => null);
      if (!found) {
        warnings.push(`Fotoğraf yok: ${name}`);
        continue;
      }
      photoOf.set(foldName(name), { src: photoDataUrl(found), credit: cardCredit(found), focusY: Math.min(18, photoFocusY(found.width, found.height)), meta: found });
    }
  }
  const withPhotos = (spec: PreviewCardSpec): PreviewCardSpec => {
    if (spec.kind !== "duel") return spec;
    const d = preview.duels[spec.index ?? 0];
    if (!d) return spec;
    return { ...spec, photos: [photoOf.get(foldName(d.home.name)) ?? null, photoOf.get(foldName(d.away.name)) ?? null] };
  };

  // Kahraman (hero) ek kartlarinin fotograflari
  for (const x of preview.extras) {
    if (x.kind !== "hero" || !x.player || photoOf.has(foldName(x.player))) continue;
    const found = await findPlayerPhoto(x.player, { team: preview[x.side ?? "home"].name }).catch(() => null);
    if (!found) {
      warnings.push(`Fotoğraf yok: ${x.player}`);
      continue;
    }
    photoOf.set(foldName(x.player), { src: photoDataUrl(found), credit: cardCredit(found), focusY: Math.min(15, photoFocusY(found.width, found.height)), meta: found });
  }
  const extraScenes = preview.extras.map((x, i) => ({
    code: x.file,
    title: x.title,
    spec: { kind: "extra" as const, index: i, photo: x.player ? photoOf.get(foldName(x.player)) ?? null : null },
  }));
  // Kapak: iki takimin yildizi (once kahraman kartlari, yoksa duellolardaki golculer), buyuk fotograf + tek soru
  const coverSpec = (): PreviewCardSpec => {
    const star = (side: "home" | "away") =>
      preview.extras.find((x) => x.kind === "hero" && x.side === side && x.player)?.player ??
      [...preview.duels].reverse().find((d) => d[side].name)?.[side].name ??
      "";
    const ph = (name: string) => (name ? photoOf.get(foldName(name)) ?? null : null);
    return { kind: "cover", photos: [ph(star("home")), ph(star("away"))] };
  };
  const scenes = [...PREVIEW_SCENES.filter((s) => s.spec.kind !== "duel" || preview.duels[s.spec.index ?? 0]), ...extraScenes];
  const rendered = await renderHtmlCards([
    ...scenes.map((s) => ({ fileName: `${s.code}.png`, html: (o: { width: number; height: number; fontCss: string }) => renderPreviewCardHtml(preview, withPhotos(s.spec), o) })),
      // Kapak: VS karti "KİM KAZANIR?" mansetiyle (skor yok; mac sonu kapak uretici mac verisi ister)
    { fileName: "kapak.png", html: (o: { width: number; height: number; fontCss: string }) => renderPreviewCardHtml({ ...preview, headline: "KİM KAZANIR?" }, coverSpec(), o) },
    // Shorts her sahnenin dikeyini kullanir (yatay kart kirpilinca yazilar kesiliyordu, 23.10.2026)
    ...scenes.map((sc) => ({
      fileName: `dikey-${sc.code}.png`,
      vertical: true,
      html: (o: { width: number; height: number; fontCss: string }) => renderPreviewCardHtml(preview, withPhotos(sc.spec), o),
    })),
    ...VERTICAL.filter((v) => v.kind !== "duel" || preview.duels[v.index ?? 0]).map((v) => ({
      fileName: `dikey-${v.kind}${v.index !== undefined ? `-${v.index + 1}` : ""}.png`,
      vertical: true,
      html: (o: { width: number; height: number; fontCss: string }) => renderPreviewCardHtml(preview, withPhotos(v), o),
    })),
  ]);
  const sceneCards = rendered.filter((r) => !r.vertical && r.fileName !== "kapak.png");
  const cover = rendered.find((r) => r.fileName === "kapak.png");
  if (cover) {
    // 1280x720 JPEG (YouTube 2 MB siniri); Emre kapak sekmesinden degistirebilir
    const publishDir = path.join(path.dirname(dir.longform), "output", "publish");
    fs.mkdirSync(publishDir, { recursive: true });
    const tmp = path.join(dir.longform, "onizleme-kapak.png");
    fs.writeFileSync(tmp, cover.buffer);
    const s = await getSettings();
    await runFfmpeg(["-y", "-hide_banner", "-loglevel", "error", "-i", tmp, "-vf", "scale=1280:720", "-q:v", "3", path.join(publishDir, "kapak.jpg")], 60_000, s.ffmpegPath || "ffmpeg");
    for (const n of ["kapak.png", "thumbnail.jpg", "thumbnail.png"]) fs.rmSync(path.join(publishDir, n), { force: true });
  }
  // Onceki sahne kartlari silinmez: my-images/_eski/<zaman>/ altina tasinir (kalici silme yok)
  if (fs.existsSync(dir.images)) {
    const old = fs.readdirSync(dir.images).filter((n) => /^S\d{2}[a-z]?\.(png|jpe?g)$/i.test(n));
    if (old.length) {
      const bak = path.join(dir.images, "_eski", new Date().toISOString().replace(/[:.]/g, "-"));
      fs.mkdirSync(bak, { recursive: true });
      for (const n of old) fs.renameSync(path.join(dir.images, n), path.join(bak, n));
    }
  }
  const { saved } = await saveUploadedImages(projectId, sceneCards.map((r) => ({ name: r.fileName, buffer: r.buffer })));
  fs.mkdirSync(dir.graphics, { recursive: true });
  const vertical: string[] = [];
  for (const r of rendered) {
    fs.writeFileSync(path.join(dir.graphics, r.fileName), r.buffer);
    if (r.vertical) vertical.push(r.fileName);
  }

  // Atif dosyasi (yayin paketi aciklamasi)
  const photos: ProjectPhotoSources["photos"] = [];
  const credited = [...preview.duels.flatMap((d) => [d.home.name, d.away.name]), ...preview.extras.flatMap((x) => (x.player ? [x.player] : []))];
  for (const name of credited) {
    const ph = photoOf.get(foldName(name));
    if (!ph?.meta || photos.some((x) => x.player === name)) continue;
    photos.push({ player: name, author: ph.meta.author, license: ph.meta.license, ...(ph.meta.licenseUrl ? { licenseUrl: ph.meta.licenseUrl } : {}), sourceUrl: ph.meta.sourceUrl, file: ph.meta.file, cards: [] });
  }
  const credits = photoSourcesFile(project.slug);
  if (photos.length) fs.writeFileSync(credits, JSON.stringify({ createdAt: new Date().toISOString(), photos } satisfies ProjectPhotoSources, null, 2), "utf8");
  // Projeye ozel giris/cikis karti: kanal kimligi "MAÇ SONU" der; mac onunde "MAÇ ÖNÜ" + tahmin cagrisi (longform/marka/)
  const kimlik = path.join(process.cwd(), "scripts", "kirilma-ani-kimlik.cjs");
  if (fs.existsSync(kimlik)) {
    const when = [preview.day, preview.time].filter(Boolean).join(" ");
    await new Promise<void>((resolve) =>
      execFile(
        process.execPath,
        [kimlik, path.join(process.cwd(), "data", "kanallar", SPORTS_CHANNEL_ID), "--marka", "--hedef", path.join(dir.longform, "marka"),
          "--intro-yazi", "MAÇ ÖNÜ", "--outro-ust", (when ? `${preview.headline} ${when}` : preview.headline).toLocaleUpperCase("tr-TR"),
          "--outro-alt", "Sizce kim kazanır? Skor tahmininizi yorumlara yazın."],
        { timeout: 120_000, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
        (err) => {
          if (err) warnings.push(`Giriş/çıkış kartı üretilemedi: ${err.message.slice(0, 120)}`);
          resolve();
        }
      )
    );
  }
  try {
    await refreshAfterImageUpload(projectId);
  } catch {
    /* senaryo yoksa sahneler sonra eslesir */
  }
  await recordEvent({ projectId, step: "longform", message: `Maç önü kartları üretildi: ${saved.length} sahne, ${vertical.length} dikey, ${photos.length} fotoğraf` });
  return { saved, vertical, photos: photos.length, warnings };
}

/** Yazarin senaryosunu kaydeder; telaffuzu sozluge ekler; Turkce sesle ses + render + kapak + Shorts baslatir. */
export async function submitPreviewScript(projectId: string, opts: { produce?: boolean } = {}): Promise<{ saved: boolean; voice: string | null; producing: boolean; warnings: string[] }> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const dir = paths(project.slug);
  if (!fs.existsSync(dir.writerScript)) throw new HttpError(400, `Senaryo dosyası yok: ${dir.writerScript}`);
  const script = fs.readFileSync(dir.writerScript, "utf8").replace(/^﻿/, "");
  const warnings: string[] = [];
  const preview = readPreview(project.slug);
  const raw = (() => {
    try {
      return JSON.parse(fs.readFileSync(dir.data, "utf8")) as { telaffuz?: Record<string, string> };
    } catch {
      return {};
    }
  })();
  if (raw.telaffuz) {
    const added = appendLanguageLexicon("tr", Object.entries(raw.telaffuz).map(([word, say]) => ({ word, say: String(say) })), `${preview?.home.name ?? ""}-${preview?.away.name ?? ""} maç önü`);
    if (added.length) await recordEvent({ projectId, step: "longform", message: `Telaffuz sözlüğüne ${added.length} isim eklendi` });
  }
  if (preview) {
    const names = [
      ...preview.duels.flatMap((d) => [d.home.name, d.away.name]),
      ...preview.absences.home.map((a) => a.name),
      ...preview.absences.away.map((a) => a.name),
      ...preview.scorers.home.map((s) => s.name),
      ...preview.scorers.away.map((s) => s.name),
    ];
    const missing = missingForeignNames(names, readLanguageLexicon("tr")).filter((n) => script.includes(n));
    if (missing.length) warnings.push(`Telaffuzu sözlükte olmayan isimler: ${missing.join(", ")} (otomatik okunuş üretilecek)`);
  }
  const title = /^\s*#\s+(.+)$/m.exec(script)?.[1]?.trim();
  await saveEditedStory(projectId, { fullStory: script, ...(title ? { title } : {}) });
  try {
    await refreshAfterImageUpload(projectId);
  } catch {
    /* sahneler sonra eslesir */
  }
  const voice = await applyTurkishVoice(projectId);
  if (!voice || opts.produce === false) return { saved: true, voice, producing: false, warnings };
  void (async () => {
    try {
      await runLongformProduction(projectId, { step: "all" });
      await suggestShortsSpec(projectId, { replace: true, count: 3 });
      await startShortsRender(projectId);
    } catch (err) {
      logger.warn(`Maç önü üretimi başarısız (${projectId}): ${err instanceof Error ? err.message : err}`);
    }
  })();
  return { saved: true, voice, producing: true, warnings };
}
