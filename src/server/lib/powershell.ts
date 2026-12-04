import { execFile } from "node:child_process";

/**
 * Kisa PowerShell komutu (yalniz Windows). Cikti UTF-8'e zorlanir (Turkce yerel ayar).
 * Hata / zaman asimi / Windows disi → null; asla firlatmaz.
 */
export function runPowerShell(script: string, timeoutMs = 5000): Promise<string | null> {
  if (process.platform !== "win32") return Promise.resolve(null);
  const command = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference='SilentlyContinue'; ${script}`;
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
      { timeout: timeoutMs, windowsHide: true, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => resolve(err ? null : String(stdout))
    );
  });
}

/** Kisa harici komut; hata/zaman asimi → null (stdout), ENOENT ayrica bildirilir. */
export function runCommand(
  file: string,
  args: string[],
  timeoutMs = 3000
): Promise<{ stdout: string | null; missing: boolean }> {
  return new Promise((resolve) => {
    try {
      execFile(file, args, { timeout: timeoutMs, windowsHide: true, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
        if (err) {
          const code = (err as NodeJS.ErrnoException).code;
          resolve({ stdout: null, missing: code === "ENOENT" });
        } else resolve({ stdout: String(stdout), missing: false });
      });
    } catch {
      resolve({ stdout: null, missing: true });
    }
  });
}
