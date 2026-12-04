import fs from "node:fs";
import path from "node:path";

/**
 * Instagram haber kartı paylaşımı için dosya yolu doğrulaması (27.10.2026).
 * Dosya yalnız `<kök>/data/instagram-haber/` altındaki gerçek bir .jpg/.jpeg olabilir (path traversal, junction ve sembolik bağ kaçışı engelli).
 */
export const INSTAGRAM_NEWS_DIR = "instagram-haber";

export function resolveNewsImage(root: string, file: string): string {
  if (!file || file.includes("\0")) throw new Error("Dosya yolu geçersiz");
  const base = path.join(root, "data", INSTAGRAM_NEWS_DIR);
  let baseReal: string;
  try {
    baseReal = fs.realpathSync(base);
  } catch {
    throw new Error("data/instagram-haber klasörü yok");
  }
  const candidate = path.isAbsolute(file) ? file : path.join(root, file);
  let real: string;
  try {
    real = fs.realpathSync(candidate);
  } catch {
    throw new Error("Dosya bulunamadı");
  }
  const rel = path.relative(baseReal, real);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("Dosya yalnız data/instagram-haber altında olabilir");
  if (!/\.jpe?g$/i.test(real)) throw new Error("Instagram için yalnız JPEG (.jpg) kabul edilir");
  if (!fs.statSync(real).isFile()) throw new Error("Dosya değil");
  return real;
}

/**
 * Reels videosu yolu doğrulaması (27.10.2026): yalnız gerçek .mp4; `<kök>/data/instagram-haber/` altında ya da
 * `<kök>/projects/<proje>/output/shorts/` altında olabilir (traversal, junction ve sembolik bağ kaçışı engelli).
 */
export function resolveReelFile(root: string, file: string): string {
  if (!file || file.includes("\0")) throw new Error("Dosya yolu geçersiz");
  const candidate = path.isAbsolute(file) ? file : path.join(root, file);
  let real: string;
  try {
    real = fs.realpathSync(candidate);
  } catch {
    throw new Error("Dosya bulunamadı");
  }
  const inside = (base: string): string | null => {
    let b: string;
    try {
      b = fs.realpathSync(base);
    } catch {
      return null;
    }
    const rel = path.relative(b, real);
    return !rel || rel.startsWith("..") || path.isAbsolute(rel) ? null : rel;
  };
  const news = inside(path.join(root, "data", INSTAGRAM_NEWS_DIR));
  const proj = inside(path.join(root, "projects"));
  const okProj = proj !== null && /^[^\\/]+[\\/]output[\\/]shorts[\\/]/.test(proj);
  if (news === null && !okProj) throw new Error("Video yalnız data/instagram-haber ya da projects/<proje>/output/shorts altında olabilir");
  if (!/\.mp4$/i.test(real)) throw new Error("Reels için yalnız .mp4 kabul edilir");
  if (!fs.statSync(real).isFile()) throw new Error("Dosya değil");
  return real;
}
