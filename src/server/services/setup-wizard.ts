import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { APP_ROOT } from "@/server/lib/paths";
import { checkChrome, checkChromeProfile, checkFfmpeg, checkNode, checkPlaywright } from "@/server/lib/system-checks";
import { checkSessionStatusCached, isBrowserOpen } from "@/server/automation/browser";
import { SEMANTIC_FALLBACKS } from "@/server/automation/selectors";
import { describeOpenAiKey } from "@/server/services/settings";
import { readExtraFeatures } from "@/server/services/extra-features";
import { listVoiceStudio } from "@/server/services/voicestudio";
import { loadChannelStore } from "@/server/services/channels";
import { channelAssetPath, readChannelProfile } from "@/server/services/channel-setup";
import { channelNeedsStyleRef } from "@/lib/channel-setup";
import { desktopMode, voiceToolState } from "@/server/services/voice-servers";
import { youtubeStatus } from "@/server/services/youtube";
import { channelYoutubeOverview } from "@/server/services/youtube-channel";
import { DEFAULT_VOICESTUDIO, longformSettingsSource, parseLongformSettings, parseVoiceStudioSettings } from "@/lib/longform-catalog";
import {
  FFMPEG_INSTALL_COMMAND,
  SETUP_STEP_META,
  channelYoutubeSetupSteps,
  isSetupStepEnabled,
  type ChannelYoutubeState,
  parseSetupState,
  summarizeSetup,
  type SetupState,
  type SetupStep,
  type SetupStepId,
} from "@/lib/setup-wizard";

/** Kurulum sihirbazi: adim durumlari mevcut kontrollerden toplanir; atlananlar ve son basarilar data/kurulum.json'da. */
const STATE_FILE = path.join(APP_ROOT, "data", "kurulum.json");

export function readSetupState(): SetupState {
  try {
    return parseSetupState(JSON.parse(fs.readFileSync(STATE_FILE, "utf8")));
  } catch {
    return parseSetupState(null);
  }
}

export function writeSetupState(patch: Partial<SetupState>): SetupState {
  const next = parseSetupState({ ...readSetupState(), ...patch });
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return next;
}

export function setStepSkipped(id: SetupStepId, skipped: boolean): SetupState {
  const current = readSetupState();
  const rest = current.skipped.filter((s) => s !== id);
  return writeSetupState({ skipped: skipped ? [...rest, id] : rest });
}

/** Sihirbaz kapatildi ("Bitir" / "Simdilik bitir"): masaustu uygulamasi ilk acilista bir daha acmaz. */
export function finishSetupWizard(): SetupState {
  return writeSetupState({ wizardDoneAt: new Date().toISOString() });
}

/** NVIDIA ekran karti (surucu) var mi: nvidia-smi surucuyle System32'ye kurulur. Yoksa ses sunuculari CPU'da (cok yavas) calisir. */
function nvidiaGpuPresent(): boolean {
  const sys32 = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
  return fs.existsSync(path.join(sys32, "nvidia-smi.exe")) || fs.existsSync(path.join(sys32, "nvcuda.dll"));
}

const when = (iso: string) => (iso ? new Date(iso).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" }) : "");

/** Chatterbox ses sunucusu adresi: kayitli adres > son uzun form anlatinin adresi > varsayilan (eski VoiceStudio 3900 adresi Chatterbox'a cevrilir). */
export async function preferredVoiceStudioUrl(state = readSetupState()): Promise<string> {
  if (state.voicestudioUrl) return parseVoiceStudioSettings({ url: state.voicestudioUrl }).url;
  const last = await prisma.project.findFirst({
    where: { templateType: "longform" },
    orderBy: { createdAt: "desc" },
    select: { longformSettings: true, seriesHook: true },
  });
  return last ? parseLongformSettings(longformSettingsSource(last)).voiceStudio.url : DEFAULT_VOICESTUDIO.url;
}

/** Chatterbox ses sunucusunu dener; baglanirsa kaydeder. */
export async function connectVoiceStudio(url: string): Promise<{ ok: boolean; detail: string }> {
  try {
    const { profiles } = await listVoiceStudio(url);
    writeSetupState({ voicestudioOkAt: new Date().toISOString(), voicestudioUrl: url });
    return { ok: true, detail: `${profiles.length} referans ses` };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Tum adimlar. quick=true: ag denemesi yapilmaz (kenar cubugu icin); VoiceStudio son basariya gore sayilir.
 */
export async function buildSetupSteps(options: { quick?: boolean } = {}) {
  let state = readSetupState();
  const steps: SetupStep[] = [];
  const meta = (id: SetupStepId) => ({ id, ...SETUP_STEP_META[id] });
  const skipped = (id: SetupStepId) => state.skipped.includes(id);
  const status = (id: SetupStepId, ok: boolean) => (ok ? "done" : skipped(id) ? "skipped" : "missing");

  // 1 Sistem
  const [ff, playwright, profile] = await Promise.all([checkFfmpeg(), checkPlaywright(), checkChromeProfile()]);
  // Masaustu uygulamasinda panel Electron'un kendi Node'u ile calisir (ayri Node.js kurulumu gerekmez)
  const electron = (process.versions as Record<string, string | undefined>).electron;
  const node = checkNode();
  const runtimeCheck = electron ? { ...node, label: "Electron", detail: `${electron} (Node ${node.detail})` } : node;
  const systemChecks = [runtimeCheck, ff.ffmpeg, ff.ffprobe, checkChrome(), playwright];
  const ffmpegMissing = !ff.ffmpeg.ok || !ff.ffprobe.ok;
  // Google Chrome pakete girmez (lisans); Flow girisi icin hedef bilgisayarda kurulu olmali
  const chromeMissing = !systemChecks[3].ok;
  const systemOk = systemChecks.every((c) => c.ok);
  // Bilgi (zorunlu degil): NVIDIA yoksa ses sunuculari CPU'da acilir; 22.10.2026 olcumu: 6 sn ses Seed-VC'de ~93 sn (GPU'da ~6 sn)
  const gpu = nvidiaGpuPresent();
  const gpuCheck = {
    label: "NVIDIA ekran kartı",
    ok: gpu,
    detail: gpu ? "var (seslendirme ekran kartında)" : "yok: seslendirme işlemcide çalışır, yaklaşık 15 kat yavaş (bilgi, engel değil)",
  };
  const restartHint = desktopMode() ? "programı tepsiden Çıkış ile kapatıp yeniden açın" : "paneli kapatıp BASLAT ile yeniden açın";
  steps.push({
    ...meta("system"),
    status: systemOk ? "done" : skipped("system") ? "skipped" : "missing",
    detail: systemOk
      ? `${electron ? "Electron" : "Node"}, FFmpeg, Chrome ve Playwright hazır.`
      : ffmpegMissing
        ? `FFmpeg eksik. ${desktopMode() ? "Ses araçlarını kur penceresi FFmpeg'i de kurar, ya da komutu" : "Komutu"} PowerShell'de çalıştırın (${FFMPEG_INSTALL_COMMAND}), sonra ${restartHint}.`
        : chromeMissing
          ? "Google Chrome kurulu değil. Flow (görsel üretimi) ve Google girişi Chrome ile çalışır: indirme sayfasından kurun, sonra Yeniden kontrol edin."
          : `Eksik: ${systemChecks.filter((c) => !c.ok).map((c) => c.label).join(", ")}`,
    checks: [...systemChecks, gpuCheck].map((c) => ({ label: c.label, ok: c.ok, detail: c.detail })),
    action: ffmpegMissing ? "copy-ffmpeg" : chromeMissing ? "open-url" : "recheck",
    actionLabel: ffmpegMissing ? "Kurulum komutunu kopyala" : chromeMissing ? "Chrome indirme sayfası" : "Yeniden kontrol et",
    ...(ffmpegMissing ? { value: FFMPEG_INSTALL_COMMAND } : chromeMissing ? { href: "https://www.google.com/chrome/" } : {}),
  });

  // 2 Ses araclari (Chatterbox zorunlu, Seed-VC aksan duzeltme icin)
  const chatterbox = voiceToolState("chatterbox");
  const seedvc = voiceToolState("seedvc");
  const component = chatterbox.component || seedvc.component;
  steps.push({
    ...meta("voiceTools"),
    status: status("voiceTools", chatterbox.installed),
    detail: chatterbox.installed
      ? `Chatterbox kurulu${seedvc.installed ? ", Seed-VC kurulu" : "; Seed-VC (aksan düzeltme) yok, isteğe bağlı"}${component ? " (uygulamanın ses bileşeni)" : ""}.`
      : desktopMode()
        ? "Seslendirme için Chatterbox gerekli. “Ses araçlarını kur” uygulamanın ses bileşenini (Python, PyTorch, FFmpeg) hazırlar: kurulum dosyasının yanındaysa açar, yoksa indirir. Bitince sihirbaz kendisi devam eder."
        : "Seslendirme için Chatterbox gerekli. Panel klasöründeki KUR.cmd ya da masaüstü uygulamasındaki “Ses araçlarını kur” ile kurun, sonra Yeniden kontrol edin.",
    checks: [
      { label: "Chatterbox", ok: chatterbox.installed, detail: chatterbox.dir ?? "kurulu değil" },
      { label: "Seed-VC", ok: seedvc.installed, detail: seedvc.dir ?? "kurulu değil (isteğe bağlı)" },
    ],
    action: chatterbox.installed ? "recheck" : "voice-tools-install",
    actionLabel: chatterbox.installed ? "Yeniden kontrol et" : "Ses araçlarını kur",
  });

  // 3 Ses modelleri: yalniz uygulamanin bilesen kurulumunda (gelistirici kurulumunda modeller araclarin kendi onbelleginde)
  if (component) {
    steps.push({
      ...meta("voiceModels"),
      status: status("voiceModels", chatterbox.modelsReady),
      detail: chatterbox.modelsReady
        ? `Chatterbox modelleri hazır${seedvc.modelsReady ? ", Seed-VC modelleri hazır" : "; Seed-VC modelleri inmedi (aksan düzeltme için)"}.`
        : "Seslendirme modelleri (Chatterbox ~3,2 GB + Seed-VC ~2,2 GB) Hugging Face'ten bir kez iner; ilerleme penceresinde görünür, yarıda kalırsa kaldığı yerden devam eder. Bitince ses sunucuları kendiliğinden açılır.",
      checks: [
        { label: "Chatterbox modelleri", ok: chatterbox.modelsReady, detail: chatterbox.modelsReady ? "hazır" : "inmedi" },
        { label: "Seed-VC modelleri", ok: seedvc.modelsReady, detail: seedvc.modelsReady ? "hazır" : "inmedi (isteğe bağlı)" },
      ],
      action: chatterbox.modelsReady && seedvc.modelsReady ? "recheck" : "voice-models-download",
      actionLabel: chatterbox.modelsReady && seedvc.modelsReady ? "Yeniden kontrol et" : "Modelleri indir",
    });
  }

  // 2 Flow girisi (tarayici kapaliysa son basarili giris kanit sayilir)
  const session = isBrowserOpen() ? await checkSessionStatusCached() : null;
  if (session?.status === "ready") state = writeSetupState({ flowLoginAt: new Date().toISOString() });
  const loginOk = profile.ok && (session?.status === "ready" || (!session && Boolean(state.flowLoginAt)));
  steps.push({
    ...meta("flowLogin"),
    status: status("flowLogin", loginOk),
    detail: !profile.ok
      ? profile.detail
      : session?.status === "ready"
        ? "Flow oturumu açık."
        : session
          ? `${session.detail}. Açılan Chrome'da Google hesabınıza bir kez elle giriş yapın, sonra Yeniden kontrol edin.`
          : state.flowLoginAt
            ? `Tarayıcı kapalı; son başarılı giriş ${when(state.flowLoginAt)}. Oturum Chrome profilinde saklı.`
            : "Flow'u açın ve Google hesabınıza bir kez elle giriş yapın. Oturum profilde saklanır.",
    action: session && session.status !== "ready" ? "recheck" : "flow-open",
    actionLabel: session && session.status !== "ready" ? "Girişi kontrol et" : "Flow'u aç",
  });

  // 3 Flow secicileri
  const selectorRecords = await prisma.flowSelector.findMany({ select: { key: true, value: true, required: true } });
  const usable = (r: { key: string; value: string }) => r.value !== "" || (SEMANTIC_FALLBACKS[r.key]?.length ?? 0) > 0;
  const requiredMissing = selectorRecords.filter((r) => r.required && !usable(r)).map((r) => r.key);
  const calibrated = selectorRecords.filter((r) => r.value !== "").length;
  steps.push({
    ...meta("selectors"),
    status: status("selectors", requiredMissing.length === 0 && selectorRecords.length > 0),
    detail:
      selectorRecords.length === 0
        ? "Flow öğeleri henüz tanıtılmadı. Otomatik kalibrasyon proje editörünü açıp öğeleri kendisi bulur."
        : requiredMissing.length > 0
          ? `Zorunlu öğe eksik: ${requiredMissing.join(", ")}`
          : `${selectorRecords.filter(usable).length}/${selectorRecords.length} öğe kullanılabilir (${calibrated} kalibre edilmiş).`,
    action: "calibrate",
    actionLabel: "Otomatik kalibre et",
  });

  // 4 Chatterbox ses sunucusu
  const vsUrl = await preferredVoiceStudioUrl(state);
  let vsOk = Boolean(state.voicestudioOkAt);
  let vsDetail = state.voicestudioOkAt ? `Son bağlantı ${when(state.voicestudioOkAt)} (${vsUrl}).` : "";
  if (!options.quick) {
    const live = await connectVoiceStudio(vsUrl);
    if (live.ok) {
      vsOk = true;
      vsDetail = `Bağlı: ${vsUrl} · ${live.detail}.`;
    } else {
      vsDetail = state.voicestudioOkAt
        ? `Şu an ulaşılamıyor (${vsUrl}); son bağlantı ${when(state.voicestudioOkAt)}. Seslendirmeden önce masaüstündeki “Chatterbox ses sunucusu” kısayolunu açın.`
        : `Ulaşılamadı (${vsUrl}): ${live.detail}. “Chatterbox ses sunucusu” kısayolunu açıp Bağlan'a basın.`;
    }
  }
  steps.push({
    ...meta("voicestudio"),
    status: status("voicestudio", vsOk),
    detail: vsDetail || "“Chatterbox ses sunucusu” kısayolunu açıp Bağlan'a basın.",
    action: "voicestudio-connect",
    actionLabel: "Bağlan",
    value: vsUrl,
  });

  // 5 Kanal: her kanalin konusu ve stil referansi
  const store = await loadChannelStore();
  // Mac sonu yorum kanalinda stil referansi gerekmez (Flow gorseli yok)
  const styleMissing = (id: string) => !channelAssetPath(id, "style") && channelNeedsStyleRef(readChannelProfile(id));
  const incomplete = store.channels.filter((c) => styleMissing(c.id) || !readChannelProfile(c.id).topic.trim());
  const firstIncomplete = incomplete[0] ?? null;
  const target = firstIncomplete ?? store.channels[0] ?? null;
  steps.push({
    ...meta("channel"),
    status: status("channel", store.channels.length > 0 && incomplete.length === 0),
    detail:
      store.channels.length === 0
        ? "Henüz kanal yok. Bir kanal ekleyip kurulumunu yapın."
        : firstIncomplete
          ? `${firstIncomplete.name}: ${!readChannelProfile(firstIncomplete.id).topic.trim() ? "konu" : ""}${
              !readChannelProfile(firstIncomplete.id).topic.trim() && styleMissing(firstIncomplete.id) ? " ve " : ""
            }${styleMissing(firstIncomplete.id) ? "görsel stil" : ""} eksik.`
          : `${store.channels.map((c) => c.name).join(", ")}: kimlik ve görsel stil hazır.${
              store.channels.some((c) => !channelAssetPath(c.id, "logo") || !channelAssetPath(c.id, "banner"))
                ? " Logo / banner isteğe bağlı olarak kurulumdan üretilebilir."
                : ""
            }`,
    action: "open-channel",
    actionLabel: store.channels.length === 0 ? "Kanal ekle" : "Kanal kurulumunu aç",
    href: target ? `/kanallar/${target.id}/kurulum` : "/kanallar",
  });

  // Istege bagli: OpenAI (yalniz Ek ozellikler > "OpenAI ile yazdirma" acikken)
  if (isSetupStepEnabled("openai", readExtraFeatures())) {
    const key = await describeOpenAiKey();
    steps.push({
      ...meta("openai"),
      status: key.present ? "done" : skipped("openai") ? "skipped" : "missing",
      detail: key.present
        ? `Ayarlı (${key.masked}).`
        : "İsteğe bağlı: yalnızca Bot önersin, AI kapak metni ve hikâye önerisi için gerekir. Ana hat anahtarsız çalışır.",
      action: "openai-key",
      actionLabel: "Kaydet ve test et",
    });
  }

  // Istege bagli: kanal basina YouTube izni ve kanal ayarlarini gonderme
  const yt = youtubeStatus();
  const connectedKeys = new Set(yt.accounts.map((a) => a.key));
  const channelStates: ChannelYoutubeState[] = await Promise.all(
    store.channels.map(async (c) => {
      const account = yt.accounts.find((a) => a.key === c.id);
      if (!connectedKeys.has(c.id)) {
        return { id: c.id, name: c.name, connected: false, youtubeTitle: null, canManage: null, sent: false };
      }
      const overview = await channelYoutubeOverview(c.id, c.name).catch(() => null);
      return {
        id: c.id,
        name: c.name,
        connected: true,
        youtubeTitle: account?.youtubeChannelTitle ?? overview?.account.channelTitle ?? null,
        canManage: overview?.account.canManage ?? null,
        sent: Object.values(overview?.sync.parts ?? {}).some((p) => p?.ok),
      };
    })
  );
  steps.push(...channelYoutubeSetupSteps({ configured: yt.configured, channels: channelStates, skipped: state.skipped }));

  // Istege bagli: LatentSync (panelin disinda calisir)
  steps.push({
    ...meta("latentsync"),
    status: skipped("latentsync") ? "skipped" : "missing",
    detail:
      "İsteğe bağlı, panelin dışında çalışır: Seslendirme [Y] bölümlerinin sesini yuz-sesleri klasörüne çıkarır; LatentSync'te video yapıp aynı adla .mp4 olarak Kendi görsellerim'e yüklersiniz.",
    action: "skip",
    actionLabel: "Anladım, atla",
  });

  return { steps, skipped: state.skipped, ...summarizeSetup(steps) };
}
