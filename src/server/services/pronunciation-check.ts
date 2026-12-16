import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { desktopComponentJson } from "@/server/lib/desktop-components";

/**
 * Turkce telaffuz denetimi, sunucu kismi (Emre, 23.10.2026). faster-whisper "small" (CPU) ayri bir Python ortaminda:
 * %USERPROFILE%\whisper-denetim\.venv + denetim.py (ya da TUFANBEYLI_WHISPER_DIR). Ortam yoksa denetim sessizce atlanir.
 * Karsilastirma kurallari lib/pronunciation-check.ts; ses hattina baglanti voicestudio.ts (vs.pronunciationCheck).
 */

export function whisperTool(): { python: string; script: string; env?: NodeJS.ProcessEnv } | null {
  // Masaüstü kurulumu (24.10.2026): whisper bileşeni → TUFANBEYLI_WHISPER = {python, script, katman}
  const fromComponent = componentWhisper(desktopComponentJson("whisper", "TUFANBEYLI_WHISPER"));
  if (fromComponent) return fromComponent;
  const dir = process.env.TUFANBEYLI_WHISPER_DIR || path.join(os.homedir(), "whisper-denetim");
  const python = path.join(dir, ".venv", "Scripts", "python.exe");
  const script = path.join(dir, "denetim.py");
  return fs.existsSync(python) && fs.existsSync(script) ? { python, script } : null;
}

function componentWhisper(raw: string | undefined): { python: string; script: string; env: NodeJS.ProcessEnv } | null {
  if (!raw) return null;
  try {
    const w = JSON.parse(raw) as { python?: string; script?: string; katman?: string };
    if (!w.python || !w.script || !w.katman || !fs.existsSync(w.python) || !fs.existsSync(w.script)) return null;
    return { python: w.python, script: w.script, env: { ...process.env, PYTHONPATH: w.katman, PYTHONNOUSERSITE: "1" } };
  } catch {
    return null;
  }
}

/** Ses dosyalarini Turkce yaziya doker (tek Python sureci, model bir kez yuklenir). id → duyulan metin. */
export async function transcribeFiles(items: Array<{ id: string; wav: string }>, workDir: string, signal?: AbortSignal): Promise<Map<string, string>> {
  const tool = whisperTool();
  const out = new Map<string, string>();
  if (!tool || !items.length) return out;
  fs.mkdirSync(workDir, { recursive: true });
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const input = path.join(workDir, `whisper-girdi-${stamp}.json`);
  const output = path.join(workDir, `whisper-cikti-${stamp}.json`);
  fs.writeFileSync(input, JSON.stringify(items), "utf8");
  try {
    await new Promise<void>((resolve, reject) => {
      const child = execFile(tool.python, [tool.script, input, output], { windowsHide: true, timeout: 60 * 60_000, maxBuffer: 16 * 1024 * 1024, env: tool.env }, (err) =>
        err ? reject(err) : resolve()
      );
      signal?.addEventListener("abort", () => child.kill(), { once: true });
    });
    const rows = JSON.parse(fs.readFileSync(output, "utf8")) as Array<{ id: string; heard?: string }>;
    for (const r of rows) if (typeof r.heard === "string") out.set(r.id, r.heard);
  } finally {
    fs.rmSync(input, { force: true });
    fs.rmSync(output, { force: true });
  }
  return out;
}
