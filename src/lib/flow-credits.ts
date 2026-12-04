/**
 * Flow hesap menusundeki "1.250 Google Flow kredisi" yazisindan kalan krediyi okur.
 * Binlik ayirici nokta, virgul veya bosluk olabilir; ondalik yoktur.
 */
export function parseFlowCredits(text: string): number | null {
  const m = /(\d[\d.,\s ]*)\s*(?:Google\s+)?Flow\s+(?:kredisi|kredi|credits?)/i.exec(text || "");
  if (!m) return null;
  const digits = m[1].replace(/[^\d]/g, "");
  if (!digits) return null;
  const value = Number(digits);
  return Number.isFinite(value) ? value : null;
}

/** "1250" → "1.250" (Turkce binlik). */
export function formatCredits(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "?";
  return Math.round(value).toLocaleString("tr-TR");
}

/** Yeni Flow model menusunden istenen modeli secer: "Nano Banana 2" → "Nano Banana 2.1" (Lite degil). */
export function pickFlowModelOption(options: string[], wanted: string): number {
  const norm = (s: string) =>
    s
      .replace(/arrow_drop_down|arrow_drop_up/gi, " ")
      .replace(/[^\p{L}\p{N}. ]/gu, " ")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  const w = norm(wanted);
  const wantLite = /\blite\b/.test(w);
  const wantPro = /\bpro\b/.test(w);
  const list = options.map(norm);
  const exact = list.findIndex((o) => o === w);
  if (exact >= 0) return exact;
  const candidates = list
    .map((o, i) => ({ o, i }))
    .filter(({ o }) => o.includes("banana"))
    .filter(({ o }) => /\bpro\b/.test(o) === wantPro)
    .filter(({ o }) => /\blite\b/.test(o) === wantLite);
  if (wantPro) return candidates[0]?.i ?? -1;
  // "Nano Banana 2" → 2 ile baslayan surum (2, 2.1 ...), en yenisi
  const base = /(\d+(?:\.\d+)?)/.exec(w)?.[1];
  const versioned = candidates.filter(({ o }) => (base ? new RegExp(`banana ${base.replace(".", "\\.")}(\\b|\\.)`).test(o) : true));
  const pool = versioned.length ? versioned : candidates;
  pool.sort((a, b) => (b.o > a.o ? 1 : b.o < a.o ? -1 : 0));
  return pool[0]?.i ?? -1;
}

const STOP = new Set(["the", "and", "with", "from", "into", "over", "under", "near", "for", "his", "her", "its", "their", "of", "in", "on", "at", "by", "a", "an", "to"]);

function stems(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .filter((w) => w.length >= 3 && !STOP.has(w))
    .map((w) => w.slice(0, 5));
}

/**
 * Flow'un uretilen gorsele verdigi kisa basligi ("Olive tree on hill") gonderilen istemlerle eslestirir.
 * Donus: her baslik icin istem sirasi, emin olunamazsa -1. Bir istem en fazla bir basliga gider.
 */
export function matchTitlesToPrompts(titles: string[], prompts: string[]): number[] {
  // Tum istemlerde ortak sozcukler (Style / Composition / Avoid satirlari) ayirt etmez: atilir.
  const raw = prompts.map((p) => new Set(stems(p)));
  const common = raw.length > 1 ? [...raw[0]].filter((w) => raw.every((r) => r.has(w))) : [];
  const promptStems = raw.map((r) => new Set([...r].filter((w) => !common.includes(w))));
  const scores = titles.map((t) => {
    const words = [...new Set(stems(t))].filter((w) => !common.includes(w));
    return promptStems.map((ps) => (words.length ? words.filter((w) => ps.has(w)).length / words.length : 0));
  });
  const result = titles.map(() => -1);
  const usedPrompt = new Set<number>();
  const usedTitle = new Set<number>();
  for (;;) {
    let best = { t: -1, p: -1, s: 0 };
    scores.forEach((row, t) => {
      if (usedTitle.has(t)) return;
      row.forEach((s, p) => {
        if (!usedPrompt.has(p) && s > best.s) best = { t, p, s };
      });
    });
    if (best.t < 0 || best.s < 0.34) break;
    // Ayni baslik icin baska bir bos istem de ayni puani aliyorsa belirsiz: atanmaz.
    const tie = scores[best.t].some((s, p) => p !== best.p && !usedPrompt.has(p) && s === best.s);
    usedTitle.add(best.t);
    if (tie) continue;
    usedPrompt.add(best.p);
    result[best.t] = best.p;
  }
  return result;
}
