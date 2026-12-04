/**
 * Shorts yayin kurallari (Emre, 29.10.2026):
 *  - Ayni kanalda iki Shorts arasi EN AZ 3 saat ("2 saatte 2.'yi hic dolasima sokmuyor").
 *  - Shorts EN COK 59 sn (hedef 25-50 sn).
 * Saf fonksiyonlar; dosya/ag yok. CJS esi: scripts/shorts-saat.cjs (ayni kural, elle esle).
 */
export const SHORTS_MIN_GAP_MS = 3 * 3600_000;
export const SHORTS_MAX_SECONDS = 59;

/** `wanted`'dan baslayip, `others`'in hicbirine < gapMs yakin olmayan ilk zaman (ms). */
export function nudgeShortSlot(wanted: number, others: Iterable<number>, gapMs = SHORTS_MIN_GAP_MS): number {
  const sorted = [...others].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  let t = wanted;
  for (let guard = 0; guard < 10_000; guard++) {
    const clash = sorted.find((o) => Math.abs(o - t) < gapMs);
    if (clash === undefined) return t;
    // Cakisan Short'tan sonrasina it (onceye cekmek istenen saati bozmaz)
    t = clash + gapMs;
  }
  return t;
}

export function isGapOk(t: number, others: Iterable<number>, gapMs = SHORTS_MIN_GAP_MS): boolean {
  for (const o of others) if (Number.isFinite(o) && Math.abs(o - t) < gapMs) return false;
  return true;
}

/** Shorts suresi sinirini asiyorsa Turkce hata metni, yoksa null. */
export function shortsDurationError(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds > SHORTS_MAX_SECONDS + 0.5) {
    return `Shorts en çok ${SHORTS_MAX_SECONDS} sn olabilir (bu video ${Math.round(seconds)} sn); kısaltın (hedef 25-50 sn) ya da uzun video olarak yükleyin`;
  }
  return null;
}
