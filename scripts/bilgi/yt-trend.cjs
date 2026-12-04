// Bilgi çekme: YouTube'da son günlerde en çok izlenen videolar (Türkçe ya da İngilizce aramalar).
// YouTube API kotası HARCAMAZ; yt-dlp ile arama sayfasını tarayıcı açmadan okur (yt-dlp PATH'te olmalı ya da YTDLP ortam değişkeni).
//
//   node scripts/bilgi/yt-trend.cjs --sorgu "galatasaray,süper lig" [--dil tr|en] [--adet 20]
//
// Çıktı: data/bilgi/yt-trend-<dil>-<tarih>.json + konsolda en çok izlenenler.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const KOK = path.resolve(__dirname, "../..");
const arg = (ad, vars) => { const i = process.argv.indexOf(ad); return i > 0 ? process.argv[i + 1] : vars; };
const DIL = arg("--dil", "tr");
const ADET = Number(arg("--adet", 20));
const ORNEK = { tr: ["gündem", "süper lig", "transfer"], en: ["football news", "premier league", "trailer"] };
const SORGULAR = (arg("--sorgu", "") || "").split(",").map((s) => s.trim()).filter(Boolean);
const sorgular = SORGULAR.length ? SORGULAR : ORNEK[DIL] || ORNEK.tr;
const YTDLP = process.env.YTDLP || "yt-dlp";
const DILPARAM = DIL === "en" ? "&hl=en&gl=US" : "&hl=tr&gl=TR";

const videolar = new Map();
for (const q of sorgular) {
  // sp=CAMSAggD: bu hafta yüklenenler, izlenmeye göre sıralı
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=CAMSAggD${DILPARAM}`;
  const r = spawnSync(YTDLP, ["--flat-playlist", "-J", "--playlist-end", String(ADET), url], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
  if (r.error) { console.error(`yt-dlp çalışmadı (${r.error.code || r.error.message}). yt-dlp kurulu mu? (winget install yt-dlp)`); process.exit(1); }
  if (r.status !== 0) { console.error(`"${q}": yt-dlp hata ${r.status}`); continue; }
  let j; try { j = JSON.parse(r.stdout); } catch { continue; }
  for (const e of j.entries || []) {
    if (!e.id || videolar.has(e.id)) continue;
    videolar.set(e.id, { id: e.id, baslik: e.title, kanal: e.channel || e.uploader || "", izlenme: e.view_count || 0, sure: e.duration || 0, sorgu: q, link: `https://www.youtube.com/watch?v=${e.id}` });
  }
  console.log(`"${q}": ${(j.entries || []).length} video`);
}

const liste = [...videolar.values()].sort((a, b) => b.izlenme - a.izlenme);
const dir = path.join(KOK, "data", "bilgi");
fs.mkdirSync(dir, { recursive: true });
const dosya = path.join(dir, `yt-trend-${DIL}-${new Date().toISOString().slice(0, 10)}.json`);
fs.writeFileSync(dosya, JSON.stringify({ olusturma: new Date().toISOString(), dil: DIL, sorgular, videolar: liste }, null, 1));
for (const v of liste.slice(0, 15)) console.log(`${String(v.izlenme).padStart(10)}  ${v.baslik.slice(0, 80)}  — ${v.kanal}`);
console.log(`${liste.length} video → ${path.relative(KOK, dosya)}`);
