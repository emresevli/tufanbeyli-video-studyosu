import { sceneCode } from "@/lib/manual-assets";

/**
 * Kullanicinin istem dosyasi (prompts.md):
 *
 *   ### S05a
 *   Oil painting of King Midas kneeling by the river ...
 *
 *   ### S05b — the reeds whisper
 *   ...
 *
 * Her kod bir gorsel: cikti my-images/S05a.png olarak yazilir ve "kendi
 * gorsellerim" eslesmesi (imageNameKey) bunu [S05] sahnesinin a parcasi sayar.
 * Kod basligi disindaki basliklar (## Notlar) bloku bitirir; ``` cit satirlari atilir.
 */

export interface FlowPromptEntry {
  /** Normalize kod: S05, S05a, S112b */
  code: string;
  prompt: string;
}

export interface FlowPromptFile {
  entries: FlowPromptEntry[];
  warnings: string[];
}

const HEADING = /^\s{0,3}#{1,6}\s+(.*)$/;
const CODE = /^\[?\s*s\s*0*(\d{1,3})\s*([a-z])?\s*\]?(?=$|[\s:.\-–—)\]])/i;

/** "S5A", "[S05a]", "s05a — baslik" → "S05a"; kod degilse null. */
export function normalizePromptCode(text: string): string | null {
  const m = CODE.exec(text.trim());
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num < 1) return null;
  return `${sceneCode(num)}${(m[2] || "").toLowerCase()}`;
}

export function parseFlowPromptFile(text: string): FlowPromptFile {
  const warnings: string[] = [];
  const byCode = new Map<string, string>();
  let current: { code: string; lines: string[] } | null = null;

  const flush = () => {
    if (!current) return;
    const prompt = current.lines
      .filter((line) => !/^\s*```/.test(line))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (!prompt) warnings.push(`${current.code}: istem bos, atlandi`);
    else {
      if (byCode.has(current.code)) warnings.push(`${current.code} iki kez var — sonraki kullanildi`);
      byCode.set(current.code, prompt);
    }
    current = null;
  };

  for (const line of text.replace(/^﻿/, "").split(/\r?\n/)) {
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      const code = normalizePromptCode(heading[1]);
      if (code) current = { code, lines: [] };
      continue;
    }
    current?.lines.push(line);
  }
  flush();

  const entries = [...byCode.entries()].map(([code, prompt]) => ({ code, prompt }));
  return { entries, warnings };
}

/** Kodun my-images'taki dosya adi. */
export function promptCodeFileName(code: string): string {
  return `${code}.png`;
}
