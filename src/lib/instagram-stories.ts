/**
 * Instagram hikâye düzeni (Emre, 24.10.2026: "Shorts gibi sık sık hikâyeyle destekle, spor sayfalarının sistemine bak, gerekirse günde 20").
 * Spor sayfaları hikâyeyi tek tek değil 3-7'lik seriler hâlinde atıyor (Fanpage Karma: büyük hesaplarda günde ~5-8; maç günü yoğun).
 * Düzen: günde 4 seri 09:00 / 13:30 / 18:00 / 21:30 İstanbul, seri başına 5 hikâye 3 dk arayla → en çok 20/gün.
 * Instagram API sınırı 50 paylaşım/24 sa (Reels dahil); 20 hikâye + 3 Reels rahat. API çıkartma (anket, bağlantı) koyamaz →
 * etkileşim kartın altına yazılan soru/çağrı satırıyla (`storyCta`); izleyici hikâyeye yanıt (DM) verir.
 */

/** Seri başlangıçları UTC (İstanbul UTC+3 sabit): 09:00, 13:30, 18:00, 21:30 */
export const STORY_SERIES_UTC: ReadonlyArray<readonly [number, number]> = [
  [6, 0],
  [10, 30],
  [15, 0],
  [18, 30],
];
export const STORIES_PER_SERIES = 5;
export const STORY_GAP_MIN = 3;

/** Dolu saatler dışında from'dan sonraki ilk hikâye saati (ISO). Günde en çok 4 × 5 = 20. */
export function nextStorySlot(taken: Iterable<string | number>, from: number): string {
  const busy = new Set([...taken].map((t) => (typeof t === "number" ? t : Date.parse(t))));
  const day0 = new Date(from + 3 * 3600_000);
  for (let d = 0; d < 400; d++)
    for (const [h, m] of STORY_SERIES_UTC)
      for (let k = 0; k < STORIES_PER_SERIES; k++) {
        const t = Date.UTC(day0.getUTCFullYear(), day0.getUTCMonth(), day0.getUTCDate() + d, h, m + k * STORY_GAP_MIN, 0);
        if (t > from && !busy.has(t)) return new Date(t).toISOString();
      }
  throw new Error("Hikâye için boş saat bulunamadı");
}

/** Hikâye altına dönüşümlü soru/çağrı (emoji yok: yazı tipi çizemiyor). İlk ve her 5. hikâye YouTube'a çağırır. */
const CTA = [
  "Tam analiz YouTube'da: {kanal}",
  "Sence maçın adamı kim? Yanıtla",
  "Katılıyor musun? Fikrini yanıt olarak yaz",
  "Bu karar doğru muydu? Yanıtla",
  "Sıradaki maç için tahminin ne? Yanıtla",
  "Devamı profildeki videoda",
  "Bu tabloda en çok kim şaşırttı? Yanıtla",
];
/** İngilizce kanal (Court Lore, 24.10.2026): tenis soruları */
const CTA_EN = [
  "Full story on YouTube: {kanal}",
  "Who's the greatest of all time? Reply",
  "Did you know this? Reply",
  "Which match should we tell next? Reply",
  "Agree or disagree? Reply",
  "Full video on our profile",
  "Which number surprised you most? Reply",
];

export function storyCta(index: number, channelName: string, language: "tr" | "en" = "tr"): string {
  const list = language === "en" ? CTA_EN : CTA;
  const t = index % 5 === 0 ? list[0] : list[1 + ((index - 1) % (list.length - 1))];
  return t.replace("{kanal}", channelName);
}

/** Kart adındaki sahne sırası: dikey-S12c → [12, 3]; isimsiz kartlar (duel, verdict) sona. */
function sahneSirasi(file: string): [number, number] {
  const m = /S(\d+)([a-z]?)\.\w+$/i.exec(file);
  if (!m) return [999, 0];
  return [Number(m[1]), m[2] ? m[2].toLowerCase().charCodeAt(0) - 96 : 0];
}

/**
 * Bir maçın hikâye sırası: kartlar sahne sırasıyla, Shorts videoları serilerin başına (0., 5., 10. … konum) serpiştirilir —
 * her seri dikkat çekici bir videoyla açılır.
 */
export function orderStoryAssets(cards: string[], videos: string[]): Array<{ file: string; kind: "image" | "video" }> {
  const kartlar = [...cards].sort((a, b) => {
    const [x1, y1] = sahneSirasi(a);
    const [x2, y2] = sahneSirasi(b);
    return x1 - x2 || y1 - y2 || a.localeCompare(b);
  });
  const out: Array<{ file: string; kind: "image" | "video" }> = [];
  let v = 0;
  for (const k of kartlar) {
    if (out.length % STORIES_PER_SERIES === 0 && v < videos.length) out.push({ file: videos[v++], kind: "video" });
    out.push({ file: k, kind: "image" });
  }
  while (v < videos.length) out.push({ file: videos[v++], kind: "video" });
  return out;
}
