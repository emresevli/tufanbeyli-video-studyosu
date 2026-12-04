import fs from "node:fs";
import path from "node:path";
import { readFontFamilyName } from "@/lib/brand-overlay";
import { isUploadImageName, isUploadVideoName } from "@/lib/manual-assets";

/**
 * Kanal kimligi dosyalari tum projelerde ortak: uygulama klasorunde brand/
 *   brand/intro.png|.mp4   brand/outro.png|.mp4   brand/filigran.png
 *   brand/fonts/*.ttf|.otf (bolum kartlarinin yazi tipi)
 */
export const BRAND_KINDS = ["intro", "outro", "watermark", "font"] as const;
export type BrandKind = (typeof BRAND_KINDS)[number];

const BASE_NAME: Record<Exclude<BrandKind, "font">, string> = {
  intro: "intro",
  outro: "outro",
  watermark: "filigran",
};

export function brandDir(): string {
  const dir = path.join(process.cwd(), "brand");
  fs.mkdirSync(path.join(dir, "fonts"), { recursive: true });
  return dir;
}

/**
 * Kanala ozel kimlik (22.10.2026): data/kanallar/<kanal>/marka/{intro,outro,filigran}.*
 * Klasor varsa o kanalin anlatilari YALNIZ bunu kullanir (eksik dosya = o oge yok; ortak brand/'e dusmez,
 * yoksa Kirilma Ani videosuna The Sunrise Lands outro'su basilirdi). Klasor yoksa ortak brand/.
 */
export function channelBrandDir(channelId: string | null | undefined): string | null {
  if (!channelId || !/^[a-z0-9-]+$/i.test(channelId)) return null;
  const dir = path.join(process.cwd(), "data", "kanallar", channelId, "marka");
  return fs.existsSync(dir) && fs.statSync(dir).isDirectory() ? dir : null;
}

function findBase(base: string, allowVideo: boolean, dir: string = brandDir()): string | null {
  const hit = fs
    .readdirSync(dir)
    .find(
      (name) =>
        name.replace(/\.[a-z0-9]+$/i, "").toLowerCase() === base &&
        (isUploadImageName(name) || (allowVideo && isUploadVideoName(name)))
    );
  return hit ? path.join(dir, hit) : null;
}

export function listBrandFonts(): string[] {
  const dir = path.join(brandDir(), "fonts");
  return fs
    .readdirSync(dir)
    .filter((name) => /\.(ttf|otf)$/i.test(name))
    .sort();
}

/** Bolum karti icin yazi tipi aile adi: adinda "title" gecen font onceliklidir. */
export function brandTitleFont(): { family: string; fontsDir: string } | null {
  const fonts = listBrandFonts();
  if (fonts.length === 0) return null;
  const pick = fonts.find((f) => /title|baslik|display/i.test(f)) ?? fonts[0];
  const fontsDir = path.join(brandDir(), "fonts");
  const family = readFontFamilyName(fs.readFileSync(path.join(fontsDir, pick)));
  return family ? { family, fontsDir } : null;
}

/**
 * Abone karti: kanalin marka/abone.png'si; yoksa dilin varsayilani brand/abone-<dil>.png (tr | en), o da yoksa brand/abone.png.
 * (Kanal klasoru olsa bile dil varsayilanina duser: abone karti kanala ozel degilse dil yeterli.)
 */
export function subscribeAsset(channelId?: string | null, language?: string | null): string | null {
  const own = channelBrandDir(channelId);
  const fromChannel = own ? findBase("abone", false, own) : null;
  if (fromChannel) return fromChannel;
  const lang = language === "tr" ? "tr" : "en";
  return findBase(`abone-${lang}`, false) ?? findBase("abone", false);
}

/**
 * projectBrandDir: projenin kendi giris/cikis karti (ör. maç önü videosunda "MAÇ ÖNÜ" girisi; <proje>/longform/marka/intro|outro.*).
 * Varsa o oge icin kanal kimligi yerine o kullanilir; filigran ve abone karti hep kanalinki.
 */
export function brandAssets(channelId?: string | null, language?: string | null, projectBrandDir?: string | null) {
  const dir = channelBrandDir(channelId) ?? brandDir();
  const own = projectBrandDir && fs.existsSync(projectBrandDir) ? projectBrandDir : null;
  return {
    intro: (own && findBase(BASE_NAME.intro, true, own)) || findBase(BASE_NAME.intro, true, dir),
    outro: (own && findBase(BASE_NAME.outro, true, own)) || findBase(BASE_NAME.outro, true, dir),
    watermark: findBase(BASE_NAME.watermark, false, dir),
    subscribe: subscribeAsset(channelId, language),
    fonts: listBrandFonts(),
    titleFont: brandTitleFont()?.family ?? null,
  };
}

export function brandSummary() {
  const a = brandAssets();
  return {
    intro: a.intro ? path.basename(a.intro) : null,
    outro: a.outro ? path.basename(a.outro) : null,
    watermark: a.watermark ? path.basename(a.watermark) : null,
    fonts: a.fonts,
    titleFont: a.titleFont,
  };
}

export function saveBrandFile(kind: BrandKind, file: { name: string; buffer: Buffer }): string {
  const ext = (/\.[a-z0-9]{2,5}$/i.exec(file.name)?.[0] || "").toLowerCase();
  const dir = brandDir();
  if (kind === "font") {
    if (!/^\.(ttf|otf)$/.test(ext)) throw new Error("Yazi tipi .ttf veya .otf olmali");
    const safe = file.name.replace(/[^a-zA-Z0-9_.-]+/g, "-").replace(/^-+/, "") || `font${ext}`;
    const target = path.join(dir, "fonts", safe);
    fs.writeFileSync(target, file.buffer);
    return target;
  }
  const allowVideo = kind !== "watermark";
  const ok = allowVideo ? isUploadImageName(file.name) || isUploadVideoName(file.name) : /\.png$/i.test(file.name);
  if (!ok) {
    throw new Error(kind === "watermark" ? "Filigran saydam .png olmali" : "Intro/outro gorsel (png/jpg) ya da video (mp4) olmali");
  }
  removeBrandFile(kind);
  const target = path.join(dir, `${BASE_NAME[kind]}${ext}`);
  fs.writeFileSync(target, file.buffer);
  return target;
}

export function removeBrandFile(kind: BrandKind, fontName?: string): void {
  const dir = brandDir();
  if (kind === "font") {
    if (fontName) fs.rmSync(path.join(dir, "fonts", path.basename(fontName)), { force: true });
    return;
  }
  for (const name of fs.readdirSync(dir)) {
    if (name.replace(/\.[a-z0-9]+$/i, "").toLowerCase() === BASE_NAME[kind]) {
      fs.rmSync(path.join(dir, name), { force: true });
    }
  }
}
