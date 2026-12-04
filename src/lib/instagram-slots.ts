/**
 * Instagram Reels / TikTok saat düzeni (Emre, 23.10.2026: "Instagram'a günde 3 post at, ayrı bir planlama sistemi", "TikTok'a da aynı"):
 * her hesaba (platform + panel kanalı) günde 3 video, 08:30 / 13:00 / 19:30 İstanbul (UTC+3 sabit → 05:30 / 10:00 / 16:30 UTC).
 * YouTube saatinden bağımsız.
 */

export const INSTAGRAM_DAILY_SLOTS_UTC: ReadonlyArray<readonly [number, number]> = [
  [5, 30],
  [10, 0],
  [16, 30],
];

/** Dolu saatler (aynı hesabın planlı/gönderilmiş Reels'leri) dışında, from'dan sonraki ilk boş saat (ISO). */
export function nextInstagramSlot(taken: Iterable<string | number>, from: number): string {
  const busy = new Set([...taken].map((t) => (typeof t === "number" ? t : Date.parse(t))));
  const day0 = new Date(from + 3 * 3600_000); // İstanbul takvim günü
  for (let d = 0; d < 400; d++) {
    for (const [h, m] of INSTAGRAM_DAILY_SLOTS_UTC) {
      const t = Date.UTC(day0.getUTCFullYear(), day0.getUTCMonth(), day0.getUTCDate() + d, h, m, 0);
      if (t > from && !busy.has(t)) return new Date(t).toISOString();
    }
  }
  throw new Error("Instagram için boş saat bulunamadı");
}
