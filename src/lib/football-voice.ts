/**
 * Futbol (Kırılma Anı, kanal biçimi match-review) için SABİT ses (Emre, 24.10.2026: "bundan sonra futbolla ilgili her şeyde dünya
 * yansa da sesim bu, panele sabitle"). Onaylı model = 23.10.2026 16:15 Beşiktaş sonrası revize hâl; 24.10 örneği
 * data/ses-denemeleri/20261024-aksan/onayli-model-2/onayli-model-15sn.mp3.
 * Ses Stüdyosu (data/ses-profilleri.json), kanal profili ya da proje devralması bunu DEĞİŞTİREMEZ: spor hattı (applyTurkishVoice) ve
 * ses üretiminin başı (runLongformProduction) futbol projesinde sesi bu değerlere zorlar. Değiştirmek yalnız Emre'nin açık isteğiyle,
 * bu dosyadan.
 * 29.10.2026 (Emre): geçerli ses lora2 (yerel LoRA), tempo maç 1.1, exag 0.65. Panel 3901 sunucusu LoRA yüklemez
 * (TUFANBEYLI_CB_LORA yalnız ayrı port denemesi) → panelde bu sabitler yalnız tempo/exag; lora2 sesi _yerel/ses-ornek-kirilma/ses.cjs ile üretilir.
 * Cümle içi duraksama kısaltma Türkçede kendiliğinden açık (voicestudio.ts applyTempo tightPauses). Seed-VC (accentFix) KAPALI.
 */
export const FOOTBALL_VOICE = {
  engine: "chatterbox",
  url: "http://127.0.0.1:3901",
  profileId: "tr-futbol-sesi",
  profileName: "tr-futbol-sesi",
  sadProfileId: "tr-futbol-sesi",
  sadProfileName: "tr-futbol-sesi",
  language: "tr",
  exaggeration: 0.65,
  cfgWeight: 0.5,
  temperature: 0.7,
  seed: 12345,
  tempo: 1.1,
  sentencePause: 0.35,
  scenePause: 0.8,
  tempoVariation: true,
  pronunciationCheck: true,
  accentFix: false,
  cbRepetitionPenalty: 1.2,
  cbMinP: 0.05,
  cbTopP: 1,
} as const;

/** Mevcut ses ayarlarının üzerine sabit futbol sesini yazar (diğer alanlar, ör. telaffuz listesi, kalır). */
export function lockFootballVoice<T extends Record<string, unknown>>(voiceStudio: T): T & typeof FOOTBALL_VOICE {
  return { ...voiceStudio, ...FOOTBALL_VOICE };
}

/** Ses ayarları sabit futbol sesinden farklı mı (hangi alanlar). */
export function footballVoiceDiff(voiceStudio: Record<string, unknown>): string[] {
  return (Object.keys(FOOTBALL_VOICE) as Array<keyof typeof FOOTBALL_VOICE>).filter((k) => voiceStudio[k] !== FOOTBALL_VOICE[k]);
}
