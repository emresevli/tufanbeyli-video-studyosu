#!/usr/bin/env node
// Lisansı doğrulanmış video (YouTube CC) ve fotoğraf (Wikimedia Commons) indirici.
// Kullanım:
//   node scripts/lisansli-indir.cjs --hedef <klasör> --youtube "<arama>" [--youtube ...] --commons "<ad|Category:...>" [--commons ...] [--azami 8] [--sure 600]
// Kayıt: <hedef>/lisans.json (eklenir, ezilmez). Tarayıcı açmaz, GPU kullanmaz.
// 02.11 Emre ("telif hakkının bir önemi yok, en alakalı ve en kaliteli videoları kullan"): YouTube'da lisans süzgeci VARSAYILAN KAPALI;
//   arama sırası (alaka) korunur, 720p altı elenir. Alaka süzgeci: --gun <N> (son N günde yüklenen), --baslikta "a,b" (başlıkta hepsi geçmeli, büyük/küçük harf ve Türkçe harf duyarsız). Eski davranış: --yalniz-cc. En düşük yükseklik: --min-yukseklik <px> (varsayılan 720).
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const YTDLP = process.env.YTDLP || "yt-dlp";
const UA = "TufanbeyliStudyo/1.0 (yerel; iletisim yok)";

const sade = (t) => String(t || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").trim();
// ---- argümanlar
const args = process.argv.slice(2);
const opt = { youtube: [], commons: [], azami: 8, sure: 600, hedef: null, yalnizCc: false, minY: 720, gun: 0, baslikta: [], minMbps: 0, haric: [] };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const v = args[i + 1];
  if (a === "--hedef") { opt.hedef = v; i++; }
  else if (a === "--youtube") { opt.youtube.push(v); i++; }
  else if (a === "--commons") { opt.commons.push(v); i++; }
  else if (a === "--azami") { opt.azami = Number(v) || 8; i++; }
  else if (a === "--sure") { opt.sure = Number(v) || 600; i++; }
  else if (a === "--yalniz-cc") opt.yalnizCc = true;
  else if (a === "--gun") { opt.gun = Number(v) || 0; i++; }
  else if (a === "--baslikta") { opt.baslikta = String(v).split(",").map((x) => sade(x)).filter(Boolean); i++; }
  else if (a === "--min-mbps") { opt.minMbps = Number(v) || 0; i++; }
  else if (a === "--haric") { opt.haric = String(v).split(",").map((x) => sade(x)).filter(Boolean); i++; }
  else if (a === "--min-yukseklik") { opt.minY = Number(v) || 720; i++; }
}
if (!opt.hedef) { console.error("--hedef gerekli"); process.exit(1); }
fs.mkdirSync(opt.hedef, { recursive: true });

const kayitYolu = path.join(opt.hedef, "lisans.json");
let kayit = [];
try { kayit = JSON.parse(fs.readFileSync(kayitYolu, "utf8")); } catch { kayit = []; }
const kaydet = () => fs.writeFileSync(kayitYolu, JSON.stringify(kayit, null, 2), "utf8");
const bilinenKaynak = new Set(kayit.map((k) => k.kaynak_url));

const ozet = { yt: { aday: 0, indirilen: 0, atlanan: {} }, cm: { aday: 0, indirilen: 0, atlanan: {} } };
const say = (grp, neden) => { ozet[grp].atlanan[neden] = (ozet[grp].atlanan[neden] || 0) + 1; };
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const simdi = () => new Date().toISOString();

// ---- YouTube
const RESMI = [/bein sports/i, /\batp\b/i, /\bwta\b/i, /tennis tv/i, /almaty open/i, /roland garros/i, /wimbledon/i, /us open/i, /australian open/i, /olympics?/i, /davis cup/i, /billie jean/i, /laver cup/i];
const IZLEYICI = [/court ?level/i, /my view/i, /fan footage/i, /from the stands/i, /fan view/i, /courtside/i, /my seat/i, /practice/i, /antrenman/i];
function elleKontrol(kanal, baslik) {
  if (IZLEYICI.some((r) => r.test(baslik))) return false;
  if (RESMI.some((r) => r.test(kanal))) return false;
  return true;
}
function ytJson(argv, timeout = 180000) {
  const r = spawnSync(YTDLP, argv, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout });
  return { ok: r.status === 0, out: r.stdout || "", err: r.stderr || "" };
}

async function youtube() {
  const gorulen = new Set();
  const adaylar = [];
  for (const q of opt.youtube) {
    console.log(`[yt] arama: ${q}`);
    const r = ytJson([`ytsearch40:${q}`, "--dump-json", "--skip-download", "--flat-playlist"]);
    if (!r.ok && !r.out) { console.log("  arama hatası:", r.err.trim().split("\n").pop()); continue; }
    for (const satir of r.out.split("\n")) {
      if (!satir.trim()) continue;
      let j; try { j = JSON.parse(satir); } catch { continue; }
      if (!j.id || gorulen.has(j.id)) continue;
      gorulen.add(j.id);
      adaylar.push(j);
    }
  }
  ozet.yt.aday = adaylar.length;
  console.log(`[yt] ${adaylar.length} benzersiz aday, ${opt.yalnizCc ? "lisans" : "kalite (≥" + opt.minY + "p)"} taranıyor...`);
  const kabul = [];
  for (const a of adaylar) {
    if (kabul.length >= opt.azami) break;
    const url = `https://www.youtube.com/watch?v=${a.id}`;
    if (bilinenKaynak.has(url)) { say("yt", "daha önce indirilmiş"); continue; }
    if (a.duration && a.duration > opt.sure) { say("yt", "süre uzun"); continue; }
    const r = ytJson(["-J", "--no-playlist", url], 120000);
    if (!r.ok) { say("yt", "bilgi okunamadı"); continue; }
    let info; try { info = JSON.parse(r.out); } catch { say("yt", "bilgi okunamadı"); continue; }
    if (opt.baslikta.length && !opt.baslikta.every((w) => sade(info.title).includes(w))) { say("yt", "başlık alakasız"); continue; }
    if (opt.haric.length && opt.haric.some((w) => sade(info.title).includes(w))) { say("yt", "başlık hariç"); continue; }
    let fmt = null; if (opt.minMbps) { const bf = (info.formats || []).filter((f) => f.vcodec && /^avc/.test(f.vcodec) && f.height === 1080 && f.ext === "mp4").sort((a, b) => (b.tbr || b.vbr || 0) - (a.tbr || a.vbr || 0)); if (!bf.length || (bf[0].tbr || bf[0].vbr || 0) < opt.minMbps * 1000) { say("yt", "bit hızı düşük"); continue; } fmt = bf[0].format_id; }
    if (opt.gun) { const u = info.timestamp ? info.timestamp * 1000 : Date.parse(String(info.upload_date || "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3")); if (!Number.isFinite(u) || Date.now() - u > opt.gun * 86400e3) { say("yt", "eski"); continue; } }
    const cc = /creative commons/i.test(info.license || "");
    if (opt.yalnizCc && !cc) { say("yt", "CC değil"); continue; }
    const yuk = Math.max(info.height || 0, ...(info.formats || []).map((f) => (f.vcodec && f.vcodec !== "none" ? f.height || 0 : 0)));
    if (yuk < opt.minY) { say("yt", "düşük çözünürlük"); continue; }
    if (info.duration && info.duration > opt.sure) { say("yt", "süre uzun"); continue; }
    const kanal = info.channel || info.uploader || "";
    const baslik = info.title || "";
    console.log(`  ${cc ? "CC" : "seçildi"} ${yuk}p: ${info.id} | ${kanal} | ${baslik}`);
    kabul.push({ info, url, kanal, baslik, cc, fmt });
  }
  for (const k of kabul) {
    const dosya = `yt-${k.info.id}.mp4`;
    const hedefYol = path.join(opt.hedef, dosya);
    const r = spawnSync(YTDLP, [
      "-f", k.fmt ? `${k.fmt}+ba[ext=m4a]/b[height<=1080]` : "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080]",
      "--merge-output-format", "mp4", "--no-playlist", "--no-part",
      "-o", hedefYol, k.url,
    ], { encoding: "utf8", timeout: 900000 });
    if (r.status !== 0 || !fs.existsSync(hedefYol)) {
      console.log(`  indirme başarısız: ${k.info.id}`);
      say("yt", "indirme başarısız");
      continue;
    }
    kayit.push({
      dosya, kaynak_url: k.url, tur: "youtube", baslik: k.baslik, yazar: k.kanal,
      lisans: k.info.license || "standart", atif_metni: k.cc ? `${k.baslik} - ${k.kanal} (YouTube, CC BY) ${k.url}` : "",
      elle_kontrol: elleKontrol(k.kanal, k.baslik), indirme_tarihi: simdi(),
    });
    kaydet();
    ozet.yt.indirilen++;
    console.log(`  indirildi: ${dosya}`);
  }
}

// ---- Commons
const temizHtml = (s) => String(s || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
function lisansUygun(kisa) {
  const s = String(kisa || "").trim();
  if (!s) return false;
  if (/\bNC\b|-NC|\bND\b|-ND|GFDL/i.test(s) && !/CC BY(-SA)? [\d.]+/i.test(s)) return false;
  if (/-NC|-ND|\bNC\b|\bND\b/i.test(s)) return false;
  if (/^attribution$/i.test(s)) return false;
  return /^(CC0|Public domain|PD\b|CC[- ]BY(-SA)?\b)/i.test(s) || /public domain/i.test(s);
}
async function api(params) {
  const u = new URL("https://commons.wikimedia.org/w/api.php");
  for (const [k, v] of Object.entries({ format: "json", formatversion: "2", ...params })) u.searchParams.set(k, v);
  await bekle(1000);
  const r = await fetch(u, { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error(`API ${r.status}`);
  return r.json();
}
async function commons() {
  for (const q of opt.commons) {
    console.log(`[commons] ${q}`);
    let basliklar = [];
    try {
      if (/^category:/i.test(q)) {
        const j = await api({ action: "query", list: "categorymembers", cmtitle: q, cmtype: "file", cmlimit: "100" });
        basliklar = (j.query?.categorymembers || []).map((m) => m.title);
      } else {
        const j = await api({ action: "query", list: "search", srsearch: q, srnamespace: "6", srlimit: "50" });
        basliklar = (j.query?.search || []).map((m) => m.title);
      }
    } catch (e) { console.log("  arama hatası:", e.message); continue; }
    ozet.cm.aday += basliklar.length;
    const adaylar = [];
    for (let i = 0; i < basliklar.length; i += 20) {
      let j;
      try {
        j = await api({ action: "query", prop: "imageinfo", iiprop: "url|extmetadata|size|mime", titles: basliklar.slice(i, i + 20).join("|") });
      } catch (e) { console.log("  imageinfo hatası:", e.message); continue; }
      for (const p of j.query?.pages || []) {
        const ii = p.imageinfo?.[0];
        if (!ii) { say("cm", "bilgi yok"); continue; }
        if (!/^image\/(jpeg|png|webp)$/.test(ii.mime || "")) { say("cm", "görsel türü uygun değil"); continue; }
        const md = ii.extmetadata || {};
        const lic = md.LicenseShortName?.value || "";
        if (!lisansUygun(lic)) { say("cm", `lisans uygun değil (${lic || "yok"})`); continue; }
        adaylar.push({ title: p.title, ii, lic, md });
      }
    }
    adaylar.sort((a, b) => (b.ii.width >= 1200) - (a.ii.width >= 1200) || b.ii.width - a.ii.width);
    let n = 0;
    for (const a of adaylar) {
      if (n >= opt.azami) break;
      const sayfa = a.ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(a.title.replace(/ /g, "_"))}`;
      if (bilinenKaynak.has(sayfa)) { say("cm", "daha önce indirilmiş"); continue; }
      const ext = path.extname(new URL(a.ii.url).pathname).toLowerCase() || ".jpg";
      const ad = a.title.replace(/^File:/i, "").replace(/\.[^.]+$/, "").normalize("NFKD").replace(/[^\w\-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
      const dosya = `c-${ad}${ext}`;
      try {
        let r, deneme = 0;
        for (;;) {
          await bekle(3000 + deneme * 10000);
          r = await fetch(a.ii.url, { headers: { "User-Agent": UA } });
          if (r.status !== 429 && r.status !== 503) break;
          const ra = Number(r.headers.get("retry-after")) || 0;
          if (++deneme > 5) break;
          console.log(`  ${r.status}, bekleniyor (${deneme}/5)`);
          if (ra) await bekle(Math.min(ra, 90) * 1000);
        }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        fs.writeFileSync(path.join(opt.hedef, dosya), Buffer.from(await r.arrayBuffer()));
      } catch (e) { console.log(`  indirme hatası ${dosya}: ${e.message}`); say("cm", "indirme başarısız"); continue; }
      const yazar = temizHtml(a.md.Artist?.value) || "bilinmiyor";
      const kredi = temizHtml(a.md.Credit?.value);
      kayit.push({
        dosya, kaynak_url: sayfa, tur: "commons", baslik: a.title.replace(/^File:/i, ""), yazar,
        lisans: a.lic, atif_metni: `${yazar}, ${a.lic}, Wikimedia Commons${kredi ? ` (${kredi})` : ""}`,
        elle_kontrol: false, indirme_tarihi: simdi(), genislik: a.ii.width, yukseklik: a.ii.height,
      });
      bilinenKaynak.add(sayfa);
      kaydet();
      n++; ozet.cm.indirilen++;
      console.log(`  indirildi: ${dosya} [${a.lic}, ${a.ii.width}px]`);
    }
  }
}

(async () => {
  if (opt.youtube.length) await youtube();
  if (opt.commons.length) await commons();
  const yaz = (o) => Object.entries(o).map(([k, v]) => `${k}: ${v}`).join("; ") || "-";
  console.log("\n=== ÖZET ===");
  console.log(`YouTube: aday ${ozet.yt.aday}, indirilen ${ozet.yt.indirilen}; atlanan -> ${yaz(ozet.yt.atlanan)}`);
  console.log(`Commons: aday ${ozet.cm.aday}, indirilen ${ozet.cm.indirilen}; atlanan -> ${yaz(ozet.cm.atlanan)}`);
})().catch((e) => { console.error("HATA:", e); process.exit(1); });
