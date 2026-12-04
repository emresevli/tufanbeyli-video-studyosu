// Bilgi çekme: Türkçe ve İngilizce RSS haber kaynaklarını tarar, aynı olayı veren kaynakları gruplar
// (2+ kaynak = doğrulanmış aday) ve sonucu JSON olarak yazar. API anahtarı gerekmez.
//
//   node scripts/bilgi/haber-cek.cjs [--dil tr|en|hepsi] [--kategori spor|genel|teknoloji|dizi-film|hepsi]
//                                    [--saat 24] [--anahtar "kelime1,kelime2"] [--adet 30]
//
// Kaynak listesi: data/haber-kaynaklari.json (varsa) yoksa varsayilan-veri/haber-kaynaklari.json
// Çıktı: data/bilgi/haberler-<dil>-<kategori>.json + konsolda kısa özet.
const fs = require("fs");
const path = require("path");

const KOK = path.resolve(__dirname, "../..");
const arg = (ad, vars) => { const i = process.argv.indexOf(ad); return i > 0 ? process.argv[i + 1] : vars; };
const DIL = arg("--dil", "hepsi");
const KATEGORI = arg("--kategori", "hepsi");
const SAAT = Number(arg("--saat", 24));
const ADET = Number(arg("--adet", 30));
const ANAHTAR = (arg("--anahtar", "") || "").split(",").map((s) => s.trim().toLocaleLowerCase("tr")).filter(Boolean);

const kaynakYolu = [path.join(KOK, "data", "haber-kaynaklari.json"), path.join(KOK, "varsayilan-veri", "haber-kaynaklari.json")].find((p) => fs.existsSync(p));
if (!kaynakYolu) { console.error("haber-kaynaklari.json bulunamadı"); process.exit(1); }
const KAYNAKLAR = JSON.parse(fs.readFileSync(kaynakYolu, "utf8")).kaynaklar
  .filter((k) => (DIL === "hepsi" || k.dil === DIL) && (KATEGORI === "hepsi" || k.kategori === KATEGORI));
if (!KAYNAKLAR.length) { console.error(`Seçime uyan kaynak yok (dil=${DIL}, kategori=${KATEGORI})`); process.exit(1); }

const temizle = (s) => (s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/\s+/g, " ").trim();
const etiket = (xml, ad) => { const m = xml.match(new RegExp(`<${ad}[^>]*>([\\s\\S]*?)</${ad}>`, "i")); return m ? temizle(m[1]) : ""; };
const norm = (s) => s.toLocaleLowerCase("tr").replace(/[^a-zçğıöşü0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const DURAK = new Set("ve ile bir bu da de mi mı için gibi daha çok en son yeni sonra önce olan oldu etti dedi the a an of to in on for and with at by from is are was".split(" "));
const kelimeler = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 2 && !DURAK.has(w)));
const benzer = (a, b) => { const A = kelimeler(a), B = kelimeler(b); let o = 0; for (const w of A) if (B.has(w)) o++; return o / Math.max(1, Math.min(A.size, B.size)); };

// Ağ hatasında (DNS/zaman aşımı) 2 kez daha dener
async function getir(url, secenek = {}) {
  let son;
  for (let i = 0; i < 3; i++) {
    try { return await fetch(url, { ...secenek, signal: AbortSignal.timeout(20000) }); }
    catch (e) { son = e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  throw son;
}

(async () => {
  const simdi = Date.now(), sinir = simdi - SAAT * 3600e3;
  const durum = [], ogeler = [];
  await Promise.all(KAYNAKLAR.map(async (k) => {
    try {
      const r = await getir(k.url, { headers: { "User-Agent": "Mozilla/5.0 (Tufanbeyli Video Studyosu bilgi cekme)" } });
      if (!r.ok) { durum.push(`${k.ad}: HTTP ${r.status}`); return; }
      const xml = await r.text();
      // RSS <item> ve Atom <entry>
      const parcalar = xml.split(/<item[\s>]/i).length > 1 ? xml.split(/<item[\s>]/i).slice(1) : xml.split(/<entry[\s>]/i).slice(1);
      let say = 0;
      for (const it of parcalar) {
        const baslik = etiket(it, "title");
        const link = etiket(it, "link") || (it.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || "";
        const ozet = (etiket(it, "description") || etiket(it, "summary")).slice(0, 400);
        const tarih = Date.parse(etiket(it, "pubDate") || etiket(it, "dc:date") || etiket(it, "updated") || etiket(it, "published") || "") || simdi;
        const gorsel = (it.match(/<(?:enclosure|media:content|media:thumbnail)[^>]*url="([^"]+)"/i) || [])[1] || "";
        if (!baslik || tarih < sinir) continue;
        if (ANAHTAR.length && !ANAHTAR.some((a) => (baslik + " " + ozet).toLocaleLowerCase("tr").includes(a))) continue;
        ogeler.push({ kaynak: k.ad, dil: k.dil, kategori: k.kategori, baslik, link, ozet, tarih, gorsel });
        say++;
      }
      durum.push(`${k.ad}: ${say}`);
    } catch (e) { durum.push(`${k.ad}: hata (${e.cause?.code || e.name})`); }
  }));

  // Aynı olayı gruplama (aynı dilde, başlık benzerliği ≥ 0,5)
  const gruplar = [];
  for (const o of ogeler.sort((a, b) => b.tarih - a.tarih)) {
    const g = gruplar.find((g) => g.dil === o.dil && benzer(g.baslik, o.baslik) >= 0.5);
    if (g) { if (!g.kaynaklar.some((x) => x.kaynak === o.kaynak)) g.kaynaklar.push(o); }
    else gruplar.push({ baslik: o.baslik, dil: o.dil, kategori: o.kategori, tarih: o.tarih, kaynaklar: [o] });
  }

  const sonuc = gruplar
    .map((g) => ({ baslik: g.baslik, dil: g.dil, kategori: g.kategori, tarih: new Date(g.tarih).toISOString(), kaynakSayisi: g.kaynaklar.length,
      dogrulanmis: g.kaynaklar.length >= 2, kaynaklar: g.kaynaklar.map((x) => ({ kaynak: x.kaynak, baslik: x.baslik, link: x.link, ozet: x.ozet, gorsel: x.gorsel })) }))
    .sort((a, b) => b.kaynakSayisi - a.kaynakSayisi || Date.parse(b.tarih) - Date.parse(a.tarih))
    .slice(0, ADET);

  const dir = path.join(KOK, "data", "bilgi");
  fs.mkdirSync(dir, { recursive: true });
  const cikti = path.join(dir, `haberler-${DIL}-${KATEGORI}.json`);
  fs.writeFileSync(cikti, JSON.stringify({ olusturma: new Date().toISOString(), dil: DIL, kategori: KATEGORI, saat: SAAT, haberler: sonuc }, null, 1));

  console.log(`Kaynaklar: ${durum.join(" · ")}`);
  console.log(`${ogeler.length} haber, ${gruplar.length} olay, ${sonuc.filter((a) => a.dogrulanmis).length} doğrulanmış → ${path.relative(KOK, cikti)}`);
  for (const a of sonuc.slice(0, 10)) console.log(`${a.dogrulanmis ? "✓" : "·"} [${a.dil}/${a.kategori}] [${a.kaynakSayisi}] ${a.baslik.slice(0, 100)}`);
})();
