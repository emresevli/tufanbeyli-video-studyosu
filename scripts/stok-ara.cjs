#!/usr/bin/env node
// Pixabay stok görsel/video arama + indirme (28.10.2026). Bağımlılıksız, Node 18+.
// ara   "<sorgu>" [--video] [--adet 24] [--yon yatay|dikey] [--hedef <klasör>]
// indir <id>[,<id>] [--video] --hedef <klasör>
// Anahtar data/stok-anahtar.json (pixabay) içinden okunur, hiçbir çıktıya yazılmaz.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const KOK = path.resolve(__dirname, "..");
const ONBELLEK = path.join(KOK, "data", "stok-onbellek");
const FONT = "C\\:/Windows/Fonts/arialbd.ttf";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let sonIstek = 0;

function anahtar() {
  const k = JSON.parse(fs.readFileSync(path.join(KOK, "data", "stok-anahtar.json"), "utf8")).pixabay;
  if (!k) throw new Error("data/stok-anahtar.json içinde pixabay alanı yok");
  return k;
}
function arglar(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--video") o.video = true;
    else if (a.startsWith("--")) o[a.slice(2)] = argv[++i];
    else o._.push(a);
  }
  return o;
}
function gizle(s) {
  return String(s).split(anahtar()).join("***");
}
async function pixabay(url, onbellekAnahtari) {
  fs.mkdirSync(ONBELLEK, { recursive: true });
  const dosya = path.join(ONBELLEK, crypto.createHash("sha1").update(onbellekAnahtari).digest("hex") + ".json");
  if (fs.existsSync(dosya) && Date.now() - fs.statSync(dosya).mtimeMs < 24 * 3600 * 1000) {
    return JSON.parse(fs.readFileSync(dosya, "utf8"));
  }
  const bekle = 300 - (Date.now() - sonIstek);
  if (bekle > 0) await sleep(bekle);
  sonIstek = Date.now();
  const r = await fetch(url);
  if (!r.ok) throw new Error("Pixabay HTTP " + r.status);
  const j = await r.json();
  fs.writeFileSync(dosya, JSON.stringify(j));
  return j;
}
async function indirDosya(url, hedef) {
  const bekle = 700 - (Date.now() - sonIstek);
  if (bekle > 0) await sleep(bekle);
  sonIstek = Date.now();
  let r;
  for (let d = 0; d < 6; d++) {
    r = await fetch(url);
    if (r.status !== 429) break;
    await sleep(2500 * (d + 1));
    sonIstek = Date.now();
  }
  if (!r.ok) throw new Error("indirme HTTP " + r.status + " " + path.basename(hedef));
  fs.writeFileSync(hedef, Buffer.from(await r.arrayBuffer()));
}
const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "sorgu";

async function ara(o) {
  const sorgu = o._[1];
  if (!sorgu) throw new Error("sorgu yok");
  const video = !!o.video;
  const adet = Math.min(200, Math.max(3, parseInt(o.adet || "24", 10)));
  const dikey = o.yon === "dikey";
  const hedef = path.resolve(o.hedef || path.join(KOK, "_yerel", "stok-deneme"));
  fs.mkdirSync(hedef, { recursive: true });
  const p = new URLSearchParams({ q: sorgu, safesearch: "true", order: "popular", per_page: String(video ? 200 : adet) });
  if (!video) {
    p.set("image_type", "photo");
    p.set("orientation", dikey ? "vertical" : "horizontal");
    if (!dikey) p.set("min_width", "1920");
  } else {
    p.set("min_width", dikey ? "1080" : "1920");
  }
  const kokUrl = video ? "https://pixabay.com/api/videos/" : "https://pixabay.com/api/";
  const j = await pixabay(`${kokUrl}?key=${anahtar()}&${p}`, `${kokUrl}?${p}`);
  let hits = j.hits || [];
  if (video) {
    hits = hits.filter((h) => {
      const v = h.videos.large && h.videos.large.width ? h.videos.large : h.videos.medium;
      return dikey ? v.height > v.width : v.width >= v.height;
    });
  }
  hits = hits.slice(0, adet);
  const adaylar = hits.map((h, i) => {
    if (video) {
      const v = h.videos.large && h.videos.large.url ? h.videos.large : h.videos.medium;
      return { sira: i + 1, id: h.id, tags: h.tags, genislik: v.width, yukseklik: v.height, sure: h.duration, pageURL: h.pageURL, indirme: v.url, onizleme: h.picture_id ? `https://i.vimeocdn.com/video/${h.picture_id}_640x360.jpg` : h.videos.tiny.thumbnail };
    }
    return { sira: i + 1, id: h.id, tags: h.tags, genislik: h.imageWidth, yukseklik: h.imageHeight, pageURL: h.pageURL, indirme: h.fullHDURL || h.largeImageURL, onizleme: h.webformatURL };
  });
  const adayMetin = JSON.stringify({ sorgu, video, adaylar }, null, 2);
  fs.writeFileSync(path.join(hedef, "aday.json"), adayMetin);
  fs.writeFileSync(path.join(hedef, `aday-${slug(sorgu)}.json`), adayMetin);
  // kontak sayfası
  const tmp = path.join(hedef, "_onizleme-" + slug(sorgu));
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  let n = 0;
  for (const a of adaylar) {
    const ham = path.join(tmp, `h${a.sira}.jpg`);
    try {
      await indirDosya(a.onizleme, ham);
    } catch (e) {
      console.error("onizleme atlandi: " + a.sira);
      continue;
    }
    const out = path.join(tmp, `t${String(a.sira).padStart(3, "0")}.jpg`);
    const vf = `scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2:black,drawtext=fontfile='${FONT}':text='${a.sira}  id ${a.id}':fontcolor=yellow:fontsize=30:box=1:boxcolor=black@0.7:boxborderw=6:x=8:y=8`;
    const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", ham, "-vf", vf, "-frames:v", "1", out]);
    if (r.status === 0) n++;
  }
  if (!n) throw new Error("önizleme üretilemedi");
  const kontak = path.join(hedef, `kontak-${slug(sorgu)}.jpg`);
  const satir = Math.ceil(n / 4);
  const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-pattern_type", "glob", "-framerate", "1", "-i", path.join(tmp, "t*.jpg").replace(/\\/g, "/"), "-vf", `tile=4x${satir}:padding=4:color=black`, "-frames:v", "1", "-q:v", "3", kontak]);
  if (r.status !== 0) {
    // glob desteklenmezse sıralı ad ile yeniden dene
    const dosyalar = fs.readdirSync(tmp).filter((f) => f.startsWith("t")).sort();
    dosyalar.forEach((f, i) => fs.renameSync(path.join(tmp, f), path.join(tmp, `s${String(i + 1).padStart(3, "0")}.jpg`)));
    const r2 = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "1", "-i", path.join(tmp, "s%03d.jpg"), "-vf", `tile=4x${satir}:padding=4:color=black`, "-frames:v", "1", "-q:v", "3", kontak]);
    if (r2.status !== 0) throw new Error("kontak sayfası hatası: " + gizle(String(r2.stderr)));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(JSON.stringify({ aday: adaylar.length, kontak, adayJson: path.join(hedef, "aday.json") }));
}

async function indir(o) {
  const idler = String(o._[1] || "").split(",").filter(Boolean);
  if (!idler.length || !o.hedef) throw new Error("id ve --hedef gerekli");
  const video = !!o.video;
  const hedef = path.resolve(o.hedef);
  fs.mkdirSync(hedef, { recursive: true });
  const lf = path.join(hedef, "lisans.json");
  const lisans = fs.existsSync(lf) ? JSON.parse(fs.readFileSync(lf, "utf8")) : [];
  const kokUrl = video ? "https://pixabay.com/api/videos/" : "https://pixabay.com/api/";
  for (const id of idler) {
    const j = await pixabay(`${kokUrl}?key=${anahtar()}&id=${id}`, `${kokUrl}?id=${id}`);
    const h = (j.hits || [])[0];
    if (!h) throw new Error("bulunamadı: " + id);
    let url;
    if (video) url = (h.videos.large && h.videos.large.url) || h.videos.medium.url;
    else url = h.fullHDURL || h.largeImageURL;
    const dosya = path.join(hedef, `px-${id}.${video ? "mp4" : "jpg"}`);
    await indirDosya(url, dosya);
    const kayit = { id: Number(id), kaynak: "Pixabay", lisans: "Pixabay Content License (atıf gerekmez)", pageURL: h.pageURL, tags: h.tags, tarih: new Date().toISOString() };
    const i = lisans.findIndex((x) => x.id === kayit.id);
    if (i >= 0) lisans[i] = kayit; else lisans.push(kayit);
    console.log(JSON.stringify({ dosya, bayt: fs.statSync(dosya).size }));
  }
  fs.writeFileSync(lf, JSON.stringify(lisans, null, 2));
}

(async () => {
  const o = arglar(process.argv.slice(2));
  try {
    if (o._[0] === "ara") await ara(o);
    else if (o._[0] === "indir") await indir(o);
    else throw new Error('kullanım: ara "<sorgu>" [--video] [--adet N] [--yon yatay|dikey] [--hedef k] | indir <id,..> [--video] --hedef k');
  } catch (e) {
    console.error("HATA: " + gizle(e.message));
    process.exit(1);
  }
})();
