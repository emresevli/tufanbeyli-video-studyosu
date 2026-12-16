import fs from "node:fs";
import path from "node:path";
import { APP_ROOT } from "@/server/lib/paths";

/**
 * Masaustu uygulamasinin bilesen yollari (masaustu/src/surecler.js bilesenDosyasiniYaz).
 * Once data/masaustu-bilesenler.json okunur, yoksa ortam degiskeni. Neden: panel ilk acilista bilesenler
 * inmeden baslar ve ortami o anda donar; dosya her bilesen/model hazirliginda tazelenir, panel yeniden
 * baslatilmadan yeni yollari gorur (yoksa sihirbaz "Chatterbox kurulu degil" der, "Modelleri indir" hic cikmazdi).
 */
interface DesktopComponentsFile {
  sesSunuculari?: unknown;
  whisper?: unknown;
  ffmpegBin?: string | null;
}

/**
 * Bilesendeki FFmpeg klasorunu panelin PATH'inin basina ekler (bir kez). Panel PATH'i acilista donar;
 * FFmpeg bileseni sonradan inince "ffmpeg" komutu bulunamiyordu (final birlestirme, onizleme).
 */
export function syncDesktopPath(): void {
  const bin = readFile()?.ffmpegBin;
  if (!bin || typeof bin !== "string" || !fs.existsSync(bin)) return;
  const parts = (process.env.PATH || "").split(path.delimiter);
  if (parts.some((p) => p.trim().toLowerCase() === bin.toLowerCase())) return;
  process.env.PATH = [bin, ...parts].join(path.delimiter);
}

function readFile(): DesktopComponentsFile | null {
  try {
    const file = [APP_ROOT, "data", "masaustu-bilesenler.json"].join(path.sep);
    return JSON.parse(fs.readFileSync(file, "utf8")) as DesktopComponentsFile;
  } catch {
    return null;
  }
}

/** JSON metni (ortam degiskeniyle ayni bicim) ya da undefined. */
export function desktopComponentJson(key: "sesSunuculari" | "whisper", envName: string): string | undefined {
  const file = readFile();
  if (file && file[key]) return JSON.stringify(file[key]);
  return process.env[envName] || undefined;
}
