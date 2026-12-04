#!/usr/bin/env node
/**
 * Tufanbeyli Video Stüdyosu ikon seti (v5, 24.10.2026: indigo → camgöbeği karo, altın parmaklı pati, ayasında oynat üçgeni;
 * açılış penceresinde Çakır Tufanbeyli brand/cakir/cakir-yuz.svg).
 *   Kaynak : brand/app-logo/studyo/mark.svg (48 px ve üstü), mark-small.svg (20-40 px), mark-tiny.svg (16 px)
 *   Çıktı  : brand/app-logo/studyo/png/mark-<boy>.png (16 … 1024), tufanbeyli-studyo.ico (16-256), tray.ico,
 *            splash.png (açılış penceresi, 2x), masaustu/varliklar/{uygulama.ico,tepsi.ico,splash.png},
 *            src/app/{favicon.ico,icon.svg,apple-icon.png}
 *   Ayrıca : node scripts/logo-seti-olustur.cjs --kontak <klasör>  → tüm boyutların kontak sayfası (kontak.png)
 * Çizim: node_modules'taki Playwright Chromium'u (indirme yok); küçültme/ham piksel: sharp.
 * Çalıştır: node scripts/logo-seti-olustur.cjs
 */
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const src = path.join(root, "brand", "app-logo", "studyo");
const pngDir = path.join(src, "png");
const launcherDir = path.join(root, "masaustu", "varliklar");
const appDir = path.join(root, "src", "app");

const svg = {
  mark: fs.readFileSync(path.join(src, "mark.svg"), "utf8"),
  small: fs.readFileSync(path.join(src, "mark-small.svg"), "utf8"),
  tiny: fs.readFileSync(path.join(src, "mark-tiny.svg"), "utf8"),
};
const cakirFace = fs.readFileSync(path.join(root, "brand", "cakir", "cakir-yuz.svg"), "utf8").replace(/width="512" height="512"/, "width=\"64\" height=\"64\"");
const variantFor = (size) => (size <= 16 ? "tiny" : size <= 40 ? "small" : "mark");

async function launch() {
  try {
    return await chromium.launch();
  } catch {
    return chromium.launch({ channel: "chrome" }); // paketli Chromium yoksa sistem Chrome'u
  }
}

async function renderSvg(page, text, size) {
  const sized = text.replace(/width="512" height="512"/, `width="${size}" height="${size}"`);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${sized}</body></html>`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

/** ICO: 64 px ve altı 32 bit DIB (eski .NET/GDI uyumu), 128/256 PNG. */
async function buildIco(entries) {
  const blobs = [];
  for (const { size, png } of entries) {
    if (size > 64) {
      blobs.push({ size, data: png });
      continue;
    }
    const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const header = Buffer.alloc(40);
    header.writeUInt32LE(40, 0);
    header.writeInt32LE(size, 4);
    header.writeInt32LE(size * 2, 8); // XOR + AND
    header.writeUInt16LE(1, 12);
    header.writeUInt16LE(32, 14);
    header.writeUInt32LE(0, 16);
    const xor = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const s = ((size - 1 - y) * size + x) * 4; // alttan üste
        const d = (y * size + x) * 4;
        xor[d] = data[s + 2];
        xor[d + 1] = data[s + 1];
        xor[d + 2] = data[s];
        xor[d + 3] = data[s + 3];
      }
    }
    const rowBytes = Math.ceil(size / 32) * 4;
    const and = Buffer.alloc(rowBytes * size); // saydamlık alfa kanalında; maske boş
    blobs.push({ size, data: Buffer.concat([header, xor, and]) });
  }
  const head = Buffer.alloc(6 + blobs.length * 16);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(blobs.length, 4);
  let offset = head.length;
  blobs.forEach((b, i) => {
    const o = 6 + i * 16;
    head.writeUInt8(b.size >= 256 ? 0 : b.size, o);
    head.writeUInt8(b.size >= 256 ? 0 : b.size, o + 1);
    head.writeUInt8(0, o + 2);
    head.writeUInt8(0, o + 3);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(b.data.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += b.data.length;
  });
  return Buffer.concat([head, ...blobs.map((b) => b.data)]);
}

const SPLASH_HTML = (markDataUrl) => `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;width:520px;height:300px;overflow:hidden}
  body{font-family:"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;color:#fff;
    background:radial-gradient(120% 140% at 0% 0%,#26262b 0%,#18181b 45%,#0f1012 75%),#0f1012;position:relative}
  .glow{position:absolute;right:-90px;bottom:-120px;width:380px;height:380px;border-radius:50%;
    background:radial-gradient(circle,#14b8a644 0%,#14b8a600 70%)}
  .bar{position:absolute;left:0;right:0;bottom:0;height:4px;background:linear-gradient(90deg,#0f766e,#14b8a6)}
  .row{position:absolute;left:44px;top:70px;display:flex;align-items:center;gap:26px}
  img{width:112px;height:112px;filter:drop-shadow(0 10px 24px #0008)}
  .t1{font-size:40px;font-weight:700;letter-spacing:-.5px;line-height:1}
  .t2{font-size:23px;font-weight:400;color:#99f6e4;margin-top:8px;letter-spacing:.3px}
  .t3{font-size:12px;color:#94a3b8;margin-top:14px;letter-spacing:1.6px;text-transform:uppercase}
  .cakir{position:absolute;right:26px;bottom:16px;display:flex;align-items:center;gap:10px;font-size:11.5px;color:#cbd5e1}
  .cakir svg{width:44px;height:44px;filter:drop-shadow(0 4px 10px #0007)}
</style></head><body><div class="glow"></div>
  <div class="row"><img src="${markDataUrl}"><div><div class="t1">Tufanbeyli</div><div class="t2">Video Stüdyosu</div>
  <div class="t3">Anlatı · Ses · Montaj · YouTube</div></div></div><div class="cakir"><span>Çakır kontrol ediyor…</span>${cakirFace}</div><div class="bar"></div></body></html>`;

async function main() {
  const kontakIdx = process.argv.indexOf("--kontak");
  fs.mkdirSync(pngDir, { recursive: true });
  fs.mkdirSync(launcherDir, { recursive: true });
  const browser = await launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const out = {};
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 180, 256, 512, 1024];
  for (const size of sizes) {
    out[size] = await renderSvg(page, svg[variantFor(size)], size);
    if (![20, 40, 180].includes(size)) fs.writeFileSync(path.join(pngDir, `mark-${size}.png`), out[size]);
  }

  const appIco = await buildIco([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: out[size] })));
  const trayIco = await buildIco([16, 20, 24, 32, 40, 48].map((size) => ({ size, png: out[size] })));
  fs.writeFileSync(path.join(src, "tufanbeyli-studyo.ico"), appIco);
  fs.writeFileSync(path.join(src, "tray.ico"), trayIco);

  // Açılış görseli (520x300, 2x çizilir)
  const splashPage = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 520, height: 300 } });
  await splashPage.setContent(SPLASH_HTML("data:image/png;base64," + out[256].toString("base64")));
  await splashPage.waitForTimeout(150);
  const splash = await splashPage.screenshot({ clip: { x: 0, y: 0, width: 520, height: 300 } });
  fs.writeFileSync(path.join(src, "splash.png"), splash);

  fs.copyFileSync(path.join(src, "tufanbeyli-studyo.ico"), path.join(launcherDir, "uygulama.ico"));
  fs.copyFileSync(path.join(src, "tray.ico"), path.join(launcherDir, "tepsi.ico"));
  fs.copyFileSync(path.join(src, "splash.png"), path.join(launcherDir, "splash.png"));
  fs.writeFileSync(path.join(launcherDir, "mark-256.png"), out[256]); // açılış penceresi (masaustu/src/ui/acilis.html)
  fs.writeFileSync(path.join(launcherDir, "icon.png"), out[512]); // electron-builder yedek simgesi

  // Panel ikonları (Next.js app/ dosya kuralı)
  fs.writeFileSync(path.join(appDir, "favicon.ico"), await buildIco([16, 24, 32, 48, 64, 256].map((size) => ({ size, png: out[size] }))));
  fs.writeFileSync(path.join(appDir, "icon.svg"), svg.small.replace(/<!--[\s\S]*?-->\s*/g, ""));
  fs.writeFileSync(path.join(appDir, "apple-icon.png"), out[180]);

  if (kontakIdx > 0 && process.argv[kontakIdx + 1]) {
    const dir = path.resolve(process.argv[kontakIdx + 1]);
    fs.mkdirSync(dir, { recursive: true });
    const cell = (size, bg) =>
      `<figure style="margin:0;text-align:center"><div style="display:flex;align-items:center;justify-content:center;width:${Math.max(size, 40) + 16}px;height:${Math.max(size, 40) + 16}px;background:${bg};border-radius:8px">` +
      `<img src="data:image/png;base64,${out[size].toString("base64")}" width="${size}" height="${size}" style="image-rendering:pixelated"></div>` +
      `<figcaption style="font:12px Segoe UI;color:#64748b;margin-top:4px">${size} px · ${variantFor(size)}</figcaption></figure>`;
    const small = [16, 20, 24, 32, 40, 48, 64, 128, 256];
    const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:Segoe UI;width:1360px">
      <h2 style="margin:0 0 12px;color:#0f172a">Tufanbeyli Video Stüdyosu · ikon seti</h2>
      <div style="display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap">${small.map((s) => cell(s, "#ffffff")).join("")}</div>
      <div style="display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap;margin-top:14px;padding:12px;background:#0f172a;border-radius:10px">${small.map((s) => cell(s, "#1e293b")).join("")}</div>
      <div style="display:flex;gap:24px;align-items:flex-start;margin-top:18px">
        <figure style="margin:0"><img src="data:image/png;base64,${out[512].toString("base64")}" width="300" height="300"><figcaption style="font:12px Segoe UI;color:#64748b">512 / 1024 (küçültülmüş)</figcaption></figure>
        <figure style="margin:0"><img src="data:image/png;base64,${splash.toString("base64")}" width="520" height="300" style="border-radius:8px"><figcaption style="font:12px Segoe UI;color:#64748b">splash.png (520x300 @2x)</figcaption></figure>
        <figure style="margin:0;padding:10px;background:#202020;border-radius:8px"><div style="display:flex;gap:10px;align-items:center;color:#fff;font:12px Segoe UI">
          <img src="data:image/png;base64,${out[16].toString("base64")}" width="16" height="16"> 16 px tepsi
          <img src="data:image/png;base64,${out[24].toString("base64")}" width="24" height="24"> 24 px (125-150%)</div>
          <figcaption style="font:12px Segoe UI;color:#94a3b8;margin-top:6px">koyu görev çubuğu</figcaption></figure>
      </div></body></html>`;
    const cp = await browser.newPage({ deviceScaleFactor: 1, viewport: { width: 1408, height: 900 } });
    await cp.setContent(html);
    await cp.screenshot({ path: path.join(dir, "kontak.png"), fullPage: true });
    console.log("Kontak sayfası:", path.join(dir, "kontak.png"));
  }
  await browser.close();
  console.log("İkon seti hazır:", path.relative(root, src), "+ masaustu/varliklar + src/app ikonları");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
