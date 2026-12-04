#!/usr/bin/env node
// Video gelen kutusu: data/video-gelen (ya da VIDEO_GELEN_DIR) klasörüne bırakılan her video panelin kütüphanesine
// (projects/_kutuphane/videolar) taşınır. İsterseniz Görev Zamanlayıcı ile de çağırabilirsiniz;
// panelin Video Kütüphanesi sayfası da her açılışta çağırır. Çıktı: tek satır JSON.
//   node scripts/video-gelen.cjs [--gelen <klasör>]
const fs = require("fs");
const path = require("path");

const KOK = path.resolve(__dirname, "..");
const KUTUPHANE = path.join(KOK, "projects", "_kutuphane", "videolar");
const i = process.argv.indexOf("--gelen");
const GELEN = i > 0 ? process.argv[i + 1] : process.env.VIDEO_GELEN_DIR || path.join(KOK, "data", "video-gelen");
const UZANTI = new Set([".mp4", ".mov", ".webm", ".mkv", ".m4v"]);
// Kopyalanmakta olan dosyayı yarım almamak için son değişikliğinden bu kadar süre geçmiş olmalı.
const DURGUN_MS = 15000;

function bosAd(hedef) {
  if (!fs.existsSync(hedef)) return hedef;
  const ext = path.extname(hedef);
  const kok = hedef.slice(0, -ext.length);
  for (let n = 2; ; n++) if (!fs.existsSync(`${kok}-${n}${ext}`)) return `${kok}-${n}${ext}`;
}

function tasi(kaynak, hedef) {
  try { fs.renameSync(kaynak, hedef); }
  catch (e) {
    if (e.code !== "EXDEV") throw e;
    fs.copyFileSync(kaynak, hedef);
    fs.unlinkSync(kaynak);
  }
}

fs.mkdirSync(GELEN, { recursive: true });
fs.mkdirSync(KUTUPHANE, { recursive: true });
const tasinan = [];
const hata = [];
for (const ad of fs.readdirSync(GELEN)) {
  const kaynak = path.join(GELEN, ad);
  if (!UZANTI.has(path.extname(ad).toLowerCase())) continue;
  let st; try { st = fs.statSync(kaynak); } catch { continue; }
  if (!st.isFile() || Date.now() - st.mtimeMs < DURGUN_MS) continue;
  const hedef = bosAd(path.join(KUTUPHANE, ad));
  try { tasi(kaynak, hedef); tasinan.push(path.basename(hedef)); }
  catch (e) { hata.push(`${ad}: ${e.code || e.message}`); } // dosya hâlâ açıksa (EBUSY) sonraki turda
}
if (tasinan.length || hata.length) {
  fs.mkdirSync(path.join(KOK, "logs"), { recursive: true });
  fs.appendFileSync(path.join(KOK, "logs", "video-gelen.log"), `${new Date().toISOString()} taşınan=${JSON.stringify(tasinan)} hata=${JSON.stringify(hata)}\n`);
}
console.log(JSON.stringify({ gelen: GELEN, tasinan, hata }));
