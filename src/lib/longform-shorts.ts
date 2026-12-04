/**
 * Shorts tarifi (shorts.md). Her Short bir "### slug" basligi ve alanlar:
 *
 *   ### short1-golden-touch
 *   Bant: The king who turned | everything to gold
 *   Cümleler: 17-29
 *   Müzik: antik-dunya/Teller of the Tales.mp3
 *   Başlık: He Wished Everything He Touched Turned to Gold… #shorts
 *   Etiketler: king midas, golden touch
 *   Açıklama:
 *   Birden fazla satir …
 *
 * "Cümleler": timestamps.json sira numaralari; "17-29, 40, 43-45" bicimi. "|" bantta satir kirar.
 */

export interface ShortSpec {
  slug: string;
  band: string;
  sentences: number[];
  music: string;
  title: string;
  description: string;
  tags: string[];
}

export interface ShortsFile {
  shorts: ShortSpec[];
  warnings: string[];
}

export function parseSentenceRanges(text: string): number[] {
  const out: number[] = [];
  for (const part of text.split(/[,;\s]+/)) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part.trim());
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (!out.includes(i)) out.push(i);
  }
  return out;
}

const FIELD = /^(bant|band|cümleler|cumleler|sentences|müzik|muzik|music|başlık|baslik|title|etiketler|tags|açıklama|aciklama|description)\s*:\s*(.*)$/i;

export function parseShortsFile(text: string): ShortsFile {
  const shorts: ShortSpec[] = [];
  const warnings: string[] = [];
  let cur: (ShortSpec & { _desc?: boolean }) | null = null;
  const flush = () => {
    if (!cur) return;
    const { _desc, ...spec } = cur;
    void _desc;
    spec.description = spec.description.trim();
    if (spec.sentences.length === 0) warnings.push(`${spec.slug}: "Cümleler" yok, atlandi`);
    else shorts.push(spec);
    cur = null;
  };
  for (const raw of (text || "").replace(/^﻿/, "").split(/\r?\n/)) {
    const head = /^\s*#{2,4}\s+([a-z0-9][a-z0-9-]*)\s*$/i.exec(raw);
    if (head) {
      flush();
      cur = { slug: head[1].toLowerCase(), band: "", sentences: [], music: "", title: "", description: "", tags: [] };
      continue;
    }
    if (!cur) continue;
    const f = FIELD.exec(raw.trim());
    // "Açıklama:" son alandir: ondan sonraki her satir (ör. "Music: ..." atfi) aciklamaya aittir.
    if (f && !cur._desc) {
      const key = f[1].toLowerCase();
      const value = f[2].trim();
      cur._desc = false;
      if (/^(bant|band)$/.test(key)) cur.band = value;
      else if (/^(cümleler|cumleler|sentences)$/.test(key)) cur.sentences = parseSentenceRanges(value);
      else if (/^(müzik|muzik|music)$/.test(key)) cur.music = value;
      else if (/^(başlık|baslik|title)$/.test(key)) cur.title = value.slice(0, 100);
      else if (/^(etiketler|tags)$/.test(key)) cur.tags = value.split(/\s*,\s*/).filter(Boolean);
      else {
        cur._desc = true;
        cur.description = value ? `${value}\n` : "";
      }
      continue;
    }
    if (cur._desc) cur.description += `${raw}\n`;
  }
  flush();
  const seen = new Set<string>();
  for (const s of shorts) {
    if (seen.has(s.slug)) warnings.push(`${s.slug} iki kez var`);
    seen.add(s.slug);
  }
  return { shorts, warnings };
}

/** Altyazi satirlari: ~26 karakterde kir (ASS \N). */
export function wrapCaption(text: string, max = 26): string {
  const lines: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/)) {
    if ((cur + " " + w).trim().length > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.join("\\N");
}

export function assTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = (s % 60).toFixed(2).padStart(5, "0");
  return `${h}:${String(m).padStart(2, "0")}:${sec}`;
}
