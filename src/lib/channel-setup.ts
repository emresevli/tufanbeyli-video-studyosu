/**
 * Kanal kurulumu (saf veri): 1 Kimlik, 2 Gorsel stil, 3 Logo + banner, 4 Kanal varsayilanlari.
 * Gorseller Flow'da uretilir (server/services/channel-setup.ts); burada profil bicimi,
 * aday sayilari ve OpenAI yokken kullanilan hazir prompt sablonlari durur.
 */

import type { LongformSettings, VoiceStudioSettings } from "@/lib/longform-catalog";
import type { PublishStyle } from "@/lib/longform-publish";

export const CHANNEL_ASSET_KINDS = ["style", "logo", "banner"] as const;
export type ChannelAssetKind = (typeof CHANNEL_ASSET_KINDS)[number];

export const CHANNEL_ASSET_LABEL: Record<ChannelAssetKind, string> = {
  style: "Stil örneği",
  logo: "Logo",
  banner: "Banner",
};

/** Secilen gorselin kanal klasorundeki adi. */
export const CHANNEL_ASSET_FILE: Record<ChannelAssetKind, string> = {
  style: "style-ref.png",
  logo: "logo.png",
  banner: "banner.png",
};

/** Bir uretim turunda kac aday uretilir. Stil: her prompt bir aday. */
export const CHANNEL_CANDIDATE_COUNT: Record<ChannelAssetKind, number> = { style: 4, logo: 3, banner: 2 };

/** Cikti boyutlari: logo kare kirpilir, banner YouTube olcusune getirilir. */
export const CHANNEL_ASSET_SIZE: Record<ChannelAssetKind, { width: number; height: number } | null> = {
  style: null,
  logo: { width: 1024, height: 1024 },
  banner: { width: 2560, height: 1440 },
};

export const CHANNEL_LANGUAGES = ["en", "tr"] as const;
export type ChannelLanguage = (typeof CHANNEL_LANGUAGES)[number];
export const CHANNEL_LANGUAGE_LABEL: Record<ChannelLanguage, string> = { en: "İngilizce", tr: "Türkçe" };

export const CHANNEL_FORMATS = ["documentary", "match-review"] as const;
export type ChannelFormat = (typeof CHANNEL_FORMATS)[number];
export const CHANNEL_FORMAT_LABEL: Record<ChannelFormat, string> = {
  documentary: "Belgesel anlatı",
  "match-review": "Maç sonu yorum",
};

/** Sik kullanilan YouTube kategorileri (snippet.categoryId). */
export const YOUTUBE_CATEGORIES: Array<{ id: string; label: string }> = [
  { id: "27", label: "Eğitim (27)" },
  { id: "17", label: "Spor (17)" },
  { id: "22", label: "Kişiler ve Bloglar (22)" },
  { id: "24", label: "Eğlence (24)" },
  { id: "25", label: "Haberler ve Politika (25)" },
  { id: "19", label: "Seyahat ve Etkinlikler (19)" },
  { id: "1", label: "Film ve Animasyon (1)" },
];

/** Ses (Chatterbox) icin kanal varsayilanlari; VoiceStudioSettings'in bir kismi. */
export interface ChannelVoiceSettings {
  exaggeration?: number;
  cfgWeight?: number;
  temperature?: number;
  seed?: number;
  sentencePause?: number;
  scenePause?: number;
}

export interface ChannelProfile {
  /** Kanalin konusu / nisi (or. antik tarih belgeselleri) */
  topic: string;
  /** Videolarin dili: "en" | "tr" (eski kayitlarda "English" yaziyordu, okurken koda cevrilir) */
  language: ChannelLanguage;
  /** Anlatim tonu */
  tone: string;
  /** Gorsel tema tarifi (or. yagli boya, altin isik, antik Anadolu) */
  styleTheme: string;
  /** Stil notu: yeni anlatilarin "Flow (kendi promptlarim)" stil notuna gider */
  styleNote: string;
  prompts: { style: string[]; logo: string; banner: string };
  defaults: { applyStyleRef: boolean };
  /** Video bicimi: belgesel anlati ya da mac sonu yorum */
  format: ChannelFormat;
  /** YouTube kategorisi (27 Egitim, 17 Spor …) */
  youtubeCategoryId: string;
  /** Aciklamanin kapanis cumlesi; {kanal} kanal adiyla degisir */
  channelTagline: string;
  /** Aciklama sonundaki sabit hashtag'ler (bosluklu) */
  hashtags: string;
  /** "Chapters" / "Bölümler" */
  chaptersHeading: string;
  /** "Sources" / "Kaynaklar" */
  sourcesHeading: string;
  /** Basliga eklenen ek ("(Calm History)"); bos olabilir */
  titleSuffix: string;
  /** Aciklamadaki uyari cumlesi (bos olabilir) */
  disclaimer: string;
  /** Her videoya eklenen sabit etiketler (virgullu) */
  baseTags: string;
  /** Erken abone cagrisi (senaryo onerisi) */
  ctaEarly: string;
  /** Kapanis begen/abone ol cumlesi (senaryo onerisi) */
  ctaClosing: string;
  /** Bolum basligini baslatan kelimeler, "|" ile ("Chapter|Epilogue" ↔ "Bölüm|Son söz|Giriş") */
  chapterWords: string;
  /** Seslendirme dili (Chatterbox language) */
  voiceLanguage: ChannelLanguage;
  /** Anlatim temposu (atempo; 1 = dokunulmaz) */
  voiceTempo: number;
  /** Chatterbox ayarlari (kanalin ilk anlatisinda kullanilir) */
  voiceSettings: ChannelVoiceSettings;
  /** Flow uretimi icin gizli kurulum projesi (generateFlowImageBuffer proje ister) */
  setupProjectId: string;
}

/** Dile gore aciklama kaliplari. "en" = The Sunrise Lands'in bugunku hali (birebir). */
export const CHANNEL_LANGUAGE_PRESETS: Record<
  ChannelLanguage,
  Pick<ChannelProfile, "chaptersHeading" | "sourcesHeading" | "chapterWords" | "ctaEarly" | "ctaClosing">
> = {
  en: {
    chaptersHeading: "Chapters",
    sourcesHeading: "Sources",
    chapterWords: "Chapter|Epilogue",
    ctaEarly: "If you enjoy slow stories from the ancient world, subscribe so you don't miss the next one.",
    ctaClosing: "If this story stayed with you, like the video and subscribe; tell me in the comments what you would have done.",
  },
  tr: {
    chaptersHeading: "Bölümler",
    sourcesHeading: "Kaynaklar",
    chapterWords: "Bölüm|Son söz|Giriş",
    ctaEarly: "Yeni videoları kaçırmamak için kanala abone olmayı unutma.",
    ctaClosing: "Video hoşuna gittiyse beğen, abone ol; fikrini yorumlarda yaz.",
  },
};

/** Dile gore ses temposu onerisi (kanal sayfasinda ve kurulumda ipucu olarak). */
export const VOICE_TEMPO_HINT =
  "Belgesel ~0,85–1,0 (dakikada ~150 kelime) · spor yorumu ~1,0–1,1 (dakikada ~170 kelime). 1 = sesin kendi hızı.";

export const DEFAULT_CHANNEL_PROFILE: ChannelProfile = {
  topic: "",
  language: "en",
  tone: "",
  styleTheme: "",
  styleNote: "",
  prompts: { style: [], logo: "", banner: "" },
  defaults: { applyStyleRef: true },
  format: "documentary",
  youtubeCategoryId: "27",
  channelTagline: "{kanal} tells calm stories from the ancient lands of Anatolia: its kingdoms, cities and people.",
  hashtags: "#AncientHistory",
  chaptersHeading: CHANNEL_LANGUAGE_PRESETS.en.chaptersHeading,
  sourcesHeading: CHANNEL_LANGUAGE_PRESETS.en.sourcesHeading,
  titleSuffix: "(Calm History)",
  disclaimer:
    "Where stories are uncertain or disputed, the narration says so. Illustrations are artistic reconstructions, not historical records.",
  baseTags: "ancient history, history documentary, calm history, history story, ancient anatolia",
  ctaEarly: CHANNEL_LANGUAGE_PRESETS.en.ctaEarly,
  ctaClosing: CHANNEL_LANGUAGE_PRESETS.en.ctaClosing,
  chapterWords: CHANNEL_LANGUAGE_PRESETS.en.chapterWords,
  voiceLanguage: "en",
  voiceTempo: 0.85,
  voiceSettings: {},
  setupProjectId: "",
};

/**
 * Yeni acilan kanalin profili: The Sunrise Lands'e ozel metinler (tanitim cumlesi, hashtag, baslik eki, uyari,
 * etiketler) bos baslar. DEFAULT_CHANNEL_PROFILE degismez: profil.json'u eksik alanli eski kanallar onu kullanir.
 */
export function newChannelProfilePatch(language: ChannelLanguage = "en"): Partial<ChannelProfile> {
  return {
    ...CHANNEL_LANGUAGE_PRESETS[language],
    language,
    voiceLanguage: language,
    channelTagline: "",
    hashtags: "",
    titleSuffix: "",
    disclaimer: "",
    baseTags: "",
    voiceTempo: 1,
  };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
/** Alan hic yoksa varsayilan; bos metin bilincli secimdir (or. baslik eki yok). */
const strOr = (v: unknown, max: number, fallback: string) => (typeof v === "string" ? v.slice(0, max) : fallback);

/** "en", "English", "İngilizce" → "en"; "tr", "Turkish", "Türkçe" → "tr". */
export function normalizeChannelLanguage(value: unknown, fallback: ChannelLanguage = "en"): ChannelLanguage {
  const v = typeof value === "string" ? value.trim().toLocaleLowerCase("tr-TR") : "";
  if (!v) return fallback;
  if (v === "tr" || v.startsWith("tr-") || v.startsWith("turk") || v.startsWith("türk")) return "tr";
  if (v === "en" || v.startsWith("en-") || v.startsWith("engl") || v.startsWith("ingil")) return "en";
  return fallback;
}

function num(v: unknown, min: number, max: number): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 1000) / 1000)) : undefined;
}

export function parseChannelVoiceSettings(raw: unknown): ChannelVoiceSettings {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: ChannelVoiceSettings = {
    exaggeration: num(r.exaggeration, 0.25, 2),
    cfgWeight: num(r.cfgWeight, 0, 1),
    temperature: num(r.temperature, 0.05, 2),
    seed: num(r.seed, 0, 2_147_483_647),
    sentencePause: num(r.sentencePause, 0, 3),
    scenePause: num(r.scenePause, 0, 5),
  };
  if (out.seed !== undefined) out.seed = Math.round(out.seed);
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as ChannelVoiceSettings;
}

/** "Bölüm|Son söz" gibi kelime listesini temizler (regex ozel karakterleri atilir). */
export function normalizeChapterWords(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  return value
    .split("|")
    .map((w) => w.replace(/[^\p{L}\p{N} '’-]/gu, "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 12)
    .join("|");
}

export function parseChannelProfile(raw: unknown): ChannelProfile {
  const d = DEFAULT_CHANNEL_PROFILE;
  const p: ChannelProfile = { ...d, prompts: { ...d.prompts }, defaults: { ...d.defaults }, voiceSettings: { ...d.voiceSettings } };
  if (!raw || typeof raw !== "object") return p;
  const r = raw as Record<string, unknown>;
  p.topic = str(r.topic, 400);
  p.language = normalizeChannelLanguage(r.language, d.language);
  p.tone = str(r.tone, 400);
  p.styleTheme = str(r.styleTheme, 1000);
  p.styleNote = str(r.styleNote, 1000);
  p.setupProjectId = str(r.setupProjectId, 60);
  p.format = CHANNEL_FORMATS.includes(r.format as ChannelFormat) ? (r.format as ChannelFormat) : d.format;
  p.youtubeCategoryId = typeof r.youtubeCategoryId === "string" && /^\d{1,3}$/.test(r.youtubeCategoryId.trim()) ? r.youtubeCategoryId.trim() : d.youtubeCategoryId;
  p.channelTagline = strOr(r.channelTagline, 600, d.channelTagline);
  p.hashtags = strOr(r.hashtags, 300, d.hashtags);
  p.chaptersHeading = strOr(r.chaptersHeading, 60, d.chaptersHeading).trim() || CHANNEL_LANGUAGE_PRESETS[p.language].chaptersHeading;
  p.sourcesHeading = strOr(r.sourcesHeading, 60, d.sourcesHeading).trim() || CHANNEL_LANGUAGE_PRESETS[p.language].sourcesHeading;
  p.titleSuffix = strOr(r.titleSuffix, 60, d.titleSuffix);
  p.disclaimer = strOr(r.disclaimer, 600, d.disclaimer);
  p.baseTags = strOr(r.baseTags, 500, d.baseTags);
  p.ctaEarly = strOr(r.ctaEarly, 400, d.ctaEarly);
  p.ctaClosing = strOr(r.ctaClosing, 400, d.ctaClosing);
  p.chapterWords = normalizeChapterWords(r.chapterWords, d.chapterWords) || CHANNEL_LANGUAGE_PRESETS[p.language].chapterWords;
  p.voiceLanguage = normalizeChannelLanguage(r.voiceLanguage, p.language);
  p.voiceTempo = num(r.voiceTempo, 0.5, 2) ?? d.voiceTempo;
  p.voiceSettings = parseChannelVoiceSettings(r.voiceSettings);
  const prompts = (r.prompts && typeof r.prompts === "object" ? r.prompts : {}) as Record<string, unknown>;
  p.prompts = {
    style: Array.isArray(prompts.style)
      ? prompts.style.filter((s): s is string => typeof s === "string").map((s) => s.slice(0, 2000)).slice(0, CHANNEL_CANDIDATE_COUNT.style)
      : [],
    logo: str(prompts.logo, 2000),
    banner: str(prompts.banner, 2000),
  };
  const defaults = (r.defaults && typeof r.defaults === "object" ? r.defaults : {}) as Record<string, unknown>;
  p.defaults = { applyStyleRef: defaults.applyStyleRef !== false };
  return p;
}

/** Kaydedilebilir alanlar (setupProjectId istemciden degistirilemez). */
export function mergeChannelProfile(current: ChannelProfile, patch: Partial<ChannelProfile>): ChannelProfile {
  return parseChannelProfile({
    ...current,
    ...patch,
    prompts: { ...current.prompts, ...(patch.prompts ?? {}) },
    defaults: { ...current.defaults, ...(patch.defaults ?? {}) },
    voiceSettings: { ...current.voiceSettings, ...(patch.voiceSettings ?? {}) },
    setupProjectId: current.setupProjectId,
  });
}

/**
 * OpenAI yokken / bot onerisi gelmeden once kullanilan sablonlar (Ingilizce: Flow'a gider).
 * Her stil promptu ayni temayi farkli bir sahnede dener; secilen kare stil referansi olur.
 */
export function templateChannelPrompts(name: string, profile: Pick<ChannelProfile, "topic" | "styleTheme">): ChannelProfile["prompts"] {
  const topic = profile.topic.trim() || "documentary storytelling";
  const theme = profile.styleTheme.trim() || "cinematic painterly illustration, warm golden light, rich textures";
  const scenes = [
    "a wide establishing shot of an ancient city at sunrise",
    "a close portrait of a historical figure in period clothing, dramatic side light",
    "a crowded marketplace scene full of life and detail",
    "a lone traveler on a road through a vast landscape at dusk",
  ];
  return {
    style: scenes.map(
      (scene) => `${scene}, for a YouTube channel about ${topic}. Visual style: ${theme}. Consistent color palette, no text, no watermark, 16:9.`
    ),
    logo: `A simple, iconic emblem logo for the YouTube channel "${name}" about ${topic}. Style: ${theme}. One bold central symbol with the channel name in clean legible lettering, centered on a plain background, generous empty margins on the left and right so it can be cropped to a square.`,
    banner: `A wide YouTube channel banner for "${name}" about ${topic}. Style: ${theme}. Panoramic scene, the channel name in large clean lettering exactly in the center, all important content inside the central area, calm edges, 16:9.`,
  };
}

// --- Kanal profilinden yayin paketi, bolum kelimeleri ve ses ---

/** Yayin paketi kalibi (lib/longform-publish.ts PublishStyle). */
export function channelPublishStyle(profile: ChannelProfile): PublishStyle {
  return {
    language: profile.language,
    format: profile.format,
    chaptersHeading: profile.chaptersHeading,
    sourcesHeading: profile.sourcesHeading,
    titleSuffix: profile.titleSuffix,
    disclaimer: profile.disclaimer,
    hashtags: profile.hashtags,
    baseTags: profile.baseTags,
  };
}

/**
 * Kanalin Flow stil referansi gerekli mi. Mac sonu yorum kanali Flow gorseli kullanmaz (sahne kartlari
 * sports-cards ile cizilir, kapaklar sablon), bu yuzden kurulumda stil adimi zorunlu degildir.
 */
export function channelNeedsStyleRef(profile: Pick<ChannelProfile, "format">): boolean {
  return profile.format !== "match-review";
}

/** Aciklamanin kapanis cumlesi: {kanal} kanal adiyla degisir. */
export function channelTagline(profile: Pick<ChannelProfile, "channelTagline">, channelName: string): string {
  return profile.channelTagline.replace(/\{kanal\}/gi, channelName).trim();
}

/** Dil degisince kurulum ekraninda tek tusla doldurulan alanlar. */
export function channelLanguagePreset(language: ChannelLanguage): Partial<ChannelProfile> {
  return { ...CHANNEL_LANGUAGE_PRESETS[language], voiceLanguage: language };
}

/** Kanalin ilk anlatisi icin ses varsayilanlari (sunucu: channelVoiceDefaults). */
export interface ChannelVoiceDefaults {
  language: ChannelLanguage;
  tempo: number;
  settings: ChannelVoiceSettings;
  /** data/ses-profilleri.json'daki dilin referans sesi (yoksa bos: devralinan ses kalir) */
  voice: string;
  /** Dilin ses ayarlari (ses-profilleri.json); kanal ayarlari bunlarin ustune yazilir */
  languageSettings: Partial<VoiceStudioSettings>;
}

/**
 * Yeni anlatinin ses ayarlarini kanala gore duzeltir.
 * - Kanalda onceki anlati varsa bugunku devralma kalir; yalniz ses dili kanalin dili olur.
 * - Yoksa (kanalin ilk anlatisi) dil, tempo, Chatterbox ayarlari kanal profilinden; referans ses
 *   dilin sesi (ses-profilleri.json). Baska kanalin telaffuz listesi tasinmaz.
 */
export function applyChannelVoice(
  settings: LongformSettings,
  voice: ChannelVoiceDefaults,
  hasChannelHistory: boolean
): LongformSettings {
  if (hasChannelHistory) return { ...settings, voiceStudio: { ...settings.voiceStudio, language: voice.language } };
  const { language: _ignored, ...langSettings } = voice.languageSettings;
  const ref = voice.voice.trim();
  return {
    ...settings,
    voiceSource: "voicestudio",
    voiceStudio: {
      ...settings.voiceStudio,
      ...langSettings,
      ...voice.settings,
      ...(ref ? { profileId: ref, profileName: ref, sadProfileId: ref, sadProfileName: ref } : {}),
      language: voice.language,
      tempo: voice.tempo,
      pronunciations: "",
    },
  };
}
