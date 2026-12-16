import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { APP_ROOT } from "@/server/lib/paths";
import { desktopComponentJson, syncDesktopPath } from "@/server/lib/desktop-components";
import { runPowerShell } from "@/server/lib/powershell";
import { batRestartsItself } from "@/lib/system-monitor";

/**
 * Ses sunuculari (yalniz bu bilgisayar): Chatterbox TTS (3901) ve Seed-VC aksan duzeltme (3902).
 * Arac klasoru once <panel>\araclar\<ad>, sonra %USERPROFILE%\<ad> aranir (tasinabilir kurulum).
 */
export type VoiceServerId = "chatterbox" | "seedvc";

interface ServerDef {
  id: VoiceServerId;
  title: string;
  folder: string;
  bat: string;
  /** Sunucu betigi (.venv python'u ile; masaustu uygulamasinda .bat yerine dogrudan, konsolsuz calisir). */
  script: string;
  url: string;
}

const SERVERS: Record<VoiceServerId, ServerDef> = {
  chatterbox: {
    id: "chatterbox",
    title: "Chatterbox ses sunucusu",
    folder: "chatterbox-tts-ui",
    bat: "chatterbox-sunucu.bat",
    script: "tufanbeyli_tts_server.py",
    url: "http://127.0.0.1:3901",
  },
  seedvc: {
    id: "seedvc",
    title: "Seed-VC aksan duzeltme",
    folder: "seed-vc",
    bat: "seedvc-sunucu.bat",
    script: "tufanbeyli_seedvc_server.py",
    url: "http://127.0.0.1:3902",
  },
};

export interface VoiceServerStatus {
  id: VoiceServerId;
  title: string;
  url: string;
  running: boolean;
  installed: boolean;
  folder: string | null;
  device?: string;
  /** /health govdesi (Seed-VC: busy_seconds, done, last_seconds, last_error, vram). */
  health?: Record<string, unknown>;
}

export function findToolFolder(folder: string): string | null {
  // Yollar calisma aninda kurulur: derleyicinin dosya izleyicisi (nft) os.homedir() ile kurulan sabit yolu
  // gorunce tum kullanici klasorunu taramaya calisip derlemeyi bozuyordu.
  const roots = [[APP_ROOT, "araclar"].join(path.sep), process.env.USERPROFILE || os.homedir()];
  for (const root of roots) {
    const dir = [root, folder].join(path.sep);
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

async function health(url: string): Promise<{ ok: boolean; device?: string; body?: Record<string, unknown> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetch(`${url}/health`, { signal: controller.signal });
    if (!res.ok) return { ok: false };
    const body = (await res.json().catch(() => ({}))) as { device?: string } & Record<string, unknown>;
    return { ok: true, device: body.device, body };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function voiceServerStatus(): Promise<VoiceServerStatus[]> {
  return Promise.all(
    Object.values(SERVERS).map(async (s) => {
      const r = resolveServer(s.id);
      const h = await health(s.url);
      return {
        id: s.id,
        title: s.title,
        url: s.url,
        running: h.ok,
        installed: Boolean(r && serverReady(r, s)),
        folder: r?.dir ?? null,
        ...(h.device ? { device: h.device } : {}),
        ...(h.body ? { health: h.body } : {}),
      };
    })
  );
}

/**
 * Panel masaustu uygulamasindan (Electron) mi acildi: uygulama TUFANBEYLI_MASAUSTU=1 verir.
 * O zaman sunucular .bat penceresi yerine dogrudan python ile, konsolsuz acilir; cikti data/logs/<id>-YYYYMMDD.log'a gider
 * (uygulamanin kendi gunlukleriyle ayni dosya).
 */
export function desktopMode(): boolean {
  return process.env.TUFANBEYLI_MASAUSTU === "1";
}

function serverPython(folder: string): string {
  return path.join(folder, ".venv", "Scripts", "python.exe");
}

/** Masaustu uygulamasinin bilesen kurulumu (TUFANBEYLI_SES_SUNUCULARI, masaustu/src/surecler.js panelSunucuTanimlari). */
interface DesktopServerDef {
  python: string;
  dir: string;
  script: string;
  env: Record<string, string>;
  /** Ses modelleri indi isareti (yoksa sunucu acilmaz; acilsa modelleri kendisi, ilerlemesiz indirmeye calisirdi) */
  modelIsaret: string | null;
}

function desktopServerDefs(): Partial<Record<VoiceServerId, DesktopServerDef>> {
  const raw = desktopComponentJson("sesSunuculari", "TUFANBEYLI_SES_SUNUCULARI");
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Partial<Record<VoiceServerId, DesktopServerDef>>;
  } catch {
    return {};
  }
}

interface ResolvedServer {
  python: string;
  dir: string;
  env: Record<string, string>;
  /** Masaustu bileseni (true) ya da arac klasorundeki .venv (false) */
  component: boolean;
  modelsReady: boolean;
}

/** Sunucunun python'u, klasoru ve ortami: once masaustu bileseni, sonra <panel>\araclar ya da %USERPROFILE% altindaki .venv. */
function resolveServer(id: VoiceServerId): ResolvedServer | null {
  const def = desktopServerDefs()[id];
  if (def) {
    const modelsReady = Boolean(def.modelIsaret && fs.existsSync(def.modelIsaret));
    return {
      python: def.python,
      dir: def.dir,
      env: { ...def.env, ...(modelsReady ? { HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1" } : {}) },
      component: true,
      modelsReady,
    };
  }
  const folder = findToolFolder(SERVERS[id].folder);
  return folder ? { python: serverPython(folder), dir: folder, env: {}, component: false, modelsReady: true } : null;
}

function serverReady(r: ResolvedServer, s: ServerDef): boolean {
  if (!r.component && fs.existsSync(path.join(r.dir, s.bat))) return true;
  return fs.existsSync(r.python) && fs.existsSync(path.join(r.dir, s.script));
}

/** Kurulum sihirbazi icin: ses araci kurulu mu, nerede, bilesen mi, modelleri hazir mi. */
export function voiceToolState(id: VoiceServerId): { installed: boolean; dir: string | null; component: boolean; modelsReady: boolean } {
  const r = resolveServer(id);
  return { installed: Boolean(r && serverReady(r, SERVERS[id])), dir: r?.dir ?? null, component: Boolean(r?.component), modelsReady: Boolean(r?.modelsReady) };
}


function logFileFor(id: VoiceServerId): string {
  const d = new Date();
  const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return path.join(APP_ROOT, "data", "logs", `${id}-${day}.log`);
}

/** Konsolsuz baslatma (masaustu uygulamasi). Bu sureci uygulamanin bekcisi izlemez; kapanirsa Sistem > Yeniden baslat. */
function startHidden(s: ServerDef, r: ResolvedServer): void {
  // Seed-VC sesi FFmpeg ile okur (pydub): bilesendeki FFmpeg panel acildiktan sonra indiyse PATH'e eklenir
  syncDesktopPath();
  const log = logFileFor(s.id);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const fd = fs.openSync(log, "a");
  try {
    fs.writeSync(fd, `\r\n[${new Date().toISOString()}] [panel] ${s.title} baslatiliyor (konsolsuz): ${s.script}\r\n`);
    const child = spawn(r.python, [s.script], {
      cwd: r.dir,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", fd, fd],
      env: { ...process.env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", ...r.env },
    });
    child.unref();
  } finally {
    fs.closeSync(fd);
  }
}

/** Sunucuyu ayri pencerede (simge durumunda) ya da masaustu uygulamasinda konsolsuz baslatir; zaten calisiyorsa dokunmaz. */
export async function startVoiceServer(id: VoiceServerId): Promise<{ started: boolean; detail: string }> {
  const s = SERVERS[id];
  if ((await health(s.url)).ok) return { started: false, detail: `${s.title} zaten calisiyor` };
  const r = resolveServer(id);
  if (!r || !serverReady(r, s)) {
    throw new Error(`${s.title} kurulu degil (${s.folder} klasoru bulunamadi). Kurulum sihirbazi > Ses araclari.`);
  }
  if (!r.modelsReady) throw new Error(`${s.title}: ses modelleri henuz inmedi. Kurulum sihirbazi > Ses modelleri.`);
  const bat = path.join(r.dir, s.bat);
  if (r.component || desktopMode() || !fs.existsSync(bat)) {
    if (!fs.existsSync(r.python)) throw new Error(`${s.title}: python bulunamadi (${r.python})`);
    startHidden(s, r);
    return { started: true, detail: `${s.title} aciliyor; model yuklenmesi 1-2 dakika surer` };
  }
  const child = spawn("cmd.exe", ["/c", "start", `"${s.title}"`, "/min", "cmd", "/c", `"${bat}"`], {
    cwd: r.dir,
    detached: true,
    stdio: "ignore",
    windowsVerbatimArguments: true,
  });
  child.unref();
  return { started: true, detail: `${s.title} aciliyor; model yuklenmesi 1-2 dakika surer` };
}

// ---------------------------------------------------------------------------------------------
// Sistem sayfasi: ayrintili saglik, yeniden baslatma
// ---------------------------------------------------------------------------------------------

export function voiceServerDef(id: VoiceServerId): { id: VoiceServerId; title: string; folder: string; bat: string; url: string; port: number } {
  const s = SERVERS[id];
  return { ...s, port: Number(new URL(s.url).port) };
}


export type RestartPhase = "stopping" | "waiting" | "starting" | "done" | "failed";

export interface RestartState {
  phase: RestartPhase;
  message: string;
  startedAt: number;
  finishedAt?: number;
}

const restartStates: Map<VoiceServerId, RestartState> = ((globalThis as unknown as { __voiceRestarts?: Map<VoiceServerId, RestartState> })
  .__voiceRestarts ??= new Map());

export function voiceServerRestartStates(): Partial<Record<VoiceServerId, RestartState>> {
  return Object.fromEntries(restartStates.entries());
}

/** Portu dinleyen surecler (Get-NetTCPConnection). Windows disi / okunamazsa bos. */
export async function listeningProcesses(port: number): Promise<Array<{ pid: number; name: string }>> {
  const out = await runPowerShell(
    `$p = Get-NetTCPConnection -LocalPort ${Math.trunc(port)} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; ` +
      `@($p | ForEach-Object { $g = Get-Process -Id $_ -ErrorAction SilentlyContinue; [pscustomobject]@{ pid = [int]$_; name = [string]$g.ProcessName } }) | ConvertTo-Json -Compress`,
    6000
  );
  if (!out || !out.trim()) return [];
  try {
    const parsed = JSON.parse(out.trim()) as unknown;
    const list = (Array.isArray(parsed) ? parsed : [parsed]) as Array<{ pid?: number; name?: string }>;
    return list.filter((p) => Number.isInteger(p.pid) && (p.pid ?? 0) > 0).map((p) => ({ pid: p.pid!, name: p.name ?? "" }));
  } catch {
    return [];
  }
}

/** Sunucu betigini calistiran python sureci var mi (model yuklenirken port henuz acik olmayabilir). */
async function serverScriptRunning(id: VoiceServerId): Promise<boolean> {
  const script = id === "seedvc" ? "tufanbeyli_seedvc_server" : "tufanbeyli_tts_server";
  const out = await runPowerShell(
    `@(Get-CimInstance Win32_Process -Filter "Name like 'python%'" | Where-Object { $_.CommandLine -match '${script}' }).Count`,
    6000
  );
  return Number(out?.trim() ?? 0) > 0;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(check: () => Promise<boolean>, timeoutMs: number, everyMs = 2000): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await check()) return true;
    await sleep(everyMs);
  }
  return false;
}

/**
 * Yeniden baslat: yalniz o portu dinleyen python surecini oldurur, sonra yeniden acar.
 * seedvc-sunucu.bat python'u ~5 sn sonra kendisi yeniden aciyor: once saglik beklenir (60 sn),
 * gelmezse ve betik sureci de yoksa start cagrilir (iki sunucu olmasin). Is arka planda yurur;
 * durum voiceServerRestartStates() ile okunur.
 */
export async function restartVoiceServer(id: VoiceServerId): Promise<{ started: boolean; detail: string }> {
  if (process.platform !== "win32") throw new Error("Yeniden baslatma yalniz Windows'ta destekleniyor");
  const current = restartStates.get(id);
  if (current && !current.finishedAt) return { started: false, detail: `${SERVERS[id].title} zaten yeniden baslatiliyor` };
  const state: RestartState = { phase: "stopping", message: "Sunucu kapatiliyor", startedAt: Date.now() };
  restartStates.set(id, state);
  void runRestart(id, state).catch((err) => {
    state.phase = "failed";
    state.message = err instanceof Error ? err.message : String(err);
    state.finishedAt = Date.now();
  });
  return { started: true, detail: `${SERVERS[id].title} yeniden baslatiliyor` };
}

async function runRestart(id: VoiceServerId, state: RestartState): Promise<void> {
  const s = voiceServerDef(id);
  const resolved = resolveServer(id);
  if (!resolved || !serverReady(resolved, SERVERS[id])) throw new Error(`${s.title} kurulu degil (${s.folder} klasoru bulunamadi)`);
  const bat = path.join(resolved.dir, s.bat);
  // Masaustu uygulamasi kendi actigi sunucuyu 5 sn sonra yeniden acar (.bat dongusu gibi); panelin actigini acmaz,
  // o durumda bekleme bitince betik sureci olmadigi icin asagida start cagrilir.
  const loops = desktopMode() || (!resolved.component && fs.existsSync(bat) && batRestartsItself(fs.readFileSync(bat, "utf8")));
  const finish = (phase: RestartPhase, message: string) => {
    state.phase = phase;
    state.message = message;
    state.finishedAt = Date.now();
  };
  const up = async () => (await health(s.url)).ok;

  const procs = await listeningProcesses(s.port);
  const foreign = procs.filter((p) => !/^python/i.test(p.name));
  if (foreign.length) throw new Error(`${s.port} portunu python olmayan bir surec tutuyor (${foreign.map((p) => `${p.name} ${p.pid}`).join(", ")}); dokunulmadi`);

  if (procs.length) {
    for (const p of procs) {
      await new Promise<void>((resolve) => {
        execFile("taskkill.exe", ["/PID", String(p.pid), "/F"], { windowsHide: true, timeout: 8000 }, () => resolve());
      });
    }
    // Port serbest kalsin
    await waitFor(async () => (await listeningProcesses(s.port)).length === 0, 10_000, 1000);
  }

  if (loops && procs.length) {
    state.phase = "waiting";
    state.message = "Betik sunucuyu kendisi yeniden aciyor; model yukleniyor";
    if (await waitFor(up, 60_000)) return finish("done", "Sunucu yeniden acildi");
    // Model yuklemesi uzun surebilir: betigin python'u hala varsa ikinci sunucu acma.
    if (await serverScriptRunning(id)) {
      if (await waitFor(up, 120_000)) return finish("done", "Sunucu yeniden acildi");
      return finish("failed", "Sunucu sureci var ama 3 dakikada yanit vermedi; pencereye bakin");
    }
  }

  if (!procs.length) {
    // Port kapali ama sunucu sureci model yukluyor olabilir (ya da dongulu betik 5 sn bekliyor): ikinci kopya acma.
    const alive = await waitFor(async () => (await up()) || (await serverScriptRunning(id)), loops ? 12_000 : 1, 3000);
    if (alive) {
      state.phase = "waiting";
      state.message = "Sunucu sureci zaten var; acilmasi bekleniyor";
      if (await waitFor(up, 180_000)) return finish("done", "Sunucu acik");
      return finish("failed", "Sunucu sureci var ama 3 dakikada yanit vermedi; pencereye bakin");
    }
  }

  state.phase = "starting";
  state.message = "Sunucu baslatiliyor; model yuklenmesi 1-2 dakika surer";
  if (!(await up())) await startVoiceServer(id);
  if (await waitFor(up, 180_000)) return finish("done", "Sunucu acildi");
  finish("failed", "Sunucu 3 dakikada acilmadi; pencereye ya da kayda bakin");
}
