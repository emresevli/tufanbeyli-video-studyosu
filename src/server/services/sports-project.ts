import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { HttpError } from "@/server/lib/api";
import { recordEvent } from "@/server/lib/logger";
import { parseMatchInput, type SportsMatch } from "@/lib/sports-match";
import { buildMatchScript, unfilledPlaceholders } from "@/lib/sports-script";
import { parseLongformSettings, longformSettingsSource, usesOwnImageFiles } from "@/lib/longform-catalog";
import { saveUploadedImages, uploadDirs } from "@/server/services/longform-uploads";
import { refreshAfterImageUpload } from "@/server/services/longform";
import { saveEditedStory } from "@/server/services/story";
import { renderSportsCards, sportsRenderJobs } from "@/server/services/sports-graphics";
import { planSportsScenes } from "@/lib/sports-script";
import { photoCandidates, planPhotoCards, type PhotoCardPlan, type PlayerPhotoRef } from "@/lib/sports-photo-plan";
import { cardCredit, foldName, photoFocusY } from "@/lib/player-photos";
import {
  findPlayerPhotos,
  photoDataUrl,
  photoSourcesFile,
  type FoundPlayerPhoto,
  type ProjectPhotoSources,
} from "@/server/services/player-photos";

/**
 * Mac sonu yorum — proje tarafi.
 *   longform/mac.json            son mac verisi (+ ham hizli giris metni, yorum notlari)
 *   longform/spor-grafikleri/    tum kartlar (sahne kartlari, bolum kartlari, dikey Shorts varyantlari) + manifest.json
 *   longform/my-images/          sahne kartlari (S01.png, S09a.png ...) — mevcut hat bunlari kullanir
 *                                + fotografli oyuncu kartlari sahnenin sonraki harfleriyle (S13b.png, S12c.png ...)
 *   longform/foto-kaynaklari.json  kullanilan Commons fotograflarinin yazar/lisans/kaynak bilgisi (aciklama atfi)
 */

export interface SavedMatch {
  match: SportsMatch | null;
  text: string;
  notes: string;
  savedAt?: string;
  /**
   * Mac ici oyuncu fotograflari (Wikimedia Commons, ozgur lisans). Yoksa ACIK.
   * Kapatmak: mac.json'a "photos": false ya da POST …/sports/graphics {photos:false}.
   */
  photos?: boolean;
}

export interface GeneratedCard {
  fileName: string;
  label: string;
  path: string;
  vertical: boolean;
  scene: boolean;
}

function sportsPaths(slug: string) {
  const dirs = uploadDirs(slug);
  return {
    ...dirs,
    matchFile: path.join(dirs.longform, "mac.json"),
    graphics: path.join(dirs.longform, "spor-grafikleri"),
    manifest: path.join(dirs.longform, "spor-grafikleri", "manifest.json"),
  };
}

async function projectOf(projectId: string) {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  if (project.templateType !== "longform") throw new HttpError(400, "Spor grafikleri yalnız görsel slayt (uzun form) projelerinde çalışır");
  return project;
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function readManifest(file: string): { cards: Omit<GeneratedCard, "path">[] } {
  return readJson(file, { cards: [] as Omit<GeneratedCard, "path">[] });
}

export async function loadSportsState(projectId: string): Promise<SavedMatch & { cards: GeneratedCard[]; warning?: string }> {
  const project = await projectOf(projectId);
  const p = sportsPaths(project.slug);
  const saved = readJson<SavedMatch>(p.matchFile, { match: null, text: "", notes: "" });
  const manifest = readManifest(p.manifest);
  const cards = manifest.cards
    .map((c) => ({ ...c, path: path.join(p.graphics, c.fileName) }))
    .filter((c) => fs.existsSync(c.path));
  return { ...saved, cards, warning: imageProviderWarning(project) };
}

function imageProviderWarning(project: { longformSettings?: string | null; seriesHook?: string | null }): string | undefined {
  const lf = parseLongformSettings(longformSettingsSource(project));
  if (usesOwnImageFiles(lf.imageProvider)) return undefined;
  return "Görsel kaynağı 'Kendi görsellerim' değil: kartlar my-images'a yazılır ama montajda kullanılmaz. Üretim sekmesinde görsel kaynağını değiştir.";
}

function parseOrThrow(input: { text?: string; match?: unknown }): { match: SportsMatch; warnings: string[] } {
  const { match, warnings } = parseMatchInput(input);
  if (!match) throw new HttpError(400, warnings[0] ?? "Maç verisi okunamadı");
  return { match, warnings };
}

function saveMatch(slug: string, match: SportsMatch, text: string | undefined, notes: string | undefined, photos?: boolean): SavedMatch {
  const p = sportsPaths(slug);
  const prev = readJson<SavedMatch>(p.matchFile, { match: null, text: "", notes: "" });
  const nextPhotos = photos ?? prev.photos;
  const next: SavedMatch = {
    match,
    text: text ?? prev.text,
    notes: notes ?? prev.notes,
    savedAt: new Date().toISOString(),
    ...(nextPhotos === undefined ? {} : { photos: nextPhotos }),
  };
  fs.writeFileSync(p.matchFile, JSON.stringify(next, null, 2), "utf8");
  return next;
}

/**
 * Fotografli kartlar: oyunculari Wikimedia Commons'ta arar (onbellekli), sahnelere ek kart planlar.
 * Hata ya da fotograf yoksa bos liste (kartlar yalniz yazili kalir).
 */
async function photoCardPlan(match: SportsMatch, warnings: string[]): Promise<{ plan: PhotoCardPlan[]; found: Map<string, FoundPlayerPhoto> }> {
  try {
    const candidates = photoCandidates(match);
    const found = await findPlayerPhotos(candidates.map((c) => ({ name: c.name, team: c.team })));
    const refs = new Map<string, PlayerPhotoRef>();
    for (const [key, photo] of found) {
      refs.set(key, { src: photoDataUrl(photo), credit: cardCredit(photo), focusY: photoFocusY(photo.width, photo.height) });
    }
    const plan = planPhotoCards(match, planSportsScenes(match), (name) => refs.get(foldName(name)) ?? null);
    return { plan, found };
  } catch (err) {
    warnings.push(`Oyuncu fotoğrafları atlandı (${err instanceof Error ? err.message : String(err)})`);
    return { plan: [], found: new Map() };
  }
}

function writePhotoSources(slug: string, plan: PhotoCardPlan[], found: Map<string, FoundPlayerPhoto>): number {
  const file = photoSourcesFile(slug);
  const byPlayer = new Map<string, ProjectPhotoSources["photos"][number]>();
  for (const item of plan) {
    for (const name of item.players) {
      const photo = found.get(foldName(name));
      if (!photo) continue;
      const entry =
        byPlayer.get(foldName(name)) ??
        ({
          player: name,
          author: photo.author,
          license: photo.license,
          ...(photo.licenseUrl ? { licenseUrl: photo.licenseUrl } : {}),
          sourceUrl: photo.sourceUrl,
          file: photo.file,
          cards: [],
        } satisfies ProjectPhotoSources["photos"][number]);
      entry.cards.push(`${item.spec.file}.png`);
      byPlayer.set(foldName(name), entry);
    }
  }
  if (!byPlayer.size) {
    fs.rmSync(file, { force: true });
    return 0;
  }
  const data: ProjectPhotoSources = { createdAt: new Date().toISOString(), photos: [...byPlayer.values()] };
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
  return byPlayer.size;
}

export async function generateSportsGraphics(
  projectId: string,
  input: { text?: string; match?: unknown; notes?: string; photos?: boolean }
): Promise<{ cards: GeneratedCard[]; warnings: string[]; saved: string[]; photos: number }> {
  const project = await projectOf(projectId);
  const { match, warnings } = parseOrThrow(input);
  const p = sportsPaths(project.slug);
  const savedMatch = saveMatch(project.slug, match, input.text, input.notes, input.photos);

  const jobs = sportsRenderJobs(match);
  // Mac ici oyuncu fotograflari: sahnenin sonraki harfleri (S13 → S13b), dikey varyantlariyla
  const photos = savedMatch.photos !== false ? await photoCardPlan(match, warnings) : { plan: [], found: new Map<string, FoundPlayerPhoto>() };
  for (const item of photos.plan) {
    jobs.push({ spec: item.spec, fileName: `${item.spec.file}.png` });
    jobs.push({ spec: item.spec, fileName: `dikey-${item.spec.file}.png`, vertical: true });
  }
  const rendered = await renderSportsCards(match, jobs);
  const photoPlayers = writePhotoSources(project.slug, photos.plan, photos.found);

  // Onceki uretimin sahne dosyalarini my-images'tan kaldir (ornegin S09b artik yoksa eski kart kalmasin).
  const previous = readManifest(p.manifest);
  for (const c of previous.cards.filter((x) => x.scene)) fs.rmSync(path.join(p.images, c.fileName), { force: true });
  fs.rmSync(p.graphics, { recursive: true, force: true });
  fs.mkdirSync(p.graphics, { recursive: true });

  const sceneFile = (name: string) => /^S\d{2,3}[a-z]?\.png$/.test(name);
  const cards: GeneratedCard[] = rendered.map((r) => {
    fs.writeFileSync(path.join(p.graphics, r.fileName), r.buffer);
    return {
      fileName: r.fileName,
      label: r.label,
      vertical: r.vertical,
      scene: !r.vertical && sceneFile(r.fileName),
      path: path.join(p.graphics, r.fileName),
    };
  });
  fs.writeFileSync(
    p.manifest,
    JSON.stringify({ createdAt: new Date().toISOString(), cards: cards.map(({ path: _p, ...rest }) => rest) }, null, 2),
    "utf8"
  );

  const sceneCards = rendered.filter((r) => !r.vertical && sceneFile(r.fileName));
  const { saved } = await saveUploadedImages(
    projectId,
    sceneCards.map((r) => ({ name: r.fileName, buffer: r.buffer }))
  );
  try {
    await refreshAfterImageUpload(projectId);
  } catch (err) {
    warnings.push(`Görseller kaydedildi; sahne eşleştirmesi sonra yapılacak (${err instanceof Error ? err.message : String(err)})`);
  }
  const providerWarning = imageProviderWarning(project);
  if (providerWarning) warnings.push(providerWarning);
  await recordEvent({
    projectId,
    step: "longform",
    message: `Spor grafikleri üretildi: ${cards.length} kart, ${saved.length} sahne görseli${photoPlayers ? `, ${photos.plan.length} fotoğraflı kart (${photoPlayers} oyuncu, Wikimedia Commons)` : ""}`,
  });
  return { cards, warnings, saved, photos: photos.plan.length };
}

export async function writeSportsScript(
  projectId: string,
  input: { text?: string; match?: unknown; notes?: string; save?: boolean; force?: boolean }
): Promise<{ script: string; saved: boolean; placeholders: number; conflict?: boolean; warnings: string[] }> {
  const project = await projectOf(projectId);
  const { match, warnings } = parseOrThrow(input);
  saveMatch(project.slug, match, input.text, input.notes);
  const script = buildMatchScript(match, { notes: input.notes });
  const placeholders = unfilledPlaceholders(script).length;
  if (input.save === false) return { script, saved: false, placeholders, warnings };

  const existing = await prisma.story.findUnique({
    where: { projectId_languageVariant: { projectId, languageVariant: "primary" } },
  });
  if (existing?.fullStory.trim() && existing.fullStory.trim() !== script.trim() && !input.force) {
    // Emre'nin yazdigi senaryo sessizce ezilmesin: istemci onay alip force ile tekrar gonderir.
    return { script, saved: false, placeholders, conflict: true, warnings };
  }
  const title = /^\s*#\s+(.+)$/m.exec(script)?.[1]?.trim();
  await saveEditedStory(projectId, { fullStory: script, ...(title ? { title } : {}) });
  if (!project.topic?.trim() && title) {
    await prisma.project.update({ where: { id: projectId }, data: { topic: title } });
  }
  try {
    await refreshAfterImageUpload(projectId);
  } catch {
    /* gorsel yoksa sonra eslesir */
  }
  return { script, saved: true, placeholders, warnings };
}
