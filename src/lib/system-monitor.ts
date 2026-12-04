/**
 * Sistem sayfasi (/sistem) icin saf yardimcilar: nvidia-smi ciktisi ayristirma, CPU yuzdesi,
 * uyumluluk esikleri (yesil/sari/kirmizi + tek satirlik Turkce cozum) ve optimizasyon onerileri.
 * Sunucu tarafi okumalar: src/server/services/system-monitor.ts.
 */

export type Level = "ok" | "warn" | "bad" | "unknown";

export interface GpuSample {
  index: number;
  name: string;
  utilization: number | null;
  memoryUsedMb: number | null;
  memoryTotalMb: number | null;
  temperatureC: number | null;
  powerDrawW: number | null;
  powerLimitW: number | null;
  smClockMhz: number | null;
  driver: string | null;
}

export interface GpuProcess {
  pid: number;
  name: string;
  memoryMb: number | null;
}

export interface CompatRow {
  id: string;
  label: string;
  level: Level;
  value: string;
  hint: string;
}

export interface OptimizationTip {
  id: string;
  level: Level;
  title: string;
  detail: string;
}

/** nvidia-smi --query-gpu sirasi (ayristirma bu sirayi bekler). */
export const NVIDIA_QUERY_FIELDS = [
  "index",
  "name",
  "utilization.gpu",
  "memory.used",
  "memory.total",
  "temperature.gpu",
  "power.draw",
  "power.limit",
  "clocks.sm",
  "driver_version",
] as const;

/** "[N/A]", "N/A", "[Not Supported]", bos → null. */
export function parseNum(value: string | undefined | null): number | null {
  if (value == null) return null;
  const v = value.trim();
  if (!v || /n\/a|not supported|unknown|err/i.test(v)) return null;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** `nvidia-smi --query-gpu=<NVIDIA_QUERY_FIELDS> --format=csv,noheader,nounits` ciktisi. */
export function parseNvidiaSmiCsv(text: string): GpuSample[] {
  const out: GpuSample[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const c = line.split(",").map((s) => s.trim());
    if (c.length < NVIDIA_QUERY_FIELDS.length) continue;
    const index = parseNum(c[0]);
    out.push({
      index: index ?? out.length,
      name: c[1] || "GPU",
      utilization: parseNum(c[2]),
      memoryUsedMb: parseNum(c[3]),
      memoryTotalMb: parseNum(c[4]),
      temperatureC: parseNum(c[5]),
      powerDrawW: parseNum(c[6]),
      powerLimitW: parseNum(c[7]),
      smClockMhz: parseNum(c[8]),
      driver: c[9] && !/n\/a/i.test(c[9]) ? c[9] : null,
    });
  }
  return out;
}

/** `nvidia-smi --query-compute-apps=pid,process_name,used_memory --format=csv,noheader,nounits`. */
export function parseNvidiaSmiApps(text: string): GpuProcess[] {
  const out: GpuProcess[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const c = line.split(",").map((s) => s.trim());
    const pid = parseNum(c[0]);
    if (pid == null || c.length < 3) continue;
    const full = c.slice(1, -1).join(",");
    out.push({ pid, name: baseName(full), memoryMb: parseNum(c[c.length - 1]) });
  }
  return out;
}

function baseName(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

/** Duz `nvidia-smi` basligindan surucu ve CUDA surumu (eski "CUDA Version" ve yeni "CUDA UMD Version"). */
export function parseNvidiaSmiHeader(text: string): { driver: string | null; cuda: string | null } {
  const driver = /Driver Version:\s*([\d.]+)/i.exec(text)?.[1] ?? /NVIDIA-SMI\s+([\d.]+)/i.exec(text)?.[1] ?? null;
  const cuda = /CUDA(?:\s+UMD)?\s+Version:\s*([\d.]+)/i.exec(text)?.[1] ?? null;
  return { driver, cuda };
}

/** os.cpus() zamanlari: iki olcum arasindaki toplam CPU yuzdesi. */
export interface CpuTimes {
  idle: number;
  total: number;
}

export function sumCpuTimes(cpus: Array<{ times: { user: number; nice: number; sys: number; idle: number; irq: number } }>): CpuTimes {
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
  }
  return { idle, total };
}

export function cpuPercent(prev: CpuTimes, next: CpuTimes): number | null {
  const dTotal = next.total - prev.total;
  const dIdle = next.idle - prev.idle;
  if (dTotal <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((1 - dIdle / dTotal) * 1000) / 10));
}

/**
 * GPU sureclerinin ayridigi bellek (Windows WDDM'de nvidia-smi surec bellegini [N/A] verir;
 * Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory ornek adi "pid_1234_luid_..._phys_0").
 * Ayni PID'in birden cok fiziksel adaptor satiri toplanir.
 */
export function parseGpuProcessMemory(
  rows: Array<{ Name?: string; DedicatedUsage?: number | string }>,
  names: Record<string, string> = {}
): GpuProcess[] {
  const byPid = new Map<number, number>();
  for (const r of rows) {
    const pid = Number(/^pid_(\d+)_/i.exec(String(r.Name ?? ""))?.[1]);
    const bytes = Number(r.DedicatedUsage ?? 0);
    if (!Number.isFinite(pid) || !Number.isFinite(bytes) || bytes <= 0) continue;
    byPid.set(pid, (byPid.get(pid) ?? 0) + bytes);
  }
  return [...byPid.entries()]
    .map(([pid, bytes]) => ({ pid, name: names[String(pid)] ?? `PID ${pid}`, memoryMb: Math.round(bytes / 1048576) }))
    .sort((a, b) => (b.memoryMb ?? 0) - (a.memoryMb ?? 0));
}

// ---------------------------------------------------------------------------------------------
// Uyumluluk
// ---------------------------------------------------------------------------------------------

const GB = 1024 ** 3;

export function fmtGb(bytes: number | null | undefined, digits = 1): string {
  if (bytes == null || !Number.isFinite(bytes)) return "?";
  return `${(bytes / GB).toFixed(digits).replace(".", ",")} GB`;
}

export function windowsRow(platform: string, release: string, arch: string): CompatRow {
  const base = { id: "windows", label: "Windows" };
  if (platform !== "win32") {
    return { ...base, level: "bad", value: `${platform} ${release} (${arch})`, hint: "Panel ve ses araçları Windows 10/11 x64 için hazırlandı." };
  }
  const build = Number(release.split(".")[2] ?? 0);
  const major = Number(release.split(".")[0] ?? 0);
  const name = major >= 10 ? (build >= 22000 ? "Windows 11" : "Windows 10") : `Windows ${release}`;
  const value = `${name} (derleme ${build || "?"}, ${arch})`;
  if (arch !== "x64") return { ...base, level: "bad", value, hint: "64 bit (x64) Windows gerekli." };
  if (major < 10) return { ...base, level: "bad", value, hint: "Windows 10 veya 11'e yükseltin." };
  if (build < 19045) return { ...base, level: "warn", value, hint: "Windows Update ile güncel sürüme geçin." };
  return { ...base, level: "ok", value, hint: "Uygun." };
}

export function driverRow(gpuFound: boolean, header: { driver: string | null; cuda: string | null } | null): CompatRow {
  const base = { id: "driver", label: "NVIDIA sürücüsü + CUDA" };
  if (!gpuFound || !header?.driver) {
    return { ...base, level: "bad", value: "yok / okunamadı", hint: "NVIDIA ekran kartı ve güncel sürücü (nvidia.com) gerekli; ses araçları CPU'da çok yavaş." };
  }
  const value = `Sürücü ${header.driver}${header.cuda ? ` · CUDA ${header.cuda}` : ""}`;
  const cudaMajor = Number((header.cuda ?? "0").split(".")[0]);
  if (!header.cuda) return { ...base, level: "warn", value, hint: "CUDA sürümü okunamadı; sürücüyü güncelleyin." };
  if (cudaMajor < 12) return { ...base, level: "warn", value, hint: "Sürücü eski (CUDA < 12); NVIDIA app ile güncelleyin." };
  return { ...base, level: "ok", value, hint: "Uygun." };
}

export function vramRow(totalMb: number | null): CompatRow {
  const base = { id: "vram", label: "Ekran kartı belleği (VRAM)" };
  if (totalMb == null) return { ...base, level: "bad", value: "yok / okunamadı", hint: "Chatterbox + Seed-VC için en az 8 GB, rahat çalışma için 12 GB+ NVIDIA kart." };
  const gb = totalMb / 1024;
  const value = `${gb.toFixed(1).replace(".", ",")} GB`;
  if (gb >= 11.5) return { ...base, level: "ok", value, hint: "Chatterbox ve Seed-VC birlikte çalışabilir." };
  if (gb >= 7.5) return { ...base, level: "warn", value, hint: "Sınırda: iki ses sunucusunu aynı anda açmayın, Seed-VC adımını düşük tutun." };
  return { ...base, level: "bad", value, hint: "8 GB altı: ses araçları belleğe sığmayabilir." };
}

export function ramRow(totalBytes: number): CompatRow {
  const gb = totalBytes / GB;
  const value = fmtGb(totalBytes, 0);
  const base = { id: "ram", label: "Sistem belleği (RAM)" };
  if (gb >= 15) return { ...base, level: "ok", value, hint: "Uygun." };
  if (gb >= 7.5) return { ...base, level: "warn", value, hint: "16 GB önerilir; üretim sırasında tarayıcı ve diğer programları kapatın." };
  return { ...base, level: "bad", value, hint: "8 GB altı yetersiz; RAM yükseltin." };
}

export function nodeRow(version: string): CompatRow {
  const major = Number(version.replace(/^v/, "").split(".")[0]);
  const base = { id: "node", label: "Node.js" };
  const value = `v${version.replace(/^v/, "")}`;
  if (major >= 22) return { ...base, level: "ok", value, hint: "Uygun." };
  if (major >= 20) return { ...base, level: "warn", value, hint: "Çalışır ama BASLAT.cmd 22+ ister; nodejs.org'dan LTS kurun." };
  return { ...base, level: "bad", value, hint: "Node 20+ gerekli (22 önerilir): nodejs.org LTS." };
}

export function ffmpegRow(ok: boolean, detail: string, configuredPath: string | null): CompatRow {
  const base = { id: "ffmpeg", label: "FFmpeg" };
  if (!ok) return { ...base, level: "bad", value: "yok / okunamadı", hint: "PowerShell: winget install Gyan.FFmpeg (sonra paneli yeniden başlatın)." };
  const version = /ffmpeg version\s+(\S+)/i.exec(detail)?.[1] ?? detail.slice(0, 60);
  return { ...base, level: "ok", value: `${version}${configuredPath ? " · ayarlardaki yol" : " · PATH"}`, hint: "Uygun." };
}

export function browserRow(playwrightPackage: boolean, chromiumInstalled: boolean, chromeInstalled: boolean): CompatRow {
  const base = { id: "playwright", label: "Playwright tarayıcısı" };
  const parts = [
    playwrightPackage ? "paket var" : "paket yok",
    chromiumInstalled ? "Chromium kurulu" : "Chromium yok",
    chromeInstalled ? "Chrome kurulu" : "Chrome yok",
  ];
  const value = parts.join(" · ");
  if (!playwrightPackage) return { ...base, level: "bad", value, hint: "Panel klasöründe npm install çalıştırın." };
  if (chromiumInstalled) return { ...base, level: "ok", value, hint: "Uygun." };
  if (chromeInstalled) return { ...base, level: "ok", value, hint: "Flow sistem Chrome'u ile açılır (Chromium gerekmez)." };
  return { ...base, level: "bad", value, hint: "Google Chrome kurun ya da: npx playwright install chromium." };
}

export function diskRow(id: string, label: string, freeBytes: number | null, where: string): CompatRow {
  const base = { id, label };
  if (freeBytes == null) return { ...base, level: "unknown", value: `yok / okunamadı (${where})`, hint: "Disk bilgisi okunamadı." };
  const gb = freeBytes / GB;
  const value = `${fmtGb(freeBytes, 0)} boş · ${where}`;
  if (gb >= 50) return { ...base, level: "ok", value, hint: "Uygun." };
  if (gb >= 15) return { ...base, level: "warn", value, hint: "Az: eski projelerin output/ ve longform/ klasörlerini temizleyin." };
  return { ...base, level: "bad", value, hint: "Çok az: render yarıda kalabilir; yer açın." };
}

export function toolRow(id: string, label: string, folder: string | null, venv: boolean): CompatRow {
  const base = { id, label };
  if (!folder) return { ...base, level: "bad", value: "klasör yok", hint: "Kullanım Rehberi › Sıfırdan kurulum: aracı kullanıcı klasörüne ya da panel\\araclar içine kurun." };
  if (!venv) return { ...base, level: "bad", value: `${folder} · .venv yok`, hint: "Aracın kurulum betiğini (setup) çalıştırıp .venv'i oluşturun." };
  return { ...base, level: "ok", value: `${folder} · .venv var`, hint: "Uygun." };
}

export function writeRow(ok: boolean, dir: string, error?: string): CompatRow {
  return {
    id: "data-write",
    label: "data/ yazma izni",
    level: ok ? "ok" : "bad",
    value: ok ? dir : `${dir} · ${error ?? "yazılamadı"}`,
    hint: ok ? "Uygun." : "Panel klasörünü yazılabilir bir yere taşıyın ya da salt okunur özniteliği kaldırın.",
  };
}

// ---------------------------------------------------------------------------------------------
// Optimizasyon
// ---------------------------------------------------------------------------------------------

/** `powercfg /getactivescheme` ciktisi (Turkce: "Guc Duzeni GUID'si: ... (Dengeli)"). */
export function parsePowerScheme(text: string): { guid: string | null; name: string | null } {
  const guid = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(text)?.[1]?.toLowerCase() ?? null;
  const name = /\(([^()]+)\)\s*$/.exec(text.trim())?.[1]?.trim() ?? null;
  return { guid, name };
}

const PERF_GUIDS = new Set(["8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c", "e9a42b02-d5df-448d-aa00-03f14749eb61"]);

export function powerPlanLevel(scheme: { guid: string | null; name: string | null }): Level {
  if (!scheme.guid && !scheme.name) return "unknown";
  if (scheme.guid && PERF_GUIDS.has(scheme.guid)) return "ok";
  if (scheme.name && /perform|y[üu]ksek|nihai|ultimate|en iyi/i.test(scheme.name)) return "ok";
  return "warn";
}

/** Seed-VC sunucu.log: "basladi: ... ~30.0 sn kaynak, adim=30 ..." ardindan "bitti: 21.8 sn". */
export interface SeedVcJob {
  at: string;
  sourceSeconds: number | null;
  steps: number | null;
  seconds: number;
}

export function parseSeedVcLog(text: string): SeedVcJob[] {
  const jobs: SeedVcJob[] = [];
  let pending: { source: number | null; steps: number | null } | null = null;
  for (const line of text.split(/\r?\n/)) {
    const start = /basladi:.*?~?([\d.]+)\s*sn kaynak(?:.*?adim=(\d+))?/i.exec(line);
    if (start) {
      pending = { source: parseNum(start[1]), steps: start[2] ? Number(start[2]) : null };
      continue;
    }
    const done = /^(\S+\s+\S+)\s+bitti:\s*([\d.]+)\s*sn/i.exec(line);
    if (done) {
      jobs.push({ at: done[1], sourceSeconds: pending?.source ?? null, steps: pending?.steps ?? null, seconds: Number(done[2]) });
      pending = null;
    }
  }
  return jobs;
}

/** Baslatma betigi python'u kendisi yeniden aciyor mu? (`:etiket` ... python ... `goto etiket`). */
export function batRestartsItself(content: string): boolean {
  const lines = content.split(/\r?\n/).map((l) => l.trim());
  const pythonAt = lines.findIndex((l) => /python(\.exe)?["\s]/i.test(l) && !/^(rem|echo)\b/i.test(l));
  if (pythonAt < 0) return false;
  const labels = new Map<string, number>();
  lines.forEach((l, i) => {
    const m = /^:(\w+)/.exec(l);
    if (m) labels.set(m[1].toLowerCase(), i);
  });
  return lines.some((l, i) => {
    const m = /^goto\s+(\w+)/i.exec(l);
    if (!m || i <= pythonAt) return false;
    const at = labels.get(m[1].toLowerCase());
    return at != null && at <= pythonAt;
  });
}

export function tailLines(text: string, n: number): string[] {
  const lines = text.split(/\r?\n/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.slice(-n);
}

export interface OptimizationInput {
  platform: string;
  powerScheme: { guid: string | null; name: string | null } | null;
  chatterboxGuiRunning: boolean | null;
  gpuProcesses: GpuProcess[] | null;
  /** Ses sunucularina ait PID'ler (VRAM listesinde "bizim" sayilir). */
  ownPids: number[];
  vramTotalMb: number | null;
  hasNvidia: boolean;
  hwSchMode: number | null;
  disks: Array<{ label: string; freeBytes: number | null }>;
  seedVcJobs: SeedVcJob[];
}

/** Bilinen hizli sinir: 30 sn kaynak 30 adimda ~20 sn suruyordu (RTX 4060 Ti). Kaynak sn basina adim basina. */
export function seedVcSlowness(job: SeedVcJob): number | null {
  if (!job.sourceSeconds || !job.steps) return null;
  return job.seconds / (job.sourceSeconds * job.steps);
}

/** Windows masaustu surecleri (dwm paylasimli yuzeyleri sayar; kapatilamaz). */
const SYSTEM_GPU_PROCESS = /^(dwm|csrss|system|explorer)(\.exe)?$/i;

export function buildOptimizations(input: OptimizationInput): OptimizationTip[] {
  const tips: OptimizationTip[] = [];
  const isWin = input.platform === "win32";

  // Guc plani
  if (isWin) {
    const level = input.powerScheme ? powerPlanLevel(input.powerScheme) : "unknown";
    tips.push({
      id: "power",
      level,
      title: `Güç planı: ${input.powerScheme?.name ?? "okunamadı"}`,
      detail:
        level === "ok"
          ? "Performans planı açık."
          : "Denetim Masası › Güç Seçenekleri'nden \"Yüksek performans\" (ya da Ayarlar › Güç'ten \"En iyi performans\") seçin; uzun seslendirmede CPU/GPU yavaşlamaz.",
    });
  }

  // Chatterbox arayuzu + sunucu ayni anda
  if (input.chatterboxGuiRunning != null) {
    tips.push({
      id: "chatterbox-gui",
      level: input.chatterboxGuiRunning ? "bad" : "ok",
      title: input.chatterboxGuiRunning ? "Chatterbox arayüzü açık" : "Chatterbox arayüzü kapalı",
      detail: input.chatterboxGuiRunning
        ? "Arayüz (launch_app/main.py) açıkken ses sunucusu bellek yetmediği için çöker. Arayüzü kapatın, sunucuyu panelden başlatın."
        : "Sunucu ile arayüz aynı anda açık değil.",
    });
  }

  // VRAM tutan diger surecler
  if (input.gpuProcesses) {
    const own = new Set(input.ownPids);
    const heavy = input.gpuProcesses.filter((p) => !own.has(p.pid) && !SYSTEM_GPU_PROCESS.test(p.name) && !/sunucusu$/.test(p.name) && (p.memoryMb ?? 0) >= 1024);
    tips.push({
      id: "vram-hogs",
      level: heavy.length ? "warn" : "ok",
      title: heavy.length ? `Ekran kartı belleğini tutan başka programlar (${heavy.length})` : "VRAM'i tutan başka büyük program yok",
      detail: heavy.length
        ? `${heavy
            .slice(0, 5)
            .map((p) => `${p.name} ${((p.memoryMb ?? 0) / 1024).toFixed(1).replace(".", ",")} GB`)
            .join(", ")}. Seslendirme sırasında kapatırsanız ses sunucuları paylaşımlı belleğe taşmaz.`
        : "1 GB'tan fazla VRAM kullanan yabancı süreç görünmüyor.",
    });
  } else if (input.hasNvidia) {
    tips.push({ id: "vram-hogs", level: "unknown", title: "Süreç başına VRAM okunamadı", detail: "Görev Yöneticisi › Ayrıntılar › \"Ayrılmış GPU belleği\" sütunundan bakın." });
  }

  // CUDA sistem bellegi yedegi (okunamaz → elle)
  if (input.hasNvidia) {
    tips.push({
      id: "cuda-sysmem",
      level: "unknown",
      title: "CUDA - Sistem Belleği Yedek Politikası (elle kontrol)",
      detail:
        "NVIDIA Denetim Masası › 3D ayarlarını yönet › Program ayarları › python.exe (seed-vc ve chatterbox .venv) › \"CUDA - Sistem Belleği Yedek Politikası\" = \"Sistem belleği yedeğini tercih etme\". VRAM dolunca yavaşlamak yerine hata verir; dolu VRAM'de üretim katlarca yavaşlıyorsa bu ayar önemli.",
    });
  }

  // Disk
  for (const d of input.disks) {
    if (d.freeBytes == null) continue;
    const gb = d.freeBytes / GB;
    if (gb < 50) {
      tips.push({
        id: `disk-${d.label}`,
        level: gb < 15 ? "bad" : "warn",
        title: `${d.label}: ${fmtGb(d.freeBytes, 0)} boş`,
        detail: "Bitmiş anlatıların render ara dosyalarını (output/ geçici klasörler, eski my-images/_eski) silin ya da projeleri başka diske taşıyın.",
      });
    }
  }

  // Donanim hizlandirmali GPU zamanlamasi
  if (isWin && input.hasNvidia) {
    const on = input.hwSchMode === 2;
    tips.push({
      id: "hags",
      level: input.hwSchMode == null ? "unknown" : on ? "ok" : "warn",
      title: `Donanım hızlandırmalı GPU zamanlaması: ${input.hwSchMode == null ? "okunamadı (varsayılan)" : on ? "açık" : "kapalı"}`,
      detail: on
        ? "Açık."
        : "Ayarlar › Sistem › Ekran › Grafik › Varsayılan grafik ayarları › \"Donanım hızlandırmalı GPU zamanlaması\"nı açıp bilgisayarı yeniden başlatın (çoğu RTX kartta biraz akıcılık sağlar).",
    });
  }

  // Seed-VC sureleri
  const recent = input.seedVcJobs.slice(-5);
  if (recent.length) {
    const last = recent[recent.length - 1];
    const ratios = recent.map(seedVcSlowness).filter((r): r is number => r != null);
    const worst = ratios.length ? Math.max(...ratios) : null;
    // ~0.025 sn / (kaynak sn × adim) normal (30 sn × 30 adim ≈ 22 sn). 3 kat ustu tasma belirtisi.
    const slow = worst != null && worst > 0.075;
    const lastText = `${last.sourceSeconds ?? "?"} sn kaynak${last.steps ? `, ${last.steps} adım` : ""} → ${last.seconds} sn`;
    tips.push({
      id: "seedvc-speed",
      level: worst == null ? "unknown" : slow ? "warn" : "ok",
      title: `Seed-VC son dönüştürme: ${lastText}`,
      detail: slow
        ? "Beklenenden yavaş (adım başına süre normalin 3 katı). VRAM dolu olabilir: başka GPU programlarını kapatın, adımı 30'a indirin, CUDA bellek yedeği ayarına bakın."
        : "Süreler normal aralıkta.",
    });
  }

  return tips;
}

export function worstLevel(levels: Level[]): Level {
  if (levels.includes("bad")) return "bad";
  if (levels.includes("warn")) return "warn";
  if (levels.includes("ok")) return "ok";
  return "unknown";
}
