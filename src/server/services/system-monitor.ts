import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { APP_ROOT, PROJECTS_ROOT } from "@/server/lib/paths";
import { runCommand, runPowerShell } from "@/server/lib/powershell";
import { checkChrome, checkFfmpeg, checkPlaywright } from "@/server/lib/system-checks";
import { getSettings } from "@/server/services/settings";
import { checkSessionStatusCached, isBrowserOpen } from "@/server/automation/browser";
import { whisperTool } from "@/server/services/pronunciation-check";
import {
  findToolFolder,
  voiceToolState,
  voiceServerRestartStates,
  voiceServerStatus,
  type RestartState,
  type VoiceServerStatus,
} from "@/server/services/voice-servers";
import {
  NVIDIA_QUERY_FIELDS,
  browserRow,
  buildOptimizations,
  cpuPercent,
  diskRow,
  driverRow,
  ffmpegRow,
  nodeRow,
  parseGpuProcessMemory,
  parseNvidiaSmiApps,
  parseNvidiaSmiCsv,
  parseNvidiaSmiHeader,
  parsePowerScheme,
  parseSeedVcLog,
  ramRow,
  sumCpuTimes,
  tailLines,
  toolRow,
  vramRow,
  windowsRow,
  worstLevel,
  writeRow,
  type CompatRow,
  type CpuTimes,
  type GpuProcess,
  type GpuSample,
  type Level,
  type OptimizationTip,
  type SeedVcJob,
} from "@/lib/system-monitor";

/**
 * Sistem sayfasi (/sistem) okumalari.
 * - Canli (GET /api/system/monitor): os modulu + istek basina en fazla bir nvidia-smi; es zamanli istekler birlesir,
 *   1 sn icinde tekrar gelen istek ayni sonucu alir. Surec basina VRAM arka planda 15 sn'de bir yenilenir.
 * - Agir kontroller (uyumluluk + optimizasyon: CIM, powercfg, kayit defteri, surumler, disk) 60 sn onbellekte.
 */

// ---------------------------------------------------------------------------------------------
// nvidia-smi
// ---------------------------------------------------------------------------------------------

/** nvidia-smi yoksa 60 sn boyunca yeniden denenmez (her 2 sn'de bos spawn olmasin). */
let nvidiaMissingUntil = 0;

async function nvidiaSmi(args: string[]): Promise<string | null> {
  if (Date.now() < nvidiaMissingUntil) return null;
  const { stdout, missing } = await runCommand("nvidia-smi", args, 3000);
  if (missing) nvidiaMissingUntil = Date.now() + 60_000;
  return stdout;
}

// ---------------------------------------------------------------------------------------------
// GPU surecleri (arka plan, 15 sn)
// ---------------------------------------------------------------------------------------------

const GPU_PROC_SCRIPT = [
  "$rows = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction SilentlyContinue | Where-Object { $_.DedicatedUsage -gt 0 } | Select-Object Name, DedicatedUsage)",
  "$names = @{}",
  "foreach ($r in $rows) { if ($r.Name -match '^pid_(\\d+)_') { $id = $matches[1]; if (-not $names.ContainsKey($id)) { $g = Get-Process -Id ([int]$id) -ErrorAction SilentlyContinue; if ($g) { $names[$id] = $g.ProcessName } } } }",
  "Get-CimInstance Win32_Process -Filter \"Name like 'python%'\" -ErrorAction SilentlyContinue | ForEach-Object { $k = [string]$_.ProcessId; if ($_.CommandLine -match 'tufanbeyli_seedvc_server') { $names[$k] = 'Seed-VC sunucusu' } elseif ($_.CommandLine -match 'tufanbeyli_tts_server') { $names[$k] = 'Chatterbox sunucusu' } elseif ($_.CommandLine -match 'launch_app|main\\.py') { $names[$k] = 'python (Chatterbox arayüzü?)' } }",
  "@{ rows = $rows; names = $names } | ConvertTo-Json -Compress -Depth 4",
].join("; ");

interface GpuProcCache {
  at: number;
  list: GpuProcess[] | null;
  source: "wddm" | "nvidia-smi" | null;
}

let gpuProcCache: GpuProcCache | null = null;
let gpuProcInflight: Promise<GpuProcCache> | null = null;

async function readGpuProcesses(): Promise<GpuProcCache> {
  if (process.platform === "win32") {
    const out = await runPowerShell(GPU_PROC_SCRIPT, 8000);
    if (out?.trim()) {
      try {
        const parsed = JSON.parse(out.trim()) as { rows?: unknown; names?: Record<string, string> };
        const rows = (Array.isArray(parsed.rows) ? parsed.rows : parsed.rows ? [parsed.rows] : []) as Array<{ Name?: string; DedicatedUsage?: number }>;
        return { at: Date.now(), list: parseGpuProcessMemory(rows, parsed.names ?? {}), source: "wddm" };
      } catch {
        /* nvidia-smi'ye dus */
      }
    }
  }
  const apps = await nvidiaSmi(["--query-compute-apps=pid,process_name,used_memory", "--format=csv,noheader,nounits"]);
  if (apps == null) return { at: Date.now(), list: null, source: null };
  return { at: Date.now(), list: parseNvidiaSmiApps(apps), source: "nvidia-smi" };
}

function refreshGpuProcesses(): Promise<GpuProcCache> {
  if (!gpuProcInflight) {
    gpuProcInflight = readGpuProcesses()
      .then((v) => (gpuProcCache = v))
      .finally(() => {
        gpuProcInflight = null;
      });
  }
  return gpuProcInflight;
}

/** Son bilinen liste; 15 sn'den eskiyse arka planda yeniler (canli istegi bekletmez). */
function gpuProcessesNonBlocking(): GpuProcCache | null {
  if (!gpuProcCache || Date.now() - gpuProcCache.at > 15_000) void refreshGpuProcesses().catch(() => {});
  return gpuProcCache;
}

// ---------------------------------------------------------------------------------------------
// Canli
// ---------------------------------------------------------------------------------------------

export interface LiveSnapshot {
  at: number;
  platform: string;
  hostname: string;
  cpu: { model: string; threads: number; physicalCores: number | null; percent: number | null };
  ram: { totalBytes: number; usedBytes: number };
  gpu: GpuSample[] | null;
  gpuProcesses: { list: GpuProcess[] | null; at: number; source: string | null } | null;
}

let prevCpu: { at: number; times: CpuTimes } | null = null;
let liveCache: LiveSnapshot | null = null;
let liveInflight: Promise<LiveSnapshot> | null = null;

async function readCpuPercent(): Promise<number | null> {
  let prev = prevCpu;
  if (!prev || Date.now() - prev.at > 15_000) {
    prev = { at: Date.now(), times: sumCpuTimes(os.cpus()) };
    await new Promise((r) => setTimeout(r, 300));
  }
  const now = { at: Date.now(), times: sumCpuTimes(os.cpus()) };
  prevCpu = now;
  return cpuPercent(prev.times, now.times);
}

async function readLive(): Promise<LiveSnapshot> {
  const [percent, gpuCsv] = await Promise.all([
    readCpuPercent(),
    nvidiaSmi([`--query-gpu=${NVIDIA_QUERY_FIELDS.join(",")}`, "--format=csv,noheader,nounits"]),
  ]);
  if (!heavyCache) void heavy().catch(() => {});
  const cpus = os.cpus();
  const gpu = gpuCsv == null ? null : parseNvidiaSmiCsv(gpuCsv);
  const procs = gpu && gpu.length ? gpuProcessesNonBlocking() : null;
  const total = os.totalmem();
  return {
    at: Date.now(),
    platform: process.platform,
    hostname: os.hostname(),
    cpu: {
      model: (cpus[0]?.model ?? "?").replace(/\s+/g, " ").trim(),
      threads: cpus.length,
      physicalCores: heavyCache?.value.physicalCores ?? null,
      percent,
    },
    ram: { totalBytes: total, usedBytes: total - os.freemem() },
    gpu: gpu && gpu.length ? gpu : null,
    gpuProcesses: procs ? { list: procs.list, at: procs.at, source: procs.source } : null,
  };
}

export async function liveSnapshot(): Promise<LiveSnapshot> {
  if (liveCache && Date.now() - liveCache.at < 1000) return liveCache;
  if (!liveInflight) {
    liveInflight = readLive()
      .then((v) => (liveCache = v))
      .finally(() => {
        liveInflight = null;
      });
  }
  return liveInflight;
}

// ---------------------------------------------------------------------------------------------
// Agir okumalar (60 sn)
// ---------------------------------------------------------------------------------------------

interface HeavyData {
  physicalCores: number | null;
  powerScheme: { guid: string | null; name: string | null } | null;
  hwSchMode: number | null;
  chatterboxGuiRunning: boolean | null;
  voicePids: number[];
  nvidiaHeader: { driver: string | null; cuda: string | null } | null;
}

const HEAVY_SCRIPT = [
  "$r = @{}",
  "try { $r.power = ((powercfg /getactivescheme) -join ' ') } catch {}",
  "try { $r.hwsch = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers' -Name HwSchMode -ErrorAction Stop).HwSchMode } catch {}",
  "try { $r.cores = (Get-CimInstance Win32_Processor -ErrorAction Stop | Measure-Object -Property NumberOfCores -Sum).Sum } catch {}",
  "try { $py = @(Get-CimInstance Win32_Process -Filter \"Name like 'python%'\" -ErrorAction Stop); $r.gui = @($py | Where-Object { $_.CommandLine -match 'launch_app|main\\.py' -and $_.CommandLine -notmatch 'tufanbeyli_' }).Count; $r.voice = @($py | Where-Object { $_.CommandLine -match 'tufanbeyli_(tts|seedvc)_server' } | ForEach-Object { [int]$_.ProcessId }) } catch {}",
  "$r | ConvertTo-Json -Compress",
].join("; ");

let heavyCache: { at: number; value: HeavyData } | null = null;
let heavyInflight: Promise<HeavyData> | null = null;

async function readHeavy(): Promise<HeavyData> {
  const [psOut, header] = await Promise.all([runPowerShell(HEAVY_SCRIPT, 10_000), nvidiaSmi([])]);
  let ps: { power?: string; hwsch?: number; cores?: number; gui?: number; voice?: number[] | number } = {};
  try {
    if (psOut?.trim()) ps = JSON.parse(psOut.trim());
  } catch {
    ps = {};
  }
  const voice = ps.voice == null ? [] : Array.isArray(ps.voice) ? ps.voice : [ps.voice];
  return {
    physicalCores: typeof ps.cores === "number" ? ps.cores : null,
    powerScheme: ps.power ? parsePowerScheme(ps.power) : null,
    hwSchMode: typeof ps.hwsch === "number" ? ps.hwsch : null,
    chatterboxGuiRunning: typeof ps.gui === "number" ? ps.gui > 0 : null,
    voicePids: voice.filter((n) => Number.isInteger(n)),
    nvidiaHeader: header ? parseNvidiaSmiHeader(header) : null,
  };
}

async function heavy(fresh = false): Promise<HeavyData> {
  if (!fresh && heavyCache && Date.now() - heavyCache.at < 60_000) return heavyCache.value;
  if (!heavyInflight) {
    heavyInflight = readHeavy()
      .then((value) => {
        heavyCache = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        heavyInflight = null;
      });
  }
  return heavyInflight;
}

// ---------------------------------------------------------------------------------------------
// Uyumluluk + optimizasyon
// ---------------------------------------------------------------------------------------------

export interface CompatReport {
  checkedAt: number;
  rows: CompatRow[];
  tips: OptimizationTip[];
  summary: Level;
  tipsSummary: Level;
}

let compatCache: CompatReport | null = null;
let compatInflight: Promise<CompatReport> | null = null;

async function freeBytes(dir: string): Promise<number | null> {
  try {
    const s = await fs.promises.statfs(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

function realDir(dir: string): string {
  try {
    return fs.realpathSync(dir);
  } catch {
    return dir;
  }
}

function driveOf(dir: string): string {
  return path.parse(path.resolve(dir)).root || dir;
}

/** Masaustu uygulamasinin ses bileseninde .venv yok (ortak Python): bilesen satiri, yoksa eski .venv kontrolu. */
function voiceToolRow(id: "chatterbox" | "seedvc", rowId: string, label: string, folder: string | null): CompatRow {
  const st = voiceToolState(id);
  if (!st.component) return toolRow(rowId, label, folder, hasVenv(folder));
  return st.installed
    ? { id: rowId, label, level: "ok", value: `${st.dir} · uygulama bileşeni${st.modelsReady ? "" : " · modeller inmedi"}`, hint: st.modelsReady ? "Uygun." : "Kurulum sihirbazı › Ses modelleri." }
    : { id: rowId, label, level: "bad", value: "ses bileşeni yok", hint: "Uygulama menüsü › Ses araçlarını kur." };
}

function hasVenv(folder: string | null): boolean {
  if (!folder) return false;
  return (
    fs.existsSync(path.join(folder, ".venv", "Scripts", "python.exe")) || fs.existsSync(path.join(folder, ".venv", "bin", "python"))
  );
}

function playwrightChromiumInstalled(): boolean {
  const base =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === "win32"
      ? [process.env.LOCALAPPDATA || "", "ms-playwright"].join(path.sep)
      : [process.env.HOME || "", process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright"].join(path.sep));
  try {
    return fs.readdirSync(base).some((d) => /^chromium/i.test(d));
  } catch {
    return false;
  }
}

async function dataWritable(): Promise<{ ok: boolean; dir: string; error?: string }> {
  const dir = path.join(APP_ROOT, "data");
  const probe = path.join(dir, `.yazma-denemesi-${process.pid}`);
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(probe, "ok");
    await fs.promises.unlink(probe);
    return { ok: true, dir };
  } catch (err) {
    return { ok: false, dir, error: err instanceof Error ? (err as NodeJS.ErrnoException).code ?? err.message : String(err) };
  }
}

function seedVcLogPath(): string | null {
  // Sunucu sunucu.log'u kendi klasorune yazar (masaustu bileseni ya da arac klasoru)
  const folder = voiceToolState("seedvc").dir ?? findToolFolder("seed-vc");
  return folder ? path.join(folder, "sunucu.log") : null;
}

/** Dosyanin son ~64 KB'si (buyuk loglari tamamen okumadan). */
async function readTail(file: string, bytes = 64 * 1024): Promise<string | null> {
  let handle: fs.promises.FileHandle | null = null;
  try {
    handle = await fs.promises.open(file, "r");
    const { size } = await handle.stat();
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    await handle.read(buf, 0, buf.length, start);
    const text = buf.toString("utf8");
    return start > 0 ? text.slice(text.indexOf("\n") + 1) : text;
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

async function seedVcJobs(): Promise<SeedVcJob[]> {
  const file = seedVcLogPath();
  const text = file ? await readTail(file) : null;
  return text ? parseSeedVcLog(text) : [];
}

async function readCompat(fresh: boolean): Promise<CompatReport> {
  const settings = await getSettings().catch(() => null);
  const [h, live, ffmpeg, playwright, write, jobs] = await Promise.all([
    heavy(fresh),
    liveSnapshot(),
    checkFfmpeg().catch(() => null),
    checkPlaywright().catch(() => null),
    dataWritable(),
    seedVcJobs(),
  ]);
  const procs = live.gpu ? gpuProcCache ?? (await refreshGpuProcesses().catch(() => null)) : null;

  const gpu0 = live.gpu?.[0] ?? null;
  const panelDir = realDir(APP_ROOT);
  const projectsDir = realDir(PROJECTS_ROOT);
  const sameDrive = driveOf(panelDir).toLowerCase() === driveOf(projectsDir).toLowerCase();
  const [panelFree, projectsFree] = await Promise.all([freeBytes(panelDir), sameDrive ? Promise.resolve(null) : freeBytes(projectsDir)]);

  const cbFolder = findToolFolder("chatterbox-tts-ui");
  // Türkçe telaffuz denetimi (24.10.2026): masaüstünde whisper bileşeni, geliştirmede %USERPROFILE%\whisper-denetim
  const whisperRow = (): CompatRow => {
    const w = whisperTool();
    return w
      ? { id: "whisper", label: "Türkçe telaffuz denetimi", level: "ok", value: w.env ? "Whisper small · uygulama bileşeni" : `Whisper small · ${path.dirname(w.script)}`, hint: "Uygun." }
      : { id: "whisper", label: "Türkçe telaffuz denetimi", level: "warn", value: "yok", hint: "Ses üretilir ama yanlış okunan cümleler yeniden okutulmaz. Kurulum paketindeki bilesen-whisper parçasıyla yeniden kurun." };
  };
  const svFolder = findToolFolder("seed-vc");

  const rows: CompatRow[] = [
    windowsRow(process.platform, os.release(), os.arch()),
    driverRow(Boolean(gpu0), h.nvidiaHeader ?? (gpu0?.driver ? { driver: gpu0.driver, cuda: null } : null)),
    vramRow(gpu0?.memoryTotalMb ?? null),
    ramRow(os.totalmem()),
    nodeRow(process.versions.node),
    ffmpegRow(Boolean(ffmpeg?.ffmpeg.ok), ffmpeg?.ffmpeg.detail ?? "", settings?.ffmpegPath || null),
    browserRow(Boolean(playwright?.ok), playwrightChromiumInstalled(), checkChrome().ok),
    diskRow("disk-panel", sameDrive ? "Boş disk (panel + projeler)" : "Boş disk (panel)", panelFree, driveOf(panelDir)),
    ...(sameDrive ? [] : [diskRow("disk-projects", "Boş disk (projeler)", projectsFree, driveOf(projectsDir))]),
    voiceToolRow("chatterbox", "chatterbox-folder", "Chatterbox klasörü", cbFolder),
    voiceToolRow("seedvc", "seedvc-folder", "Seed-VC klasörü", svFolder),
    whisperRow(),
    writeRow(write.ok, write.dir, write.error),
  ];

  const disks = [
    { label: sameDrive ? `Disk ${driveOf(panelDir)}` : `Panel diski ${driveOf(panelDir)}`, freeBytes: panelFree },
    ...(sameDrive ? [] : [{ label: `Proje diski ${driveOf(projectsDir)}`, freeBytes: projectsFree }]),
  ];

  const tips = buildOptimizations({
    platform: process.platform,
    powerScheme: h.powerScheme,
    chatterboxGuiRunning: h.chatterboxGuiRunning,
    gpuProcesses: procs?.list ?? null,
    ownPids: [...h.voicePids, process.pid],
    vramTotalMb: gpu0?.memoryTotalMb ?? null,
    hasNvidia: Boolean(gpu0),
    hwSchMode: h.hwSchMode,
    disks,
    seedVcJobs: jobs,
  });

  return {
    checkedAt: Date.now(),
    rows,
    tips,
    summary: worstLevel(rows.map((r) => r.level)),
    tipsSummary: worstLevel(tips.map((t) => t.level).filter((l) => l !== "unknown")),
  };
}

export async function compatReport(fresh = false): Promise<CompatReport> {
  if (!fresh && compatCache && Date.now() - compatCache.checkedAt < 60_000) return compatCache;
  if (!compatInflight) {
    compatInflight = readCompat(fresh)
      .then((v) => (compatCache = v))
      .finally(() => {
        compatInflight = null;
      });
  }
  return compatInflight;
}

// ---------------------------------------------------------------------------------------------
// Servisler
// ---------------------------------------------------------------------------------------------

export interface ServiceServer extends Omit<VoiceServerStatus, "health"> {
  health: Record<string, unknown> | null;
  restart: RestartState | null;
}

export interface ServicesReport {
  at: number;
  panel: { pid: number; uptimeSeconds: number; rssBytes: number; node: string; port: string | null };
  servers: ServiceServer[];
  chatterboxProfiles: { ok: boolean; count: number | null } | null;
  flow: { browserOpen: boolean; status: string; detail: string } | null;
  seedVcLog: { path: string; lines: string[] } | null;
  seedVcJobs: SeedVcJob[];
}

async function chatterboxProfiles(): Promise<{ ok: boolean; count: number | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetch("http://127.0.0.1:3901/profiles", { signal: controller.signal });
    if (!res.ok) return { ok: false, count: null };
    const body = (await res.json().catch(() => null)) as unknown;
    const list = Array.isArray(body) ? body : (body as { profiles?: unknown[] } | null)?.profiles;
    return { ok: true, count: Array.isArray(list) ? list.length : null };
  } catch {
    return { ok: false, count: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function servicesReport(): Promise<ServicesReport> {
  const logFile = seedVcLogPath();
  const [servers, profiles, flow, logText] = await Promise.all([
    voiceServerStatus(),
    chatterboxProfiles(),
    (async () => {
      try {
        const open = isBrowserOpen();
        const s = await checkSessionStatusCached();
        return { browserOpen: open, status: String(s.status), detail: String(s.detail ?? "") };
      } catch {
        return null;
      }
    })(),
    logFile ? readTail(logFile) : Promise.resolve(null),
  ]);
  const restarts = voiceServerRestartStates();
  return {
    at: Date.now(),
    panel: {
      pid: process.pid,
      uptimeSeconds: Math.round(process.uptime()),
      rssBytes: process.memoryUsage().rss,
      node: process.versions.node,
      port: process.env.PORT ?? null,
    },
    servers: servers.map((s) => ({
      ...s,
      health: s.health ?? null,
      restart: restarts[s.id] ?? null,
    })),
    chatterboxProfiles: profiles,
    flow,
    seedVcLog: logFile && logText != null ? { path: logFile, lines: tailLines(logText, 30) } : null,
    seedVcJobs: logText ? parseSeedVcLog(logText).slice(-5) : [],
  };
}
