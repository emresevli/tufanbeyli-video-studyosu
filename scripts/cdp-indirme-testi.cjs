// Bağımsız Chrome + CDP: indirme olayı çalışıyor mu? (24.10.2026, Flow Chrome'unu panelden ayırma öncesi test)
// node scripts/cdp-indirme-testi.cjs
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"].find((p) => fs.existsSync(p));
const PORT = 9444;
const prof = fs.mkdtempSync(path.join(os.tmpdir(), "cdp-test-"));
(async () => {
  const child = spawn(CHROME, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "about:blank"], { detached: true, stdio: "ignore" });
  child.unref();
  let browser;
  for (let i = 0; i < 40; i++) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 2000 });
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  if (!browser) throw new Error("bağlanılamadı");
  const ctx = browser.contexts()[0];
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.setContent(`<a id="d" download="deneme.txt" href="data:text/plain,merhaba">indir</a>`);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.click("#d")]);
  const out = path.join(prof, "kaydedilen.txt");
  await dl.saveAs(out);
  console.log("İNDİRME OK:", fs.readFileSync(out, "utf8"));
  await browser.close(); // CDP bağlantısı: yalnız ayrılır
  await new Promise((r) => setTimeout(r, 1000));
  // Chrome hâlâ açık mı?
  const alive = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.ok).catch(() => false);
  console.log("browser.close() sonrası Chrome açık:", alive);
  process.kill(child.pid);
})().catch((e) => {
  console.error("HATA", e.message);
  process.exit(1);
});
