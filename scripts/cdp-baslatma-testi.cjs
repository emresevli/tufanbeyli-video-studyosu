// Bağımsız Chrome başlatma komutu testi (boşluklu profil yolu, panelin süreç ağacı dışında mı?)
const { spawnSync, execSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const exe = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const prof = path.join(os.tmpdir(), "cdp test profil " + Date.now());
fs.mkdirSync(prof, { recursive: true });
const PORT = 9445;
const args = [`--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "about:blank"];
const q = (s) => `'${(s.includes(" ") ? `"${s}"` : s).replace(/'/g, "''")}'`;
const cmd = `Start-Process -FilePath '${exe}' -ArgumentList @(${args.map(q).join(",")})`;
console.log(cmd);
const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { encoding: "utf8", windowsHide: true });
console.log("status", r.status, "stderr", (r.stderr || "").slice(0, 400));
(async () => {
  let ok = false;
  for (let i = 0; i < 40 && !ok; i++) {
    ok = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((x) => x.ok).catch(() => false);
    if (!ok) await new Promise((res) => setTimeout(res, 500));
  }
  console.log("port acik:", ok);
  const out = execSync(`powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name='chrome.exe'\\" | ? { $_.CommandLine -match 'cdp test profil' -and $_.CommandLine -notmatch '--type=' } | % { \\"$($_.ProcessId) parent=$($_.ParentProcessId)\\" }"`).toString().trim();
  console.log("chrome:", out, "| node PID:", process.pid);
  for (const line of out.split(/\r?\n/)) {
    const pid = line.split(" ")[0];
    if (pid) execSync(`taskkill /PID ${pid} /T /F`);
  }
})();
