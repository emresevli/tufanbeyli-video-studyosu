import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { recordEvent } from "@/server/lib/logger";
import { longformDirs, refreshAfterImageUpload } from "@/server/services/longform";
import { saveUploadedImages, uploadDirs } from "@/server/services/longform-uploads";
import { renderHtmlCards } from "@/server/services/sports-graphics";
import { findPlayerPhoto, photoDataUrl, type FoundPlayerPhoto, photoSourcesFile, type ProjectPhotoSources } from "@/server/services/player-photos";
import { photoFocusY } from "@/lib/player-photos";
import { deckThumbnail, renderTennisCardHtml, tennisDeckSchema, tennisPhotoCredit, tennisThumbnailHtml, type TennisDeck } from "@/lib/tennis-cards";
import { runFfmpeg } from "@/server/services/ffmpeg";
import { getSettings } from "@/server/services/settings";

/**
 * Court Lore tenis kartlari — proje tarafi (24.10.2026).
 *   longform/tenis-kartlari.json   kart destesi (ajan senaryoyla birlikte yazar; sema lib/tennis-cards.ts)
 *   longform/tenis-grafikleri/     yatay + dikey (dikey-S05a.png) PNG'ler + manifest.json
 *   longform/my-images/            yatay sahne kartlari (S01.png …) — gorsel slayt hatti bunlari kullanir
 * Shorts ve Instagram hikayeleri dikey kartlari tenis-grafikleri'nden alir.
 */

export function tennisPaths(slug: string) {
  const d = longformDirs(slug);
  return {
    deck: path.join(d.longform, "tenis-kartlari.json"),
    out: path.join(d.longform, "tenis-grafikleri"),
    manifest: path.join(d.longform, "tenis-grafikleri", "manifest.json"),
  };
}

export function readTennisDeck(slug: string): TennisDeck | null {
  const p = tennisPaths(slug).deck;
  if (!fs.existsSync(p)) return null;
  return tennisDeckSchema.parse(JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")));
}

/**
 * Court Lore kapagi (24.10.2026: otomatik belgesel kapagi Nadal videosuna Federer fotografi koymustu): desteden
 * (deck.thumbnail ya da S01 hook + ilk fotograf karti) 2560x1440 PNG → 1280x720 JPEG `output/publish/kapak.jpg`.
 */
export async function generateTennisThumbnail(projectId: string): Promise<string | null> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const deck = readTennisDeck(project.slug);
  const thumb = deck ? deckThumbnail(deck) : null;
  if (!thumb) return null;
  const ph = thumb.photo ? await findPlayerPhoto(thumb.photo, { sport: "tennis", minYear: 0 }).catch(() => null) : null;
  const photo = ph ? { dataUrl: photoDataUrl(ph), credit: tennisPhotoCredit(ph) } : undefined;
  const [png] = await renderHtmlCards([{ fileName: "kapak.png", html: (size) => tennisThumbnailHtml(thumb, { ...size, photo }) }]);
  const dir = longformDirs(project.slug).publish;
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, "kapak-tenis.png");
  fs.writeFileSync(tmp, png.buffer);
  const out = path.join(dir, "kapak.jpg");
  for (const n of ["kapak.jpg", "kapak.png"]) fs.rmSync(path.join(dir, n), { force: true });
  const bin = (await getSettings()).ffmpegPath || "ffmpeg";
  await runFfmpeg(["-y", "-i", tmp, "-vf", "scale=1280:720", "-q:v", "3", out], 60_000, bin);
  fs.rmSync(tmp, { force: true });
  await recordEvent({ projectId, step: "publish", message: `Court Lore kapağı üretildi (${thumb.big} · ${thumb.photo ?? "fotosuz"})` });
  return out;
}

export interface TennisGraphicsResult {
  cards: number;
  vertical: number;
  missingPhotos: string[];
  warnings: string[];
}

export async function generateTennisCards(projectId: string): Promise<TennisGraphicsResult> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const deck = readTennisDeck(project.slug);
  if (!deck) throw new Error("longform/tenis-kartlari.json yok");
  const paths = tennisPaths(project.slug);
  const warnings: string[] = [];

  // Fotograflar (sirali, Wikimedia; bulunamayan kart atlanir)
  const photos = new Map<string, FoundPlayerPhoto | null>();
  for (const c of deck.cards) {
    if (c.spec.kind !== "photo" || photos.has(c.spec.name)) continue;
    photos.set(c.spec.name, await findPlayerPhoto(c.spec.name, { sport: "tennis", minYear: 0 }).catch(() => null));
  }
  const missingPhotos = [...photos].filter(([, p]) => !p).map(([n]) => n);
  const cards = deck.cards.filter((c) => c.spec.kind !== "photo" || photos.get(c.spec.name));

  const jobs = cards.flatMap((c) => {
    const ph = c.spec.kind === "photo" ? photos.get(c.spec.name) : null;
    const photo = ph ? { dataUrl: photoDataUrl(ph), credit: tennisPhotoCredit(ph), focusY: photoFocusY(ph.width, ph.height) } : undefined;
    const html = (size: { width: number; height: number; fontCss: string }) =>
      renderTennisCardHtml(c.spec, { ...size, brand: deck.brand, meta: deck.meta, photo });
    return [
      { fileName: `${c.file}.png`, vertical: false, html },
      ...(c.vertical === false ? [] : [{ fileName: `dikey-${c.file}.png`, vertical: true, html }]),
    ];
  });
  const rendered = await renderHtmlCards(jobs);

  // Onceki uretimin kartlari: tenis-grafikleri temizlenir, my-images'tan yalniz bizim yazdigimiz ve artik destede olmayanlar silinir
  let previous: string[] = [];
  try {
    previous = (JSON.parse(fs.readFileSync(paths.manifest, "utf8")) as { files?: string[] }).files ?? [];
  } catch {
    /* ilk uretim */
  }
  fs.rmSync(paths.out, { recursive: true, force: true });
  fs.mkdirSync(paths.out, { recursive: true });
  for (const r of rendered) fs.writeFileSync(path.join(paths.out, r.fileName), r.buffer);
  const landscape = rendered.filter((r) => !r.vertical);
  const images = uploadDirs(project.slug).images;
  for (const old of previous) {
    if (!landscape.some((r) => r.fileName === old)) fs.rmSync(path.join(images, old), { force: true });
  }
  await saveUploadedImages(projectId, landscape.map((r) => ({ name: r.fileName, buffer: r.buffer })));
  fs.writeFileSync(paths.manifest, JSON.stringify({ createdAt: new Date().toISOString(), files: landscape.map((r) => r.fileName) }, null, 2));
  // Atif (28.10.2026): kartlarda yazilmaz; kullanilan fotograflarin lisans kaydi → aciklamaya yalniz CC BY / CC BY-SA girer
  const used = [...photos].filter(([name, p]) => p && cards.some((c) => c.spec.kind === "photo" && c.spec.name === name));
  const sources: ProjectPhotoSources = {
    createdAt: new Date().toISOString(),
    photos: used.map(([name, p]) => ({
      player: name,
      author: p!.author,
      license: p!.license,
      ...(p!.licenseUrl ? { licenseUrl: p!.licenseUrl } : {}),
      sourceUrl: p!.sourceUrl,
      file: p!.file,
      cards: cards.filter((c) => c.spec.kind === "photo" && c.spec.name === name).map((c) => `${c.file}.png`),
    })),
  };
  if (sources.photos.length) fs.writeFileSync(photoSourcesFile(project.slug), JSON.stringify(sources, null, 2), "utf8");
  try {
    await refreshAfterImageUpload(projectId);
  } catch (err) {
    warnings.push(`Kartlar kaydedildi; sahne eşleştirmesi sonra yapılacak (${err instanceof Error ? err.message : String(err)})`);
  }
  if (missingPhotos.length) warnings.push(`Fotoğrafı bulunamadı (kart atlandı): ${missingPhotos.join(", ")}`);
  await recordEvent({ projectId, step: "longform", message: `Tenis kartları üretildi: ${landscape.length} yatay, ${rendered.length - landscape.length} dikey` });
  return { cards: landscape.length, vertical: rendered.length - landscape.length, missingPhotos, warnings };
}
