/**
 * Oyuncu fotograflari — saf yardimcilar (ag/dosya yok).
 *
 * Yalniz Wikimedia Commons'taki ozgur lisansli fotograflar (Wikidata P18) kullanilir:
 * CC0, CC BY, CC BY-SA ve kamu mali. NC / ND / adil kullanim / GFDL-yalniz reddedilir.
 * Her fotografin yazari, lisansi ve kaynak sayfasi saklanir; video aciklamasina atif blogu eklenir.
 * Ag ve onbellek: src/server/services/player-photos.ts.
 */

export interface PlayerPhotoMeta {
  /** Aranan ad (macta yazildigi gibi) */
  name: string;
  /** Wikidata ogesi (Q...) */
  qid: string;
  /** Wikidata etiketi (bulunan kisinin adi) */
  label: string;
  /** Commons dosya adi ("File:" olmadan) */
  file: string;
  /** Commons dosya sayfasi */
  sourceUrl: string;
  /** Indirilen kucuk resmin adresi */
  imageUrl: string;
  /** Normallestirilmis lisans ("CC BY-SA 4.0", "CC0", "Kamu malı") */
  license: string;
  licenseUrl?: string;
  /** Yazar (HTML'siz) */
  author: string;
  /** Diskteki dosya adi (data/oyuncu-fotolari/ altinda) */
  localFile: string;
  width: number;
  height: number;
  fetchedAt: string;
}

export interface PlayerPhotoMiss {
  name: string;
  none: true;
  reason: string;
  fetchedAt: string;
}

export type PlayerPhotoCache = PlayerPhotoMeta | PlayerPhotoMiss;

/** Bulunamayan oyuncu bu kadar gun sonra yeniden aranir. */
export const PHOTO_MISS_RETRY_DAYS = 14;

/** Bu genislikten kucuk fotograflar 2560x1440 kartta bulanik kalir. */
export const PHOTO_MIN_WIDTH = 360;

/** "Barış Alper Yılmaz" → "baris-alper-yilmaz", "Davinson Sánchez" → "davinson-sanchez" */
export function playerPhotoSlug(name: string): string {
  const slug = foldName(name)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || "oyuncu";
}

/** Aksan/Turkce harf duyarsiz karsilastirma anahtari ("İlkay Gündoğan" → "ilkay gundogan"). */
export function foldName(name: string): string {
  return (name || "")
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[øØ]/g, "o")
    .replace(/[æÆ]/g, "ae")
    .replace(/[đĐ]/g, "d")
    .replace(/[łŁ]/g, "l")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’'`´.-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Aranan adin tum kelimeleri bulunan adda var mi ("Osimhen" ⊂ "Victor Osimhen"). */
export function nameMatches(query: string, found: string): boolean {
  const q = foldName(query).split(" ").filter(Boolean);
  const f = new Set(foldName(found).split(" ").filter(Boolean));
  return q.length > 0 && q.every((w) => f.has(w));
}

/** Wikidata aciklamasi bir futbolcuyu mu anlatiyor? */
/** Wikidata açıklaması tenisçi mi (Court Lore, 24.10.2026) */
export function looksLikeTennisPlayer(description: string | undefined): boolean {
  return /tennis player|tenisçi|tenis oyuncusu|tennisspieler|joueur de tennis|joueuse de tennis|tenista|tennista|tennisser/i.test(description || "");
}

export function looksLikeFootballer(description: string | undefined): boolean {
  const d = (description || "").toLowerCase();
  return /footballer|futbolcu|association football|soccer|football player|fußballspieler|footballeur|futbolista|calciatore|voetballer/.test(d);
}

/**
 * Ozgur lisans filtresi. Kabul edilirse okunur kisa ad doner, degilse null.
 * shortName: extmetadata.LicenseShortName, code: extmetadata.License ("cc-by-sa-4.0", "cc0", "pd").
 */
export function freeLicense(shortName: string | undefined, code?: string | undefined): string | null {
  const raw = `${shortName || ""}`.trim();
  const all = `${raw} ${code || ""}`.toLowerCase();
  if (!all.trim()) return null;
  if (/\bnc\b|non-?commercial|\bnd\b|no-?deriv|fair use|non-?free|all rights reserved/.test(all)) return null;
  const norm = (s: string) => s.toLowerCase().replace(/[_\s]+/g, "-");
  for (const s of [norm(raw), norm(code || "")]) {
    if (!s) continue;
    if (/^cc0\b|^cc-?zero|^cc0-1\.0/.test(s)) return "CC0";
    const cc = /^cc-by(-sa)?-(\d(?:\.\d)?)(?![\d.])/.exec(s);
    if (cc) return `CC BY${cc[1] ? "-SA" : ""} ${cc[2].includes(".") ? cc[2] : `${cc[2]}.0`}`;
    if (/^cc-by(-sa)?$/.test(s)) return s === "cc-by" ? "CC BY" : "CC BY-SA";
    if (/^(public-domain|pd)(\b|-)/.test(s) || s === "publicdomain") return "Kamu malı";
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

/** extmetadata.Artist HTML'ini duz metne cevirir ("<a href=..>Ad</a>" → "Ad"). */
export function stripHtml(html: string | undefined): string {
  return (html || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (m, e: string) => {
      const k = e.toLowerCase();
      if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16));
      if (k.startsWith("#") && k !== "#39") return String.fromCodePoint(Number(k.slice(1)));
      return ENTITIES[k] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Yazar adini makul uzunlukta tutar (bazi Commons yazar alanlari paragraf uzunlugunda). */
export function shortAuthor(author: string, max = 60): string {
  const a = (author || "").trim() || "Bilinmeyen yazar";
  return a.length <= max ? a : `${a.slice(0, max - 1).trimEnd()}…`;
}

/** Atif satiri verisi (kayitlarda durur; kartin/videonun UZERINE CIZILMEZ, 28.10.2026). */
export function cardCredit(meta: Pick<PlayerPhotoMeta, "author" | "license">): string {
  return `Foto: ${shortAuthor(meta.author, 48)} · ${meta.license} · Wikimedia Commons`;
}

/** Onbellekteki "bulunamadi" kaydi yeniden denenmeli mi? */
export function missExpired(miss: Pick<PlayerPhotoMiss, "fetchedAt">, now = Date.now()): boolean {
  const t = Date.parse(miss.fetchedAt);
  if (!Number.isFinite(t)) return true;
  return now - t > PHOTO_MISS_RETRY_DAYS * 86_400_000;
}

export interface PhotoCredit {
  /** Kartta gorunen oyuncu */
  player: string;
  author: string;
  license: string;
  sourceUrl: string;
}

/**
 * Atif ZORUNLU mu? (Emre 28.10.2026: "zorunlu degilse atif, CC koyma hicbir seye")
 * Yalniz CC BY / CC BY-SA (surumleriyle) atif ister; CC0, kamu malı / public domain / PD serbesttir.
 */
export function licenseNeedsAttribution(license: string | undefined | null): boolean {
  const s = `${license || ""}`.trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (!s) return false;
  return /^cc-by(-sa)?(-\d(\.\d)?)?$/.test(s);
}

/**
 * Aciklama icin tek satirlik atif blogu; yalniz lisansi zorunlu kilanlar girer (CC0 / kamu malı süzülür).
 *   Görseller: Ad Soyad (CC BY-SA 4.0), Ad2 (CC BY 4.0) — Wikimedia Commons
 * Zorunlu atif yoksa bos metin doner. Kartin/videonun uzerine atif CIZILMEZ.
 */
export function buildPhotoAttribution(credits: PhotoCredit[], language: "tr" | "en" = "tr"): string {
  const seen = new Set<string>();
  const items: string[] = [];
  for (const c of credits) {
    if (!licenseNeedsAttribution(c.license)) continue;
    const who = shortAuthor(c.author, 60);
    const item = `${who} (${c.license})`;
    const key = c.sourceUrl || item;
    if (seen.has(key) || items.includes(item)) continue;
    seen.add(key);
    items.push(item);
  }
  if (!items.length) return "";
  return `${language === "tr" ? "Görseller" : "Images"}: ${items.join(", ")} — Wikimedia Commons`;
}

/**
 * Fotografin karttaki dikey odagi (object-position y, %): dik portrede yuz ustte,
 * yatay karede biraz daha asagida.
 */
export function photoFocusY(width: number, height: number): number {
  if (!width || !height) return 25;
  const ratio = height / width;
  if (ratio >= 1.8) return 6;
  if (ratio >= 1.25) return 12;
  if (ratio >= 0.95) return 20;
  return 30;
}

/**
 * Guncel forma (Emre, 22.10.2026: "güncel formaları devreye al"): Commons'ta "<ad> <takim>" aramasindan gelen dosyalar icin
 * cekim yili (extmetadata DateTimeOriginal / DateTime, yoksa dosya adindaki yil). Bulunamazsa null.
 */
export function photoYear(dateTimeOriginal: string | undefined, dateTime: string | undefined, title = ""): number | null {
  for (const raw of [stripHtml(dateTimeOriginal), stripHtml(dateTime), title]) {
    const m = /(?<!\d)(20[0-4]\d)(?!\d)/.exec(raw || "");
    if (m) return Number(m[1]);
  }
  return null;
}

/** Dosya adi oyuncunun soyadini iceriyor mu? "File:Osimhen Galatasaray 2025.jpg" → true */
export function titleNamesPlayer(title: string, name: string): boolean {
  const t = foldName(title.replace(/^File:/i, "").replace(/\.[a-z]+$/i, "").replace(/_/g, " "));
  const words = foldName(name).split(" ").filter((w) => w.length > 1);
  const last = words[words.length - 1];
  return !!last && t.split(" ").includes(last);
}

/** Kulup fotografi onbellek anahtari: "victor-osimhen__galatasaray" */
export function clubPhotoSlug(name: string, team: string): string {
  return `${playerPhotoSlug(name)}__${playerPhotoSlug(team)}`;
}
