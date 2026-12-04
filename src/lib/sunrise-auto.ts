import { normalizeSentenceKey } from "@/lib/manual-assets";
import { parseFlowPromptFile } from "@/lib/flow-prompt-file";

/**
 * The Sunrise Lands otomatik hattinin saf kurallari (24.10.2026, Emre: "sunrise lands i de otomatik flowda uret").
 * Gorsel sayisi sahnenin ses suresinden (Midas/Croesus yontemi): 20 sn altı 1, 20–32 sn 2, 32 sn üstü 3 görsel.
 * Yazar her sahneye 3 istem yazar (S05a, S05b, S05c); ses bitince fazlalari atilir.
 */

export interface TimedSentence {
  text: string;
  startSeconds: number;
  endSeconds: number;
}

/** "## [S05] Baslik" sahnelerinin okunan metni (Kaynak: satirlari ve isaretsiz basliklar haric) */
export function scriptScenes(script: string): Array<{ code: string; text: string }> {
  const out: Array<{ code: string; text: string }> = [];
  let cur: { code: string; lines: string[] } | null = null;
  for (const raw of script.split(/\r?\n/)) {
    const m = /^\s*##\s*\[(S\d{2})\]/.exec(raw);
    if (m) {
      if (cur) out.push({ code: cur.code, text: cur.lines.join(" ") });
      cur = { code: m[1], lines: [] };
      continue;
    }
    if (/^\s*#{1,6}\s/.test(raw)) {
      if (cur) out.push({ code: cur.code, text: cur.lines.join(" ") });
      cur = null;
      continue;
    }
    if (!cur || /^\s*Kaynak\s*:/i.test(raw)) continue;
    cur.lines.push(raw.replace(/\[(Y|H)\]/g, ""));
  }
  if (cur) out.push({ code: cur.code, text: cur.lines.join(" ") });
  return out;
}

/** Sahne basina ses suresi (sn): cumleler sirayla sahnelere eslenir (sahne metni cumleyi iceriyorsa). */
export function sceneDurations(script: string, timestamps: TimedSentence[]): Record<string, number> {
  const scenes = scriptScenes(script).map((s) => ({ ...s, key: normalizeSentenceKey(s.text) }));
  const span: Record<string, { start: number; end: number }> = {};
  let k = 0;
  for (const t of timestamps) {
    const key = normalizeSentenceKey(t.text);
    if (!key) continue;
    let j = k;
    while (j < scenes.length && !scenes[j].key.includes(key)) j++;
    if (j >= scenes.length) continue; // eslesmedi (telaffuz degisikligi vb.): onceki sahnede kalir
    k = j;
    const code = scenes[j].code;
    const s = span[code] ?? { start: t.startSeconds, end: t.endSeconds };
    span[code] = { start: Math.min(s.start, t.startSeconds), end: Math.max(s.end, t.endSeconds) };
  }
  // Sahne suresi: bir sonraki sahnenin basina kadar (es dahil)
  const codes = scenes.map((s) => s.code).filter((c) => span[c]);
  const out: Record<string, number> = {};
  codes.forEach((c, i) => {
    const next = codes[i + 1];
    out[c] = Math.round(((next ? span[next].start : span[c].end) - span[c].start) * 10) / 10;
  });
  return out;
}

export function imagesForDuration(seconds: number): 1 | 2 | 3 {
  if (seconds < 20) return 1;
  if (seconds <= 32) return 2;
  return 3;
}

/**
 * Istem dosyasini sahne surelerine gore budar: her sahnenin ilk N istemi kalir (S05a, S05b …), fazlasi atilir.
 * Suresi bilinmeyen sahnede hepsi kalir. Doner: yeni metin + kod listesi.
 */
export function prunePromptsByDuration(promptText: string, durations: Record<string, number>): { text: string; kept: string[]; dropped: string[] } {
  const { entries } = parseFlowPromptFile(promptText);
  const byScene = new Map<string, string[]>();
  for (const e of entries) {
    const scene = e.code.slice(0, 3).toUpperCase();
    byScene.set(scene, [...(byScene.get(scene) ?? []), e.code]);
  }
  const keep = new Set<string>();
  for (const [scene, codes] of byScene) {
    const n = durations[scene] != null ? imagesForDuration(durations[scene]) : codes.length;
    codes.slice(0, n).forEach((c) => keep.add(c));
  }
  // Metni bloklar halinde koru (basliklar "### S05a ..." ile baslar)
  const blocks = promptText.split(/(?=^#{2,4}\s*S\d{2}[a-z]?\b)/m);
  const kept: string[] = [];
  const dropped: string[] = [];
  const out = blocks.filter((b) => {
    const m = /^#{2,4}\s*(S\d{2}[a-z]?)\b/.exec(b);
    if (!m) return true;
    const code = entries.find((e) => e.code.toLowerCase() === m[1].toLowerCase())?.code ?? m[1];
    if (keep.has(code)) {
      kept.push(code);
      return true;
    }
    dropped.push(code);
    return false;
  });
  return { text: out.join(""), kept, dropped };
}
