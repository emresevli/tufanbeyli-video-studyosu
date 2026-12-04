/**
 * Ek ozellikler: ana hatta (gorsel slayt + kendi senaryo + VoiceStudio +
 * kendi promptlarim / kendi gorsellerim + render) kullanilmayan hatlar.
 * Silinmezler; Ayarlar > Ek ozellikler'den acilir. Varsayilan hepsi kapali.
 * Kapaliyken menude ve seceneklerde gorunmezler.
 */

export const EXTRA_FEATURES = [
  {
    id: "cinemaFilm",
    label: "Sinema film biçimi",
    detail: "Yeni anlatıda 'Sinema film' (Flow video klipleri, kameraya konuşan anlatıcı).",
  },
  {
    id: "cartoon",
    label: "Çizgi film biçimi",
    detail: "Yeni anlatıda 'Çizgi film' (3D / 2D anime, Flow klipleri).",
  },
  {
    id: "timeTravel",
    label: "Zaman Yolcusu",
    detail: "Kenar çubuğunda Zaman Yolcusu bölümü (tarih vlogları, sunucu + yol arkadaşı).",
  },
  {
    id: "botFlowImages",
    label: "Flow (bot promptu) görsel kaynağı",
    detail: "Görsel kaynağında düz 'Flow': promptu bot yazar, sahne işaretlerini yok sayar.",
  },
  {
    id: "botVoice",
    label: "Bot sesi (TTS)",
    detail: "Seslendirmede 'Bot sesi' (Google / ElevenLabs / OpenAI) ve Ayarlar'daki TTS kartı.",
  },
  {
    id: "openAi",
    label: "OpenAI ile yazdırma (senaryo, stil, kapak metni)",
    detail:
      "OpenAI anahtarı adımı (Kurulum), model kartı (Ayarlar), kanal stilinde 'Bot önersin', AI kapak/başlık metni ve durum rozetleri. Kapalıyken metinleri siz yazarsınız.",
  },
  {
    id: "aiStory",
    label: "OpenAI ile hikâye",
    detail: "'Hikaye öner' düğmeleri ve 'Oluştur + Otomatik yürüt' (otopilot).",
  },
  {
    id: "dramaGenres",
    label: "Drama tür listesi",
    detail: "Aldatma, intikam, gizem … tür kartları. Kapalıyken yalnızca tür adı yazılır (ör. Tarih).",
  },
  {
    id: "legacyTools",
    label: "Eski araç menüleri",
    detail: "Kenar çubuğunda Maç Grafikleri ve Flow Kalibrasyonu (04.11: KA kartları artık AO düzeninde betikle; Flow kullanılmıyor).",
  },
] as const;

export type ExtraFeatureId = (typeof EXTRA_FEATURES)[number]["id"];
export type ExtraFeatures = Record<ExtraFeatureId, boolean>;

export const DEFAULT_EXTRA_FEATURES: ExtraFeatures = Object.fromEntries(
  EXTRA_FEATURES.map((f) => [f.id, false])
) as ExtraFeatures;

/** Bozuk / eksik veriden guvenli bayrak seti; bilinmeyen anahtarlar atilir. */
export function parseExtraFeatures(raw: unknown): ExtraFeatures {
  const out: ExtraFeatures = { ...DEFAULT_EXTRA_FEATURES };
  if (!raw || typeof raw !== "object") return out;
  for (const f of EXTRA_FEATURES) {
    const value = (raw as Record<string, unknown>)[f.id];
    if (typeof value === "boolean") out[f.id] = value;
  }
  return out;
}
