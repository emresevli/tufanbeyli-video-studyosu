import { DEFAULT_BRANDING, parseBranding } from "@/lib/brand-overlay";
import {
  DEFAULT_SUBTITLE_STYLE,
  parseSubtitleStyle,
  type BurnSubtitleStyle,
} from "@/lib/subtitle-style";
import {
  parseLongformEncoder,
  parseLongformFps,
  parseLongformResolution,
  type LongformEncoder,
  type LongformFps,
  type LongformResolution,
} from "@/lib/longform-render";
import { FLOW_IMAGE_MODELS, resolveFlowImageModel } from "@/lib/flow-generation-settings";

export type { BurnSubtitleStyle };

export const LONGFORM_STILL_INTERVALS = [10, 15, 20] as const;
export type LongformStillInterval = (typeof LONGFORM_STILL_INTERVALS)[number];

/** Anlatici bicimleri: gorsel slayt, sinema film veya 3D cizgi film. */
export const NARRATOR_FORMATS = ["stills", "video", "cartoon"] as const;
export type NarratorFormat = (typeof NARRATOR_FORMATS)[number];

export const LONGFORM_STILL_MOTIONS = ["hold", "kenburns"] as const;
export type LongformStillMotion = (typeof LONGFORM_STILL_MOTIONS)[number];

export const LONGFORM_DURATION_PRESETS = [
  { label: "5 dakika", value: 300 },
  { label: "10 dakika", value: 600 },
  { label: "15 dakika", value: 900 },
  { label: "20 dakika", value: 1200 },
  { label: "30 dakika", value: 1800 },
  { label: "40 dakika", value: 2400 },
  { label: "60 dakika", value: 3600 },
  { label: "Ozel sure", value: -1 },
] as const;

export const LONGFORM_GENRE_IDS = [
  "aldatma",
  "yasak-ask",
  "ihanet",
  "kiskanclik",
  "intikam",
  "bosanma",
  "aile-sirri",
  "kayinvalide",
  "hesap-sorma",
  "guclu-donus",
  "yeniden-dogus",
  "kadin-gelisimi",
  "gizli-kimlik",
  "sozlesmeli-evlilik",
  "yildirim-nikahi",
  "zengin-aile",
  "pismanlik",
  "trajik-ask",
  "aile-bagi",
  "ahlaki-ikilem",
  "romantik",
  "dram",
  "gerilim",
  "korku",
  "ozel",
  "mystery",
  "history",
  "investigation",
  "sleep",
  "meditation",
  "documentary",
] as const;

export type LongformGenreId = (typeof LONGFORM_GENRE_IDS)[number];

export const LONGFORM_DRAMA_GENRE_IDS = [
  "aldatma",
  "yasak-ask",
  "ihanet",
  "kiskanclik",
  "intikam",
  "bosanma",
  "aile-sirri",
  "kayinvalide",
  "hesap-sorma",
  "guclu-donus",
  "yeniden-dogus",
  "kadin-gelisimi",
  "gizli-kimlik",
  "sozlesmeli-evlilik",
  "yildirim-nikahi",
  "zengin-aile",
  "pismanlik",
  "trajik-ask",
  "aile-bagi",
  "ahlaki-ikilem",
  "romantik",
  "dram",
  "gerilim",
  "korku",
  "ozel",
] as const;

export function isLongformDramaGenre(id: string): boolean {
  return (LONGFORM_DRAMA_GENRE_IDS as readonly string[]).includes(id);
}

export type LongformVoiceId = "female" | "male";

export interface LongformGenre {
  id: LongformGenreId;
  label: string;
  tagline: string;
  narrationTone: string;
  visualLock: string;
  musicMood: string;
  defaultPace: "slow" | "normal" | "fast";
  defaultSpeed: number;
  pov: "first" | "third";
  topicSuggestions: string[];
}

export interface LongformVoice {
  id: LongformVoiceId;
  label: string;
  openaiVoice: string;
  description: string;
}

const DRAMA_STILL_LOCK =
  "cinematic NetShort short-drama still, luxury car / glass office / boutique exit / wedding flashback vs cold present / penthouse emptiness, kitchen table phone keys, wet street at night, hotel corridor from a distance, humiliation and status-crush readable on faces, shallow depth of field, no text, no letters, no watermark, no logo, no caption, no nudity, no sexual act, no minors";

export const LONGFORM_GENRES: LongformGenre[] = [
  {
    id: "aldatma",
    label: "Aldatma",
    tagline: "Es, sevgili, gizli mesaj, yakalanma",
    narrationTone: "Birinci tekil; NetShort: sakin yikici karar, donus, pismanlik. Bagirma yagmuru yok. Yatak yok.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "yasak-ask",
    label: "Yasak ask",
    tagline: "Tabu bag, aile ici skandal, sok",
    narrationTone: "Birinci tekil; tabu (18+), sakin yikici secim, aile skandali, donus. Siir dili yok.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "dark-ambient",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "ihanet",
    label: "Ihanet",
    tagline: "Guvenilen biri arkadan vurur",
    narrationTone: "Birinci tekil; imza/para ihaneti, sakin hesap sorma, status cevirisi.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "dark-ambient",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "kiskanclik",
    label: "Kiskanclik",
    tagline: "Suphe, takip, patlama, asagilama",
    narrationTone: "Birinci tekil; suphe, sakin netlik, status donusu. Bagirma yagmuru yok.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "pulse-low",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "intikam",
    label: "Intikam",
    tagline: "Sert hesap, ifsa, ezme",
    narrationTone: "Birinci tekil; asagilanma, sessiz guclenme, ifsa, pismanlik. Iskence yok.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "dark-ambient",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "bosanma",
    label: "Bosanma",
    tagline: "Ayrilik, imza, ustun donus",
    narrationTone: "Birinci tekil; sakin imza, zaman atlamasi, eski esin pismanligi. Sahnede cocuk yok.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 0.98,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "aile-sirri",
    label: "Aile sirri",
    tagline: "Gizli evlilik, tabu, acilan kutu",
    narrationTone: "Birinci tekil; sir acilir, sakin mesafe, sonra guclu donus.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "dark-ambient",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "kayinvalide",
    label: "Kayinvalide / aile baskisi",
    tagline: "Mudahale, ezme, guclu donus",
    narrationTone: "Birinci tekil; aile ezmesi, sakin ayrilis, status donusu.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "hesap-sorma",
    label: "Hesap sorma",
    tagline: "Iyilik gasbedildi, kalem kalem odenecek",
    narrationTone: "Birinci tekil; iyilik gasbedilir, sessiz delil, herkesin onunde kalem kalem hesap, pismanlik. NetShort ana turu.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "dark-ambient",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "guclu-donus",
    label: "Guclu donus",
    tagline: "Hor gorulen, maskeyi yirtar",
    narrationTone: "Birinci tekil; public asagilanma, sessiz guclenme, gosterisli donus — ayni salon, bu kez herkes ayakta.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "yeniden-dogus",
    label: "Yeniden dogus",
    tagline: "Ikinci sans, bu kez kurallar farkli",
    narrationTone: "Birinci tekil; enkazdan ikinci sans, ayni hatalar yok, sifirdan kurulus, eski hayat karsisina cikinca sakin netlik.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "kadin-gelisimi",
    label: "Kadin gelisimi",
    tagline: "Ezilen kadin kendi ayaklarinda yukselir",
    narrationTone: "Birinci tekil; sistematik ezilme, sakin karar, somut adimlarla yukselis (ilk musteri, ilk dukkan), donuste kucuk kalan ezenler.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "gizli-kimlik",
    label: "Gizli kimlik",
    tagline: "Sofor sanilan patron, dilenci sanilan varis",
    narrationTone: "Birinci tekil; sade gorunen guclu kahraman, ezilme, finale yakin kimlik acilisi, status soku.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "pulse-low",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "sozlesmeli-evlilik",
    label: "Sozlesmeli evlilik",
    tagline: "Kontrat sogugu, beklenmedik bag",
    narrationTone: "Birinci tekil; cikar evliligi, kurallar, eriyen buz, kriz, sozlesme yirtma veya sakin ayrilik. Yatak yok.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "yildirim-nikahi",
    label: "Yildirim nikahi",
    tagline: "Ani evlilik, sonra gercekler",
    narrationTone: "Birinci tekil; ani nikah, acilan gercekler, cevre baskisi, kendi gozüyle karar.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "zengin-aile",
    label: "Zengin aile drami",
    tagline: "Miras, hissedar oyunu, ask ucgeni",
    narrationTone: "Birinci tekil; holding ailesi, kumpas, sessiz ittifak, hissedar toplantisinda ifsa, taht degisimi.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "dark-ambient",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "pismanlik",
    label: "Pismanlik",
    tagline: "Terk eden yalvarir, geri getiremez",
    narrationTone: "Birinci tekil; terk, parlayan kahraman, batan karsi taraf, uzun pismanlik seyri, soguk 'cok gec'.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 0.98,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "trajik-ask",
    label: "Trajik ask",
    tagline: "Buyuk ask, acimasiz engel",
    narrationTone: "Birinci tekil; buyuk ask, acimasiz engel, korumak icin birakma, yillar sonra acilan gercek, buruk-guclu final.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 0.98,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "aile-bagi",
    label: "Aile bagi",
    tagline: "Kayip aile, gec kavusma, bedel",
    narrationTone: "Birinci tekil; kayip evlat/anne, sahte aile pişkinligi, esya ile acilan bag, sakin hesap. Sahnede cocuk yok; herkes yetiskin.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 0.98,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "ahlaki-ikilem",
    label: "Ahlaki ikilem",
    tagline: "Iki dogru, tek secim, bedel",
    narrationTone: "Birinci tekil; iki dogru arasinda secim, gercek bedel, vicdan tarafi, finalde onurlu ustunluk. Vaaz yok.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "pulse-low",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "romantik",
    label: "Romantik",
    tagline: "Yakinlasma, ihanet soku, secim",
    narrationTone: "Birinci tekil; yakinlasma + ihanet darbe + sakin secim. Cinsel sahne yok.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "dram",
    label: "Dram",
    tagline: "Iliski, kayip, status cevirisi",
    narrationTone: "Birinci tekil; tek omurga, sakin karar, donus. Yumusak melodram şiiri yok.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 0.98,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "gerilim",
    label: "Gerilim",
    tagline: "Tehdit hissi, zaman daralir",
    narrationTone: "Birinci tekil; psikolojik baski, kanli siddet yok.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "pulse-low",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "korku",
    label: "Korku",
    tagline: "Tekinsiz ev, ses, gorunmeyen sey",
    narrationTone: "Birinci tekil; ev sesi, merdiven, lamba. Kanli sok yok.",
    visualLock:
      "photoreal cinematic still, empty house, stairwell, door handle, practical lamp, night interior, no text, no letters, no watermark, no logo, no gore, no minors",
    musicMood: "dark-ambient",
    defaultPace: "slow",
    defaultSpeed: 0.96,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "ozel",
    label: "Ozel",
    tagline: "Kendi turunu yaz; hikaye o kelimeye gore gelir",
    narrationTone: "Birinci tekil; kullanicinin yazdigi ozel tur adina sadik. NetShort tempo: sakin yikici karar, donus, pismanlik.",
    visualLock: DRAMA_STILL_LOCK,
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "first",
    topicSuggestions: [],
  },
  {
    id: "mystery",
    label: "Gizem / kayip uygarlik",
    tagline: "Kayip sehirler, gomulu isaretler, cevaplanmamis haritalar",
    narrationTone: "Ucuncu tekil, sakin ama meraklı belgesel sesi; ipucunu erken acma.",
    visualLock:
      "photoreal documentary still, archaeological sites, weathered stone, dusk haze, 35mm film grain, muted earth palette, no text, no letters, no watermark, no logo, no caption",
    musicMood: "dark-ambient",
    defaultPace: "normal",
    defaultSpeed: 0.98,
    pov: "third",
    topicSuggestions: [
      "17. yuzyil Paris'inde La Voisin ve zehir davasi: kimler dahil oldu, mahkeme ne gizledi, hikaye nasil kapandi?",
      "Kayip bir sahil kentinin haritasinda isaretlenen kuyu: kazı notlari yarim, taniklar susuyor, son mektup bir isimle bitiyor.",
    ],
  },
  {
    id: "history",
    label: "Tarih / skandal",
    tagline: "Saray entrikasi, mahkeme, zehir, gizli yazisma",
    narrationTone: "Tarihci belgesel tonu; somut tarih, isim ve yer; abarti yok.",
    visualLock:
      "photoreal historical documentary still, period interiors, candlelight, oil-painting texture without painted look, archival museum lighting, no text, no letters, no watermark, no logo",
    musicMood: "period-strings",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "third",
    topicSuggestions: [
      "Bir saray skandali: zehir, gizli yazisma, mahkeme tutanagi. Kim susuyor, hangi isim dosyadan cikarildi?",
      "Tarihe gomulmus bir itiraf mektubu: tarihci tonu, somut yer ve yil, abarti yok.",
    ],
  },
  {
    id: "investigation",
    label: "Arastirma / bilinmeyenler",
    tagline: "Dosya, tanik, eksik sayfa, henuz kapanmamis soru",
    narrationTone: "Sorusturma belgeseli: kanit, celişki, ertelenen cevap.",
    visualLock:
      "photoreal investigative documentary still, dim archives, maps without readable labels, rain-soaked streets, cool tungsten, no text, no letters, no watermark, no logo",
    musicMood: "pulse-low",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "third",
    topicSuggestions: [
      "Kapanmamis bir dosya: eksik sayfa, celisen tanik, yagmurda bir arsiv odasi. Cevabi erken verme.",
      "Bir harita, bir numara, uc kez calan suskun telefon. Sorusturma belgeseli gibi ilerle.",
    ],
  },
  {
    id: "sleep",
    label: "Uyku oncesi hikaye",
    tagline: "Yavas, yumusak, loş; uykuya götüren uzun anlatı",
    narrationTone: "Cok yavas, sicak, fısıltıya yakin; gerilimi dusuk tut, kapanisi yumusat.",
    visualLock:
      "photoreal soft nocturnal still, candle glow, misty forests, quiet bedrooms from a distance, warm low contrast, no text, no letters, no watermark, no logo",
    musicMood: "sleep-drone",
    defaultPace: "slow",
    defaultSpeed: 0.88,
    pov: "third",
    topicSuggestions: [
      "Sisli bir ormanda yavas ilerleyen bir gece: isiklar uzak, sesler yumusak, kapanis uykuya götürür.",
      "Loş bir ev, mum, yagmur camda. Gerilim yok; uzun, sicak, yavas bir anlati.",
    ],
  },
  {
    id: "meditation",
    label: "Meditasyon / sakin anlati",
    tagline: "Nefes, doga, tekrar eden imgeler, yargisiz ses",
    narrationTone: "Kisa cumleler, bol nefes, yargisiz gozlem; vaaz etme.",
    visualLock:
      "photoreal calm nature still, water, fog, stone, slow light, desaturated greens, no text, no letters, no watermark, no logo, no people facing camera",
    musicMood: "meditation",
    defaultPace: "slow",
    defaultSpeed: 0.9,
    pov: "third",
    topicSuggestions: [
      "Nefes, su, tas, sis. Yargisiz gozlem; vaaz yok. Ayni imgeler yavasca doner.",
      "Sakin bir sahil ve tekrar eden dalga. Kisa cumleler, bol durak, kameraya konusma yok.",
    ],
  },
  {
    id: "documentary",
    label: "Belgesel genel",
    tagline: "Klasik dis ses belgeseli; konu neyse onu derinlestir",
    narrationTone: "Net, olculu, ucuncu tekil belgesel anlatimi.",
    visualLock:
      "photoreal cinematic documentary still, natural light, shallow depth, editorial photography, no text, no letters, no watermark, no logo, no caption",
    musicMood: "cinematic-soft",
    defaultPace: "normal",
    defaultSpeed: 1,
    pov: "third",
    topicSuggestions: [
      "Klasik dis ses belgeseli: konuyu sec, somut yer ve tanikla derinlestir, yeni mini-hikaye acma.",
      "Bir meslek, bir sehir, bir karar. Net, olculu, ucuncu tekil anlatim.",
    ],
  },
];

export const LONGFORM_VOICES: LongformVoice[] = [
  {
    id: "female",
    label: "Kadin ses",
    openaiVoice: "nova",
    description: "Sicak, net kadin belgesel sesi",
  },
  {
    id: "male",
    label: "Erkek ses",
    openaiVoice: "onyx",
    description: "Dusuk, sakin erkek belgesel sesi",
  },
];

/**
 * Resim kaynagi: Flow ile uretim (bot kendi istemini yazar), kullanicinin kendi
 * yukledigi gorseller, ya da kullanicinin istem dosyasiyla Flow'da uretilen
 * gorseller ("flow-prompts": cikti my-images'a S05a.png olarak yazilir, gerisi
 * "upload" ile aynidir).
 */
export const LONGFORM_IMAGE_PROVIDERS = ["flow", "upload", "flow-prompts"] as const;
export type LongformImageProvider = (typeof LONGFORM_IMAGE_PROVIDERS)[number];

/** Kareler my-images klasorundeki dosyalardan mi gelir (sahne koduna gore eslesme). */
export function usesOwnImageFiles(provider: string | null | undefined): boolean {
  return provider === "upload" || provider === "flow-prompts";
}

/**
 * Flow fotograf modelleri — proje.flowImageModel ile ayni liste.
 * Ilk sirada olan VARSAYILAN secilir (bkz. defaultLongformImageModel).
 */
export const LONGFORM_FLOW_IMAGE_MODELS = FLOW_IMAGE_MODELS;

export function isLongformImageProvider(value: string): value is LongformImageProvider {
  return (LONGFORM_IMAGE_PROVIDERS as readonly string[]).includes(value);
}

export function defaultLongformImageModel(_provider?: LongformImageProvider): string {
  return LONGFORM_FLOW_IMAGE_MODELS[0];
}

/** Kayitli/istenen model gecerliyse AYNEN korunur; degilse varsayilana duser. */
export function resolveLongformImageModel(_provider: string, model: string): string {
  return resolveFlowImageModel(model);
}

export function longformImageSourceLabel(provider: string, model: string): string {
  if (provider === "upload") return "Kendi görsellerim";
  if (provider === "flow-prompts") return `Flow (kendi promptlarım) · ${resolveLongformImageModel("flow", model)}`;
  return `Flow · ${resolveLongformImageModel("flow", model)}`;
}

/** Seslendirme kaynagi: bot (TTS) ya da kullanicinin kendi yukledigi ses dosyasi. */
export const LONGFORM_VOICE_SOURCES = ["tts", "upload", "voicestudio"] as const;

/** VoiceStudio (yerel uygulama) ile cumle cumle seslendirme. */
export interface VoiceStudioSettings {
  url: string;
  /** VoiceStudio motoru: cosyvoice, omnivoice, voxcpm2 ... */
  engine: string;
  /** Ana anlatim profili (VoiceStudio ses profili kimligi) */
  profileId: string;
  profileName: string;
  /** [H] satirlari icin huzun profili; bos = ana profil */
  sadProfileId: string;
  sadProfileName: string;
  speed: number;
  /** Kalite adimi (VoiceStudio num_step; uygulamadaki "Adimlar"). Cok = temiz ama yavas. */
  numStep: number;
  /** ISO 639-1 dil kodu ("en") */
  language: string;
  /** Cumleler arasi es (sn) */
  sentencePause: number;
  /** Sahne sonu es (sn) */
  scenePause: number;
  /**
   * Tempo: okunan her cumle perdesi degismeden hizlandirilir (ffmpeg atempo). 1 = dokunulmaz.
   * VoiceStudio'nun "speed" degeri bazi profillerde (huzun) zayif kaldigi icin eklendi; yeniden okutma gerektirmez.
   */
  tempo: number;
  /** Cumleye gore tempo (manual-assets sentenceTempoFactor): unlemli vurgu hizlanir, soru/"…" yavaslar. Futbol videolarinda acik (Emre, 23.10.2026). */
  tempoVariation: boolean;
  /** Turkce telaffuz denetimi (Whisper; bozuk okunan cumle baska tohumla yeniden okunur). Futbol hattinda acik (Emre, 23.10.2026). */
  pronunciationCheck: boolean;
  /** Chatterbox: duygu yogunlugu (0.25–2), 0.5 dogal */
  exaggeration: number;
  /** Chatterbox: CFG / tempo agirligi (0–1), dusuk = daha yavas, dikkatli */
  cfgWeight: number;
  /** Chatterbox: rastgelelik (0.05–2) */
  temperature: number;
  /** Chatterbox: tohum; 0 = her cumlede rastgele, sabit sayi = ayni metin hep ayni okunur */
  seed: number;
  /** Chatterbox gelismis ornekleme (programdaki "Advanced Sampling"): tekrar cezasi 0.5–3 (1.2), min-p 0–1 (0.05), top-p 0–1 (1) */
  cbRepetitionPenalty: number;
  cbMinP: number;
  cbTopP: number;
  /** Telaffuz listesi: her satir "Croesus = Krisus". Yalnizca sese gider; senaryo ve altyazi degismez. */
  pronunciations: string;
  /**
   * Aksan duzeltme (Seed-VC v2, 3902): Chatterbox cumleyi kendi anadili Ingilizce sesiyle okur,
   * Seed-VC sesin rengini referansa (profileId / sadProfileId) cevirir.
   */
  accentFix: boolean;
  /**
   * Telaffuz sesi (aksan duzeltme acikken Chatterbox'in okudugu referans; bos = yerlesik ses). Emre, 23.10.2026: Turkcede "ahmet-a"
   * dogru telaffuz verir, Seed-VC rengi Emre'nin kaydina (profileId) cevirir → Emre'nin sesi + dogru Turkce.
   */
  sourceVoice: string;
  seedVcUrl: string;
  /** Seed-VC difuzyon adimi (4–100): cok = temiz ama yavas */
  vcSteps: number;
  /** Seed-VC uzunluk carpani (0.5–2): <1 hizlanir, >1 yavaslar */
  vcLengthAdjust: number;
  /** Anlasilirlik CFG (0–1) */
  vcIntelligibilityCfg: number;
  /** Benzerlik CFG (0–1): yuksek = referansa daha cok benzer */
  vcSimilarityCfg: number;
  vcTopP: number;
  vcTemperature: number;
  vcRepetitionPenalty: number;
  /** Aksan/tonlamayi da referanstan al (referans aksanliysa aksani geri getirir) */
  vcConvertStyle: boolean;
  /** Seed-VC "anonymization only": sesi kimseye benzetmeden anonimlestirir */
  vcAnonymize: boolean;
}

export const SEEDVC_URL = "http://127.0.0.1:3902";

/**
 * Ses sunucusu yalniz Chatterbox (chatterbox-sunucu.bat, 3901). VoiceStudio/CosyVoice panelden kaldirildi (21.10.2026);
 * ayar alani adi ("voiceStudio", voiceSource "voicestudio") eski kayitlar bozulmasin diye ayni kaldi.
 */
export const CHATTERBOX_URL = "http://127.0.0.1:3901";

export const DEFAULT_VOICESTUDIO: VoiceStudioSettings = {
  url: CHATTERBOX_URL,
  engine: "chatterbox",
  profileId: "",
  profileName: "",
  sadProfileId: "",
  sadProfileName: "",
  speed: 0.7,
  numStep: 64,
  language: "en",
  sentencePause: 0.5,
  scenePause: 1.0,
  tempo: 1,
  tempoVariation: false,
  pronunciationCheck: false,
  exaggeration: 0.5,
  cfgWeight: 0.5,
  temperature: 0.7,
  seed: 0,
  cbRepetitionPenalty: 1.2,
  cbMinP: 0.05,
  cbTopP: 1,
  pronunciations: "",
  accentFix: false,
  sourceVoice: "",
  seedVcUrl: SEEDVC_URL,
  vcSteps: 30,
  vcLengthAdjust: 1,
  vcIntelligibilityCfg: 0.7,
  vcSimilarityCfg: 0.7,
  vcTopP: 0.9,
  vcTemperature: 1,
  vcRepetitionPenalty: 1,
  vcConvertStyle: false,
  vcAnonymize: false,
};

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

function isLoopbackUrl(value: string): boolean {
  try {
    const u = new URL(value);
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return (u.protocol === "http:" || u.protocol === "https:") && (h === "127.0.0.1" || h === "localhost" || h === "::1");
  } catch {
    return false;
  }
}

export function parseVoiceStudioSettings(raw: unknown): VoiceStudioSettings {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<VoiceStudioSettings>;
  const str = (x: unknown, fallback: string) => (typeof x === "string" ? x.trim().slice(0, 200) : fallback);
  const url = str(v.url, DEFAULT_VOICESTUDIO.url).replace(/\/+$/, "");
  return {
    // Yalniz bu bilgisayardaki ses sunucusu: senaryo metni baska bir sunucuya gonderilmesin.
    // Eski VoiceStudio adresi (3900) Chatterbox'a cevrilir.
    url: isLoopbackUrl(url) && !/:3900$/.test(url) ? url : DEFAULT_VOICESTUDIO.url,
    engine: "chatterbox",
    profileId: str(v.profileId, ""),
    profileName: str(v.profileName, ""),
    sadProfileId: str(v.sadProfileId, ""),
    sadProfileName: str(v.sadProfileName, ""),
    speed: clampNum(v.speed, 0.4, 1.5, DEFAULT_VOICESTUDIO.speed),
    numStep: Math.round(clampNum(v.numStep, 1, 128, DEFAULT_VOICESTUDIO.numStep)),
    language: str(v.language, DEFAULT_VOICESTUDIO.language).slice(0, 8) || DEFAULT_VOICESTUDIO.language,
    sentencePause: clampNum(v.sentencePause, 0, 3, DEFAULT_VOICESTUDIO.sentencePause),
    scenePause: clampNum(v.scenePause, 0, 5, DEFAULT_VOICESTUDIO.scenePause),
    tempo: clampNum(v.tempo, 0.8, 1.5, DEFAULT_VOICESTUDIO.tempo),
    tempoVariation: v.tempoVariation === true,
    pronunciationCheck: v.pronunciationCheck === true,
    exaggeration: clampNum(v.exaggeration, 0.25, 2, DEFAULT_VOICESTUDIO.exaggeration),
    cfgWeight: clampNum(v.cfgWeight, 0, 1, DEFAULT_VOICESTUDIO.cfgWeight),
    temperature: clampNum(v.temperature, 0.05, 5, DEFAULT_VOICESTUDIO.temperature),
    cbRepetitionPenalty: clampNum(v.cbRepetitionPenalty, 0.5, 3, DEFAULT_VOICESTUDIO.cbRepetitionPenalty),
    cbMinP: clampNum(v.cbMinP, 0, 1, DEFAULT_VOICESTUDIO.cbMinP),
    cbTopP: clampNum(v.cbTopP, 0, 1, DEFAULT_VOICESTUDIO.cbTopP),
    seed: Math.round(clampNum(v.seed, 0, 2_147_483_647, DEFAULT_VOICESTUDIO.seed)),
    pronunciations: typeof v.pronunciations === "string" ? v.pronunciations.slice(0, 5000) : "",
    accentFix: v.accentFix === true,
    // ":" yalniz "azure:<ses>" kaynagi icin (ör. "azure:tr-TR-AhmetNeural")
    sourceVoice: str(v.sourceVoice, "").slice(0, 120).replace(/[^\p{L}\p{N}._ :-]/gu, ""),
    seedVcUrl: (() => {
      const u = str(v.seedVcUrl, SEEDVC_URL).replace(/\/+$/, "");
      return isLoopbackUrl(u) ? u : SEEDVC_URL;
    })(),
    vcSteps: Math.round(clampNum(v.vcSteps, 1, 100, DEFAULT_VOICESTUDIO.vcSteps)),
    vcLengthAdjust: clampNum(v.vcLengthAdjust, 0.5, 2, DEFAULT_VOICESTUDIO.vcLengthAdjust),
    vcIntelligibilityCfg: clampNum(v.vcIntelligibilityCfg, 0, 1, DEFAULT_VOICESTUDIO.vcIntelligibilityCfg),
    vcSimilarityCfg: clampNum(v.vcSimilarityCfg, 0, 1, DEFAULT_VOICESTUDIO.vcSimilarityCfg),
    vcTopP: clampNum(v.vcTopP, 0.1, 1, DEFAULT_VOICESTUDIO.vcTopP),
    vcTemperature: clampNum(v.vcTemperature, 0.1, 2, DEFAULT_VOICESTUDIO.vcTemperature),
    vcRepetitionPenalty: clampNum(v.vcRepetitionPenalty, 1, 3, DEFAULT_VOICESTUDIO.vcRepetitionPenalty),
    vcConvertStyle: v.vcConvertStyle === true,
    vcAnonymize: v.vcAnonymize === true,
  };
}

/**
 * Chatterbox gelismis ornekleme izi: varsayilandaysa bos (eski onbellek anahtarlari degismesin).
 */
export function chatterboxSamplingKey(vs: VoiceStudioSettings): string {
  const d = DEFAULT_VOICESTUDIO;
  if (vs.cbRepetitionPenalty === d.cbRepetitionPenalty && vs.cbMinP === d.cbMinP && vs.cbTopP === d.cbTopP) return "";
  return `rp${vs.cbRepetitionPenalty}/mp${vs.cbMinP}/tp${vs.cbTopP}`;
}

/** Aksan duzeltme ayarlarinin kisa izi (onbellek anahtari ve parmak izi icin); kapaliysa bos. */
export function accentFixKey(vs: VoiceStudioSettings): string {
  if (!vs.accentFix) return "";
  return `${vs.sourceVoice ? `src:${vs.sourceVoice}/` : ""}vc${vs.vcSteps}/${vs.vcLengthAdjust}/${vs.vcIntelligibilityCfg}/${vs.vcSimilarityCfg}/${vs.vcTopP}/${vs.vcTemperature}/${vs.vcRepetitionPenalty}/${vs.vcConvertStyle ? 1 : 0}${vs.vcAnonymize ? "/anon" : ""}`;
}
export type LongformVoiceSource = (typeof LONGFORM_VOICE_SOURCES)[number];

export function isLongformVoiceSource(value: string): value is LongformVoiceSource {
  return (LONGFORM_VOICE_SOURCES as readonly string[]).includes(value);
}

/**
 * Anlatim %10 daha hizli olsun: tur bazli temel tempo korunur (uyku/meditasyon
 * yine daha sakin), uzerine tek bir carpan uygulanir.
 */
export const SPEECH_SPEED_BOOST = 1.1;

/** Turun onerilen TTS hizi (%10 artis uygulanmis). */
export function longformDefaultSpeed(genre: Pick<LongformGenre, "defaultSpeed">): number {
  return clampLongformSpeed(genre.defaultSpeed * SPEECH_SPEED_BOOST);
}

/** Hiz secilmemis eski kayitlar: bu degerler "varsayilan" sayilir ve yeni varsayilana tasinir. */
const LEGACY_DEFAULT_SPEEDS = new Set([0.88, 0.9, 0.96, 0.98, 1]);

export const DEFAULT_LONGFORM_SETTINGS = {
  genreId: "mystery" as LongformGenreId,
  /** Ozel tur secilince kullanicinin yazdigi ad; hikaye bu kelimeye gore yazilir. */
  customGenre: "",
  /** TTS katalogu kimligi veya eski "female" / "male". */
  voiceId: "female" as string,
  ttsSpeed: 1.1,
  ttsPitch: 0,
  /** Klip duygusuna gore ses sertlesir / yavaslar (sinir, pismanlik...). */
  ttsExpressive: true,
  /** tts = bot seslendirir; upload = kullanicinin yukledigi ses (longform/my-voice). */
  voiceSource: "tts" as LongformVoiceSource,
  voiceStudio: { ...DEFAULT_VOICESTUDIO } as VoiceStudioSettings,
  stillIntervalSeconds: 15 as LongformStillInterval,
  visualFormat: "stills" as NarratorFormat,
  stillMotion: "hold" as LongformStillMotion,
  /** Kareler arasi yumusak gecis (sn). 0 = sert kesme. */
  crossfadeSeconds: 0.6,
  musicEnabled: true,
  musicFileName: "",
  /** Arka plan muzigi seviyesi (0–0.5). Konusma sirasinda ayrica kisilir. */
  musicVolume: 0.18,
  imageProvider: "flow" as LongformImageProvider,
  imageModel: LONGFORM_FLOW_IMAGE_MODELS[0] as string,
  outputResolution: "1080" as LongformResolution,
  renderFps: 24 as LongformFps,
  renderEncoder: "balanced" as LongformEncoder,
  subtitles: { ...DEFAULT_SUBTITLE_STYLE },
  /** Kanal kimligi: intro/outro, filigran, bolum kartlari (dosyalar: brand/ klasoru). */
  branding: { ...DEFAULT_BRANDING },
};

/**
 * voiceId artik TTS katalogu kimligi tutar ("google:tr-TR-Chirp3-HD-Kore").
 * Eski kayitlardaki "female" / "male" degerleri de gecerlidir; seslendirme
 * cozumleyicisi bunlari projenin diline uygun sese eslestirir.
 */

export type LongformSettings = typeof DEFAULT_LONGFORM_SETTINGS;

/** Muzik seviyesi 0–0.5; yoksa 0.18. */
export function parseMusicVolume(value: unknown): number {
  const n = Number(value);
  if (value === undefined || value === null || !Number.isFinite(n)) return 0.18;
  return Math.min(0.5, Math.max(0, Math.round(n * 100) / 100));
}

/** Gecis suresi 0–1.5 sn; gecersizse fallback. */
export function parseCrossfadeSeconds(value: unknown, fallback: number): number {
  const n = Number(value);
  if (value === undefined || value === null || !Number.isFinite(n)) return fallback;
  return Math.min(1.5, Math.max(0, Math.round(n * 100) / 100));
}

export function longformGenreById(id: string): LongformGenre {
  return (
    LONGFORM_GENRES.find((g) => g.id === id) ??
    LONGFORM_GENRES.find((g) => g.id === "mystery") ??
    LONGFORM_GENRES[0]
  );
}

export function normalizeCustomGenreName(raw: string | null | undefined): string {
  return (raw || "").replace(/\s+/g, " ").trim();
}

export function longformStoredGenreName(settings: Pick<LongformSettings, "genreId" | "customGenre">): string {
  if (settings.genreId === "ozel") {
    return normalizeCustomGenreName(settings.customGenre) || "ozel";
  }
  return settings.genreId;
}

/** Ozel turde etiket = kullanicinin yazdigi kelime; senaryo ve UI bunu kullanir. */
export function resolveLongformGenre(
  settings: Pick<LongformSettings, "genreId" | "customGenre">,
  projectGenre?: string | null
): LongformGenre {
  const base = longformGenreById(settings.genreId);
  if (base.id !== "ozel") return base;
  const fromSettings = normalizeCustomGenreName(settings.customGenre);
  const fromProject = normalizeCustomGenreName(projectGenre);
  const label =
    fromSettings ||
    (fromProject && !/^(ozel|özel)$/i.test(fromProject) ? fromProject : "") ||
    "Ozel";
  return {
    ...base,
    label,
    tagline: `Ozel tur: ${label}`,
    narrationTone: `Birinci tekil; hikaye "${label}" turune sadik kalsin. Konu bu kelimenin etrafinda. NetShort tempo: sakin yikici karar, donus, pismanlik.`,
  };
}

export function longformTopicSuggestions(id: string): string[] {
  return longformGenreById(id).topicSuggestions.filter((t) => t.trim().length > 0);
}

export function longformVoiceById(id: string): LongformVoice {
  return LONGFORM_VOICES.find((v) => v.id === id) ?? LONGFORM_VOICES[0];
}

export function isLongformStillInterval(value: number): value is LongformStillInterval {
  return (LONGFORM_STILL_INTERVALS as readonly number[]).includes(value);
}

export function isNarratorFormat(value: string): value is NarratorFormat {
  return (NARRATOR_FORMATS as readonly string[]).includes(value);
}

export function isLongformStillMotion(value: string): value is LongformStillMotion {
  return (LONGFORM_STILL_MOTIONS as readonly string[]).includes(value);
}

export function clampLongformSpeed(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1.3, Math.max(0.7, Math.round(value * 100) / 100));
}

export function clampLongformPitch(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(6, Math.max(-6, Math.round(value)));
}

/**
 * Yeni uzun form projesi bir onceki projenin uretim tercihlerini devralir:
 * seslendirme kaynagi ve VoiceStudio ayarlari (profil, hiz, adim, telaffuz listesi),
 * gorsel hareketi, muzik, render ve kanal kimligi. Tur, konu, gorsel kaynagi ve
 * alt yazi yeni anlati ekraninda secildigi gibi kalir.
 */
export function inheritLongformPreferences(next: LongformSettings, previous: LongformSettings): LongformSettings {
  return {
    ...next,
    voiceSource: previous.voiceSource,
    voiceStudio: { ...previous.voiceStudio },
    stillMotion: previous.stillMotion,
    crossfadeSeconds: previous.crossfadeSeconds,
    musicVolume: previous.musicVolume,
    musicEnabled: previous.musicEnabled,
    musicFileName: previous.musicFileName,
    outputResolution: previous.outputResolution,
    renderFps: previous.renderFps,
    renderEncoder: previous.renderEncoder,
    branding: { ...previous.branding },
  };
}

/** Uzun form JSON: once longformSettings, yoksa seriesHook. */
export function longformSettingsSource(project: { longformSettings?: string | null; seriesHook?: string | null }): string {
  if (project.longformSettings && project.longformSettings.trim() && project.longformSettings.trim() !== "{}") {
    return project.longformSettings;
  }
  return project.seriesHook || project.longformSettings || "{}";
}

export function parseLongformSettings(raw: string | null | undefined): LongformSettings {
  const defaults = { ...DEFAULT_LONGFORM_SETTINGS, subtitles: parseSubtitleStyle(DEFAULT_SUBTITLE_STYLE) };
  if (!raw || !raw.trim() || raw.trim() === "{}") return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<LongformSettings>;
    const genre = longformGenreById(String(parsed.genreId || defaults.genreId));
    const customGenre = normalizeCustomGenreName(
      typeof parsed.customGenre === "string" ? parsed.customGenre : ""
    );
    const voiceId = String(parsed.voiceId || defaults.voiceId).trim() || defaults.voiceId;
    const intervalRaw = Number(parsed.stillIntervalSeconds);
    const motionRaw = String(parsed.stillMotion || "");
    const imageProvider = isLongformImageProvider(String(parsed.imageProvider || ""))
      ? (parsed.imageProvider as LongformImageProvider)
      : defaults.imageProvider;
    const storedSpeed = clampLongformSpeed(Number(parsed.ttsSpeed ?? defaults.ttsSpeed));
    return {
      genreId: genre.id,
      customGenre,
      voiceId,
      ttsSpeed: LEGACY_DEFAULT_SPEEDS.has(storedSpeed) ? longformDefaultSpeed(genre) : storedSpeed,
      ttsPitch: clampLongformPitch(Number(parsed.ttsPitch ?? defaults.ttsPitch)),
      ttsExpressive: parsed.ttsExpressive !== false,
      voiceSource: isLongformVoiceSource(String(parsed.voiceSource || ""))
        ? (parsed.voiceSource as LongformVoiceSource)
        : defaults.voiceSource,
      voiceStudio: parseVoiceStudioSettings(parsed.voiceStudio),
      stillIntervalSeconds: isLongformStillInterval(intervalRaw) ? intervalRaw : defaults.stillIntervalSeconds,
      visualFormat: parsed.visualFormat === "video" ? "video" : "stills",
      stillMotion: isLongformStillMotion(motionRaw) ? motionRaw : defaults.stillMotion,
      // Eski projelerde alan yoksa sert kesme kalir (render degismesin).
      crossfadeSeconds: parseCrossfadeSeconds(parsed.crossfadeSeconds, 0),
      musicEnabled: parsed.musicEnabled !== false,
      musicFileName: typeof parsed.musicFileName === "string" ? parsed.musicFileName : "",
      musicVolume: parseMusicVolume(parsed.musicVolume),
      imageProvider,
      imageModel: resolveLongformImageModel(imageProvider, String(parsed.imageModel || "")),
      outputResolution: parseLongformResolution(parsed.outputResolution),
      renderFps: parseLongformFps(parsed.renderFps),
      renderEncoder: parseLongformEncoder(parsed.renderEncoder),
      subtitles: parseSubtitleStyle(parsed.subtitles),
      branding: parseBranding(parsed.branding),
    };
  } catch {
    return defaults;
  }
}

export function serializeLongformSettings(settings: LongformSettings): string {
  return JSON.stringify({
    genreId: settings.genreId,
    customGenre: normalizeCustomGenreName(settings.customGenre),
    voiceId: settings.voiceId,
    ttsSpeed: clampLongformSpeed(settings.ttsSpeed),
    ttsPitch: clampLongformPitch(settings.ttsPitch),
    ttsExpressive: settings.ttsExpressive !== false,
    voiceSource: isLongformVoiceSource(settings.voiceSource) ? settings.voiceSource : DEFAULT_LONGFORM_SETTINGS.voiceSource,
    voiceStudio: parseVoiceStudioSettings(settings.voiceStudio),
    stillIntervalSeconds: isLongformStillInterval(settings.stillIntervalSeconds)
      ? settings.stillIntervalSeconds
      : DEFAULT_LONGFORM_SETTINGS.stillIntervalSeconds,
    visualFormat: settings.visualFormat === "video" ? "video" : "stills",
    stillMotion: isLongformStillMotion(settings.stillMotion) ? settings.stillMotion : DEFAULT_LONGFORM_SETTINGS.stillMotion,
    crossfadeSeconds: parseCrossfadeSeconds(settings.crossfadeSeconds, 0),
    musicEnabled: settings.musicEnabled !== false,
    musicFileName: settings.musicFileName || "",
    musicVolume: parseMusicVolume(settings.musicVolume),
    imageProvider: isLongformImageProvider(settings.imageProvider) ? settings.imageProvider : DEFAULT_LONGFORM_SETTINGS.imageProvider,
    imageModel: resolveLongformImageModel(
      isLongformImageProvider(settings.imageProvider) ? settings.imageProvider : DEFAULT_LONGFORM_SETTINGS.imageProvider,
      settings.imageModel || ""
    ),
    outputResolution: parseLongformResolution(settings.outputResolution),
    renderFps: parseLongformFps(settings.renderFps),
    renderEncoder: parseLongformEncoder(settings.renderEncoder),
    subtitles: parseSubtitleStyle(settings.subtitles),
    branding: parseBranding(settings.branding),
  });
}

export function estimateLongformStillCount(durationSeconds: number, intervalSeconds: number): number {
  const duration = Math.max(20, durationSeconds);
  const interval = Math.max(10, intervalSeconds);
  return Math.max(1, Math.round(duration / interval));
}

/**
 * Gorsel anlati kadrosu — sureye gore isimli yuz sayisi.
 * 10 dk'da 2-3 kisi bos kalir; 5-7 isim (anlatici "ben" haric) sahne cevrisi icin yeter.
 * Tek karede hepsi durmaz; kadro hikaye boyunca doner.
 */
export function longformNamedCastBudget(durationSeconds: number): { min: number; max: number } {
  const minutes = Math.max(1, durationSeconds / 60);
  if (minutes < 8) return { min: 3, max: 4 };
  if (minutes < 13) return { min: 5, max: 7 };
  if (minutes < 22) return { min: 6, max: 8 };
  if (minutes < 35) return { min: 7, max: 9 };
  return { min: 8, max: 10 };
}

export function formatLongformCastBudget(budget: { min: number; max: number }): string {
  return budget.min === budget.max ? `${budget.min}` : `${budget.min}-${budget.max}`;
}

export function narratorFormatLabel(format: string): string {
  return format === "video" ? "Video" : "Gorsel slayt";
}
