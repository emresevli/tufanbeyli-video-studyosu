import { spawn, type ChildProcess } from "node:child_process";

/**
 * Uyku engeli (24.10.2026, optimizasyon 3): planlı Instagram/TikTok gönderimi yaklaşırken bilgisayar uykuya geçerse gönderim kaçar.
 * Windows SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) çağıran küçük, gizli bir PowerShell süreci açık kaldığı sürece
 * sistem uyumaz (ekran kapanabilir). Gerek kalmayınca süreç kapatılır. `powercfg /requests` altında görünür.
 */

let proc: ChildProcess | null = null;

const SCRIPT =
  "Add-Type -Name U -Namespace TVS -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);';" +
  "[TVS.U]::SetThreadExecutionState(0x80000001) | Out-Null; while ($true) { Start-Sleep -Seconds 50; [TVS.U]::SetThreadExecutionState(0x80000001) | Out-Null }";

export function setKeepAwake(on: boolean): void {
  if (process.platform !== "win32") return;
  if (on && !proc) {
    try {
      proc = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", SCRIPT], { windowsHide: true, stdio: "ignore" });
      proc.on("exit", () => (proc = null));
      proc.unref();
    } catch {
      proc = null;
    }
  } else if (!on && proc) {
    try {
      proc.kill();
    } catch {
      /* kapanmışsa sorun değil */
    }
    proc = null;
  }
}

export function keepAwakeActive(): boolean {
  return Boolean(proc);
}
