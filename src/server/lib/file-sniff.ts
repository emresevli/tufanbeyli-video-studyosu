/**
 * Yuklenen dosyanin gercek turu (ilk baytlar): uzantisi .png olan bir program ya da oynatma listesi
 * kabul edilmesin. Yalniz bilinen medya bicimleri.
 */

export type SniffKind = "image" | "audio" | "video" | "font";

function startsWith(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buf[offset + i] === b);
}

function ascii(buf: Buffer, start: number, end: number): string {
  return buf.subarray(start, Math.min(end, buf.length)).toString("latin1");
}

export function sniffKind(buf: Buffer): SniffKind | null {
  if (!buf || buf.length < 12) return null;
  // Gorsel: PNG, JPEG, WEBP, GIF
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image";
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return "image";
  if (ascii(buf, 0, 4) === "RIFF" && ascii(buf, 8, 12) === "WEBP") return "image";
  if (ascii(buf, 0, 4) === "GIF8") return "image";
  // Ses: WAV, MP3 (ID3 / frame), OGG, FLAC
  if (ascii(buf, 0, 4) === "RIFF" && ascii(buf, 8, 12) === "WAVE") return "audio";
  if (ascii(buf, 0, 3) === "ID3" || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return "audio";
  if (ascii(buf, 0, 4) === "OggS" || ascii(buf, 0, 4) === "fLaC") return "audio";
  // MP4 / MOV / M4A: "ftyp" kutusu
  if (ascii(buf, 4, 8) === "ftyp") {
    const brand = ascii(buf, 8, 12).toLowerCase();
    return /^m4a|^m4b|^f4a/.test(brand) ? "audio" : "video";
  }
  // WEBM / MKV
  if (startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3])) return "video";
  // Font: TTF, OTF, WOFF, WOFF2
  if (startsWith(buf, [0x00, 0x01, 0x00, 0x00]) || ["OTTO", "true", "wOFF", "wOF2"].includes(ascii(buf, 0, 4))) return "font";
  return null;
}

/** Beklenen turde degilse hata metni; uygunsa null. */
export function sniffError(buf: Buffer, allowed: SniffKind[], label = "Dosya"): string | null {
  const kind = sniffKind(buf);
  if (kind && allowed.includes(kind)) return null;
  const want = allowed.map((k) => ({ image: "görsel (png/jpg/webp)", audio: "ses (wav/mp3/m4a)", video: "video (mp4/webm)", font: "font (ttf/otf)" })[k]).join(" ya da ");
  return `${label} geçerli bir ${want} değil`;
}
