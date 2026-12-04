/**
 * Kurulum sihirbazi (saf veri): adimlar, durumlar ve "Hazir" hesabi.
 * Zorunlu adimlar bitince panel hazirdir; istege bagli adimlar (OpenAI, YouTube, LatentSync) hatti engellemez.
 * Her adim atlanabilir (masaustu uygulamasinin ilk acilis sihirbazi); atlanan zorunlu adim "Hazir"i engellemeye devam eder
 * ama siradaki adim olmaz.
 */

export const SETUP_STEP_IDS = [
  "system",
  "voiceTools",
  "voiceModels",
  "flowLogin",
  "selectors",
  "voicestudio",
  "channel",
  "openai",
  "youtube",
  "youtubeChannel",
  "latentsync",
] as const;
export type SetupStepId = (typeof SETUP_STEP_IDS)[number];

export type SetupStepStatus = "done" | "missing" | "skipped";

/** Adim duzeyindeki tek dugme. */
export type SetupStepAction =
  | "recheck"
  | "copy-ffmpeg"
  | "flow-open"
  | "calibrate"
  | "voicestudio-connect"
  | "open-channel"
  | "openai-key"
  | "youtube-configure"
  | "youtube-connect"
  | "voice-tools-install"
  | "voice-models-download"
  | "open-url"
  | "open-channel-youtube"
  | "skip";

export interface SetupStep {
  id: SetupStepId;
  title: string;
  required: boolean;
  status: SetupStepStatus;
  detail: string;
  /** Alt kontroller (Sistem adiminda Node / FFmpeg / …) */
  checks?: Array<{ label: string; ok: boolean; detail: string }>;
  action: SetupStepAction;
  actionLabel: string;
  /** Ek bilgi: kanal adresi, ses sunucusu adresi */
  href?: string;
  value?: string;
}

export const SETUP_STEP_META: Record<SetupStepId, { title: string; required: boolean }> = {
  system: { title: "Sistem", required: true },
  voiceTools: { title: "Ses araçları (Chatterbox, Seed-VC)", required: true },
  voiceModels: { title: "Ses modelleri", required: true },
  flowLogin: { title: "Flow girişi", required: true },
  selectors: { title: "Flow seçicileri", required: true },
  voicestudio: { title: "Chatterbox ses sunucusu", required: true },
  channel: { title: "Kanal", required: true },
  openai: { title: "OpenAI anahtarı", required: false },
  youtube: { title: "YouTube izni (kanal başına)", required: false },
  youtubeChannel: { title: "Kanal ayarlarını YouTube'a gönder", required: false },
  latentsync: { title: "LatentSync (yüz videoları)", required: false },
};

/** Sihirbazin kendisi yokladigi adimlar: Emre tarayicida giris / izin / kurulum yaparken sayfa 5 sn'de bir yeniden okur. */
export const SETUP_POLL_STEPS: readonly SetupStepId[] = ["voiceTools", "voiceModels", "flowLogin", "voicestudio", "youtube"];

export const FFMPEG_INSTALL_COMMAND = "winget install Gyan.FFmpeg";

/**
 * Ek ozellige bagli istege bagli adimlar: OpenAI adimi yalniz "OpenAI ile yazdirma" (openAi) acikken gorunur.
 * Kapaliyken adim listeye hic girmez (Hazir hesabini zaten etkilemiyordu).
 */
export function isSetupStepEnabled(id: SetupStepId, features: { openAi?: boolean }): boolean {
  if (id === "openai") return Boolean(features.openAi);
  return true;
}

/** Kalici sihirbaz kaydi (data/kurulum.json). */
export interface SetupState {
  skipped: SetupStepId[];
  /** Flow oturumu en son ne zaman hazir goruldu (tarayici kapaliyken kanit) */
  flowLoginAt: string;
  /** VoiceStudio en son ne zaman baglandi ve hangi adres */
  voicestudioOkAt: string;
  voicestudioUrl: string;
  /** Sihirbaz "Bitir" ile kapatildi: masaustu uygulamasi ilk acilista sihirbazi bir daha acmaz */
  wizardDoneAt: string;
}

export const DEFAULT_SETUP_STATE: SetupState = { skipped: [], flowLoginAt: "", voicestudioOkAt: "", voicestudioUrl: "", wizardDoneAt: "" };

export function parseSetupState(raw: unknown): SetupState {
  const s = { ...DEFAULT_SETUP_STATE, skipped: [] as SetupStepId[] };
  if (!raw || typeof raw !== "object") return s;
  const r = raw as Record<string, unknown>;
  if (Array.isArray(r.skipped)) {
    s.skipped = [...new Set(r.skipped.filter((id): id is SetupStepId => (SETUP_STEP_IDS as readonly string[]).includes(id as string)))];
  }
  if (typeof r.flowLoginAt === "string") s.flowLoginAt = r.flowLoginAt;
  if (typeof r.voicestudioOkAt === "string") s.voicestudioOkAt = r.voicestudioOkAt;
  if (typeof r.voicestudioUrl === "string") s.voicestudioUrl = r.voicestudioUrl;
  if (typeof r.wizardDoneAt === "string") s.wizardDoneAt = r.wizardDoneAt;
  return s;
}

/**
 * Masaustu uygulamasi ilk acilista sihirbazi acsin mi: kayit yoksa (yeni bilgisayar) ya da hic kullanilmamissa evet.
 * Sihirbazdan once kurulmus panel (Flow girisi / ses sunucusu kaydi var) yeni sayilmaz.
 */
export function needsFirstRunWizard(raw: unknown | null): boolean {
  if (raw === null) return true;
  const s = parseSetupState(raw);
  if (s.wizardDoneAt) return false;
  return !s.flowLoginAt && !s.voicestudioOkAt;
}

/** GET /api/youtube/status yaniti (yayin paketi / dogrudan yukleme). */
export interface YoutubeStatus {
  configured: boolean;
  connected: boolean;
  channelTitle: string | null;
  authUrl: string | null;
}

/**
 * Istege bagli YouTube adimi. Durum istemcide /api/youtube/status'tan okunur (o uc nokta yoksa
 * status null: adim "henuz hazir degil" der). Zorunlu degil, Hazir hesabini etkilemez.
 */
export function youtubeSetupStep(status: YoutubeStatus | null, skipped: boolean): SetupStep {
  const base = { id: "youtube" as const, ...SETUP_STEP_META.youtube };
  if (status?.connected) {
    return {
      ...base,
      status: "done",
      detail: `Bağlı${status.channelTitle ? `: ${status.channelTitle}` : ""}. Bitmiş videolar yayın paketinden doğrudan yüklenebilir.`,
      action: "youtube-connect",
      actionLabel: "Yeniden bağla",
      ...(status.authUrl ? { href: status.authUrl } : {}),
    };
  }
  if (!status) {
    return {
      ...base,
      status: skipped ? "skipped" : "missing",
      detail: "İsteğe bağlı: YouTube'a doğrudan yükleme. Bu özellik henüz panelde hazır değil; build sonrası burada görünecek.",
      action: "skip",
      actionLabel: "Atla",
    };
  }
  if (!status.configured) {
    return {
      ...base,
      status: skipped ? "skipped" : "missing",
      detail:
        "İsteğe bağlı: bitmiş videoyu panelden doğrudan YouTube'a yüklemek için. Önce Google Cloud'da bir OAuth istemcisi (masaüstü uygulaması) oluşturup kimliğini ve gizli anahtarını girin; sayfadaki rehber adım adım anlatır.",
      action: "youtube-configure",
      actionLabel: "OAuth istemcisi gir",
      href: "/settings/youtube",
    };
  }
  return {
    ...base,
    status: skipped ? "skipped" : "missing",
    detail: "OAuth istemcisi hazır. YouTube'u bağla'ya basın, açılan Google sayfasında kanalınızı seçip izin verin, sonra Yeniden kontrol edin.",
    action: "youtube-connect",
    actionLabel: "YouTube'u bağla",
    ...(status.authUrl ? { href: status.authUrl } : {}),
  };
}

/** Panel kanali ve YouTube baglantisi (sihirbazin kanal adimlari icin). */
export interface ChannelYoutubeState {
  id: string;
  name: string;
  /** Bu kanal icin YouTube izni verilmis (data/youtube.json'da hesap var) */
  connected: boolean;
  youtubeTitle: string | null;
  /** Kanal duzenleme izni: false = eski izin, yeniden baglanmali; null = bilinmiyor */
  canManage: boolean | null;
  /** Kanal ayarlarindan en az biri YouTube'a basariyla gonderilmis */
  sent: boolean;
}

/**
 * Kanal basina YouTube adimlari: once her kanal icin izin (sistem tarayicisinda Google izin sayfasi), sonra
 * kanal ayarlarini (aciklama, banner, filigran, listeler) gonderme onerisi. Izin ve gonderimi Emre yapar;
 * sihirbaz yalniz siradakini onune getirir ve /api/youtube/status ile kendisi algilar.
 */
export function channelYoutubeSetupSteps(input: {
  configured: boolean;
  channels: ChannelYoutubeState[];
  skipped: SetupStepId[];
}): [SetupStep, SetupStep] {
  const { configured, channels } = input;
  const skippedIf = (id: SetupStepId) => (input.skipped.includes(id) ? "skipped" : "missing");
  const yt = { id: "youtube" as const, ...SETUP_STEP_META.youtube };
  const sync = { id: "youtubeChannel" as const, ...SETUP_STEP_META.youtubeChannel };
  const connected = channels.filter((c) => c.connected);
  const nextToConnect = channels.find((c) => !c.connected) ?? null;

  let youtube: SetupStep;
  if (!configured) {
    youtube = {
      ...yt,
      status: skippedIf("youtube"),
      detail:
        "İsteğe bağlı: videoları ve kanal ayarlarını panelden YouTube'a göndermek için. Önce Google Cloud'da bir OAuth istemcisi (masaüstü uygulaması) oluşturup kimliğini ve gizli anahtarını girin; sayfadaki rehber adım adım anlatır.",
      action: "youtube-configure",
      actionLabel: "OAuth istemcisi gir",
      href: "/settings/youtube",
    };
  } else if (channels.length === 0) {
    youtube = {
      ...yt,
      status: skippedIf("youtube"),
      detail: "Henüz panelde kanal yok. Önce bir kanal ekleyin; sonra her kanal kendi YouTube hesabına bağlanır.",
      action: "open-channel",
      actionLabel: "Kanal ekle",
      href: "/kanallar",
    };
  } else if (nextToConnect) {
    youtube = {
      ...yt,
      status: skippedIf("youtube"),
      detail: `${connected.length}/${channels.length} kanal bağlı. Sıradaki: ${nextToConnect.name}. Düğmeye basınca Google izin sayfası tarayıcıda açılır; doğru hesabı ve YouTube kanalını seçip izin verin. Sihirbaz izni kendisi algılayıp devam eder.`,
      action: "youtube-connect",
      actionLabel: `${nextToConnect.name}: YouTube'u bağla`,
      href: `/api/youtube/auth?kanal=${encodeURIComponent(nextToConnect.id)}`,
      value: nextToConnect.id,
    };
  } else {
    youtube = {
      ...yt,
      status: "done",
      detail: `Bağlı: ${channels.map((c) => `${c.name} → ${c.youtubeTitle ?? "YouTube kanalı"}`).join(" · ")}.`,
      action: "youtube-connect",
      actionLabel: "Yeniden bağla",
      href: `/api/youtube/auth?kanal=${encodeURIComponent(channels[0].id)}`,
      value: channels[0].id,
    };
  }

  const nextToSend = connected.find((c) => !c.sent) ?? null;
  let channel: SetupStep;
  if (connected.length === 0) {
    channel = {
      ...sync,
      status: skippedIf("youtubeChannel"),
      detail: "Önce kanalı YouTube'a bağlayın. Sonra kanal açıklaması, anahtar kelimeler, banner, filigran ve oynatma listeleri tek düğmeyle gönderilir.",
      action: "skip",
      actionLabel: "Atla",
    };
  } else if (nextToSend) {
    channel = {
      ...sync,
      status: skippedIf("youtubeChannel"),
      detail:
        nextToSend.canManage === false
          ? `${nextToSend.name}: bağlantı eski izinle yapılmış (yalnız yükleme). Kanal sayfasında “Yeniden bağla” deyip kanal düzenleme iznini verin, sonra gönderin.`
          : `${nextToSend.name}: kanal kurulumundaki açıklama, anahtar kelimeler, banner, filigran ve oynatma listeleri henüz YouTube'a gönderilmedi. Kanal sayfasında gözden geçirip “YouTube'a gönder”e basın.`,
      action: "open-channel-youtube",
      actionLabel: `${nextToSend.name}: YouTube'a gönder`,
      href: `/kanallar/${encodeURIComponent(nextToSend.id)}`,
    };
  } else {
    channel = {
      ...sync,
      status: "done",
      detail: `Gönderildi: ${connected.map((c) => c.name).join(", ")}. Değişiklikleri kanal sayfasından yeniden gönderebilirsiniz.`,
      action: "open-channel-youtube",
      actionLabel: "Kanal sayfası",
      href: `/kanallar/${encodeURIComponent(connected[0].id)}`,
    };
  }
  return [youtube, channel];
}

/**
 * Zorunlu adimlarin hepsi bitti mi; siradaki adim ve sayilar.
 * Siradaki: ilk eksik zorunlu adim, yoksa ilk eksik istege bagli adim (atlananlar sirada sayilmaz).
 * remaining = eksik (bitmemis ve atlanmamis) adim sayisi; 0 ise sihirbaz "Hazir" deyip kapanabilir.
 */
export function summarizeSetup(steps: SetupStep[]): {
  ready: boolean;
  doneRequired: number;
  totalRequired: number;
  current: SetupStepId | null;
  remaining: number;
} {
  const required = steps.filter((s) => s.required);
  const doneRequired = required.filter((s) => s.status === "done").length;
  const firstMissing = required.find((s) => s.status === "missing") ?? steps.find((s) => s.status === "missing");
  return {
    ready: doneRequired === required.length,
    doneRequired,
    totalRequired: required.length,
    current: firstMissing?.id ?? null,
    remaining: steps.filter((s) => s.status === "missing").length,
  };
}
