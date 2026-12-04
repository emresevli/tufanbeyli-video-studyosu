import fs from "node:fs";
import path from "node:path";
import { HttpError } from "@/server/lib/api";

/**
 * Ayarlardan gelen yol / adres degerlerinin dogrulanmasi. Calistirilabilir dosya yolu, tarayici profili
 * ve Flow adresi disaridan degistirilebilirse bilgisayarda program calistirma / oturum calma mumkun olur.
 */

const APP_ROOT = process.cwd();
const WRITABLE_DIRS = ["projects", "data", "brand", "music", "chrome-profile", "logs", "public"].map((d) => path.join(APP_ROOT, d));

function isUnc(p: string): boolean {
  return /^\\\\|^\/\//.test(p);
}

function inside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * ffmpeg / ffprobe / python yolu: ya PATH'teki komut adi ("ffmpeg") ya da var olan, adi beklenen
 * .exe olan ve uygulamanin yazilabilir klasorlerinde olmayan bir dosya.
 */
export function safeExecutable(value: string, allowedNames: string[], label: string): string {
  const v = value.trim().replace(/^"(.*)"$/, "$1");
  const bare = allowedNames.map((n) => n.toLowerCase());
  if (bare.includes(v.toLowerCase())) return v;
  if (isUnc(v)) throw new HttpError(400, `${label}: ağ yolu kabul edilmez`);
  if (!path.isAbsolute(v)) throw new HttpError(400, `${label}: tam dosya yolu ya da "${allowedNames[0]}" yazın`);
  const base = path.basename(v).toLowerCase();
  const ok = bare.some((n) => base === n || base === `${n}.exe`);
  if (!ok) throw new HttpError(400, `${label}: dosya adı ${allowedNames.map((n) => `${n}.exe`).join(" / ")} olmalı`);
  let real: string;
  try {
    real = fs.realpathSync(v);
  } catch {
    throw new HttpError(400, `${label}: dosya bulunamadı`);
  }
  if (!fs.statSync(real).isFile()) throw new HttpError(400, `${label}: dosya değil`);
  if (WRITABLE_DIRS.some((d) => inside(real, d))) throw new HttpError(400, `${label}: proje / veri klasörlerindeki dosyalar kullanılamaz`);
  return v;
}

/** Klasor: var olmali, ag yolu olmamali; mustBeInsideApp ise uygulama klasoru icinde olmali. */
export function safeDirectory(value: string, label: string, mustBeInsideApp: boolean): string {
  const v = value.trim().replace(/^"(.*)"$/, "$1");
  if (!v) return v;
  if (isUnc(v)) throw new HttpError(400, `${label}: ağ yolu kabul edilmez`);
  const abs = path.resolve(v);
  if (mustBeInsideApp && !inside(abs, APP_ROOT)) throw new HttpError(400, `${label}: uygulama klasörünün içinde olmalı`);
  return abs;
}

const FLOW_HOSTS = new Set(["labs.google", "flow.google", "flow.google.com", "www.flow.google.com"]);

/** Flow adresi yalniz Google Flow alan adlarinda https olabilir (oturumlu Chrome'a yabanci sayfa acilmasin). */
export function safeFlowUrl(value: string): string {
  let u: URL;
  try {
    u = new URL(value.trim());
  } catch {
    throw new HttpError(400, "Flow adresi geçersiz");
  }
  if (u.protocol !== "https:" || !FLOW_HOSTS.has(u.hostname.toLowerCase())) {
    throw new HttpError(400, "Flow adresi yalnızca https://labs.google veya https://flow.google.com olabilir");
  }
  return u.toString();
}

/** Azure bolge adi: anahtarin gidecegi alan adinin parcasi; yalniz harf/rakam. */
export function safeAzureRegion(value: string): string {
  const v = value.trim().toLowerCase();
  if (v && !/^[a-z0-9]{2,30}$/.test(v)) throw new HttpError(400, "Azure bölgesi yalnızca harf ve rakam olabilir (ör. westeurope)");
  return v;
}

/** Yerel servis adresi (VoiceStudio): yalniz bu bilgisayar. */
export function isLoopbackHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return (u.protocol === "http:" || u.protocol === "https:") && (h === "127.0.0.1" || h === "localhost" || h === "::1");
  } catch {
    return false;
  }
}
