/**
 * Guvenli derleme (Emre, 23.10.2026: "panel kafayı yedi, yazılar büyük büyük"). Sebep: panel derlenirken uygulama acilinca yarim .next ile
 * calisiyordu (CSS yok, manifest yok). Bu betik:
 *   1. Yeni surumu .next-yeni klasorune derler (calisan panelin .next'ine dokunmaz; panel derleme boyunca acik kalir).
 *   2. Basarisizsa hicbir sey degismez.
 *   3. Basariliysa: Flow'u kapatir, 3333'u dinleyen uygulamayi durdurur, .next → .next-eski, .next-yeni → .next (saniyeler), uygulamayi
 *      Gorev Zamanlayici ile yeniden acar (Claude kabugunun MSIX sanallastirmasina takilmamak icin).
 * Kullanim: node scripts/guvenli-derle.cjs [--acma]   (--acma: derle + yer degistir, uygulamayi acma)
 * Uretim (ses/render) suruyorsa yer degistirmeden once biter diye bekler (en cok 30 dk).
 */
const { spawnSync, execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");

const root = path.join(__dirname, "..");
const NEW = ".next-yeni";
const log = (m) => console.log(`[guvenli-derle ${new Date().toTimeString().slice(0, 8)}] ${m}`);

function api(method, url) {
  const key = fs.existsSync(path.join(root, "data", "yerel-anahtar")) ? fs.readFileSync(path.join(root, "data", "yerel-anahtar"), "utf8").trim() : "";
  return new Promise((resolve) => {
    const req = http.request(`http://127.0.0.1:3333${url}`, { method, headers: { "x-panel-key": key, Origin: "http://localhost:3333" }, timeout: 15000 }, (res) => {
      let s = "";
      res.on("data", (d) => (s += d));
      res.on("end", () => resolve({ status: res.statusCode, body: s }));
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => req.destroy());
    req.end();
  });
}

/** Klasordeki .js/.json dosyalarinda ".next-yeni" → ".next" (cache haric). Duzeltilen dosya sayisi. */
function fixDistDir(dir) {
  let n = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== "cache") walk(p);
        continue;
      }
      if (!/\.(js|json|mjs|cjs)$/.test(e.name)) continue;
      const s = fs.readFileSync(p, "utf8");
      if (!s.includes(NEW)) continue;
      fs.writeFileSync(p, s.split(NEW).join(".next"), "utf8");
      n++;
    }
  };
  walk(dir);
  return n;
}

function ps(cmd) {
  return spawnSync("powershell", ["-NoProfile", "-Command", cmd], { encoding: "utf8" }).stdout.trim();
}

async function busyJobs() {
  // Calisan uzun form isi var mi (ses/render)? Panel kaydi (/api/longform/jobs) + guvence: calisan ffmpeg (eski surum panelde uc nokta yok)
  const ffmpeg = ps("(Get-Process ffmpeg -ErrorAction SilentlyContinue | Measure-Object).Count");
  if (Number(ffmpeg) > 0) return Number(ffmpeg);
  const r = await api("GET", "/api/longform/jobs");
  if (!r || r.status !== 200) return 0;
  try {
    const j = JSON.parse(r.body);
    return (j.data || []).length;
  } catch {
    return 0;
  }
}

(async () => {
  fs.rmSync(path.join(root, NEW), { recursive: true, force: true });
  // Onbellegi kopyala: derleme hizli kalsin
  if (fs.existsSync(path.join(root, ".next", "cache"))) fs.cpSync(path.join(root, ".next", "cache"), path.join(root, NEW, "cache"), { recursive: true });
  log("Derleniyor (.next-yeni) — panel açık kalabilir");
  const b = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["next", "build"], {
    cwd: root,
    stdio: "inherit",
    shell: true,
    // 25.10.2026: ses sunucuları + laboratuvar açıkken varsayılan yığın yetmedi (node::OnFatalError) → 6 GB
    env: { ...process.env, TUFANBEYLI_DIST_DIR: NEW, NODE_OPTIONS: process.env.NODE_OPTIONS || "--max-old-space-size=6144" },
  });
  if (b.status !== 0 || !fs.existsSync(path.join(root, NEW, "BUILD_ID"))) {
    log("DERLEME BAŞARISIZ — çalışan panele dokunulmadı.");
    process.exit(1);
  }
  // Rota modulleri distDir'i gomuyor (distDir:".next-yeni"); yer degistirince ".next" olsun
  const fixed = fixDistDir(path.join(root, NEW));
  log(`${fixed} dosyada derleme klasörü adı .next olarak düzeltildi`);
  let busy = 0;
  for (let i = 0; i < 60; i++) {
    busy = await busyJobs();
    if (!busy) break;
    if (i === 0) log(`${busy} üretim işi sürüyor; bitmesi bekleniyor…`);
    await new Promise((r) => setTimeout(r, 30000));
  }
  if (busy) {
    log("Üretim 30 dk'da bitmedi: yeni sürüm .next-yeni'de hazır bekliyor, panele dokunulmadı. Üretim bitince betiği yeniden çalıştırın.");
    process.exit(2);
  }
  await api("POST", "/api/flow/close");
  // 17.11: panel gizli (arka-plan/sunucular.cjs) çalışıyorsa üst süreç yok → dinleyen süreç durdurulur; masaüstü uygulamasıysa üst süreci
  const appPid = ps("$p=(Get-NetTCPConnection -LocalPort 3333 -State Listen -ErrorAction SilentlyContinue | Select -First 1).OwningProcess; if ($p) { $u=(Get-CimInstance Win32_Process -Filter \"ProcessId=$p\").ParentProcessId; $a=Get-Process -Id $u -ErrorAction SilentlyContinue; if ($a -and $a.ProcessName -like 'Tufanbeyli*') { $u } else { $p } }");
  if (appPid) {
    log(`Uygulama durduruluyor (PID ${appPid})`);
    spawnSync("taskkill", ["/PID", appPid, "/T", "/F"]);
    await new Promise((r) => setTimeout(r, 3000));
  }
  const old = path.join(root, ".next-eski");
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(path.join(root, ".next"))) fs.renameSync(path.join(root, ".next"), old);
  fs.renameSync(path.join(root, NEW), path.join(root, ".next"));
  log("Yeni sürüm yerine kondu (.next-eski = önceki sürüm)");
  if (process.argv.includes("--acma")) return;
  // 17.11 Emre: masaüstü uygulaması kullanılmıyor → panel gizli açılır
  {
    spawn(process.execPath, [path.join(root, "scripts", "arka-plan", "sunucular.cjs"), "panel"], { cwd: root, detached: true, stdio: "ignore", windowsHide: true }).unref();
    log("Panel gizli başlatılıyor (arka-plan/sunucular.cjs)");
  }
  for (let i = 0; i < 60; i++) {
    const r = await api("GET", "/giris");
    if (r && r.status === 200) {
      log("Panel açıldı.");
      return;
    }
    await new Promise((r2) => setTimeout(r2, 3000));
  }
  log("UYARI: panel 3 dk içinde açılmadı; data/logs/panel-*.log'a bakın.");
})();
