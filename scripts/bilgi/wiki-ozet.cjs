// Bilgi çekme: Vikipedi'den (Türkçe ya da İngilizce) konu özeti, ana görsel ve Wikidata kimliği. API anahtarı gerekmez.
//
//   node scripts/bilgi/wiki-ozet.cjs "Konu adı" [--dil tr|en]
//
// Türkçe sayfa yoksa İngilizce sayfaya düşer. Çıktı: data/bilgi/wiki-<dil>-<konu>.json + konsolda özet.
const fs = require("fs");
const path = require("path");

const KOK = path.resolve(__dirname, "../..");
const arg = (ad, vars) => { const i = process.argv.indexOf(ad); return i > 0 ? process.argv[i + 1] : vars; };
const KONU = process.argv.slice(2).find((a, i, d) => !a.startsWith("--") && d[i - 1] !== "--dil");
const DIL = arg("--dil", "tr");
if (!KONU) { console.error('Kullanım: node scripts/bilgi/wiki-ozet.cjs "Konu adı" [--dil tr|en]'); process.exit(1); }

const UA = { "User-Agent": "TufanbeyliVideoStudyosu/1.0 (bilgi cekme)" };
// Ağ hatasında (DNS/zaman aşımı) 2 kez daha dener
async function getir(url, secenek = {}) {
  let son;
  for (let i = 0; i < 3; i++) {
    try { return await fetch(url, { ...secenek, signal: AbortSignal.timeout(20000) }); }
    catch (e) { son = e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  throw son;
}
async function ozet(dil, konu) {
  // Önce arama ile doğru sayfa başlığını bul
  const ara = await getir(`https://${dil}.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&srsearch=${encodeURIComponent(konu)}`, { headers: UA });
  if (!ara.ok) return null;
  const sayfa = (await ara.json())?.query?.search?.[0]?.title;
  if (!sayfa) return null;
  const r = await getir(`https://${dil}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(sayfa.replace(/ /g, "_"))}`, { headers: UA });
  if (!r.ok) return null;
  const j = await r.json();
  return { dil, baslik: j.title, aciklama: j.description || "", ozet: j.extract || "", gorsel: j.originalimage?.source || j.thumbnail?.source || "",
    link: j.content_urls?.desktop?.page || "", wikidata: j.wikibase_item || "" };
}

(async () => {
  let s = await ozet(DIL, KONU);
  if (!s && DIL !== "en") s = await ozet("en", KONU);
  if (!s) { console.error(`"${KONU}" için Vikipedi sayfası bulunamadı.`); process.exit(2); }
  const dir = path.join(KOK, "data", "bilgi");
  fs.mkdirSync(dir, { recursive: true });
  const dosya = path.join(dir, `wiki-${s.dil}-${KONU.toLocaleLowerCase("tr").replace(/[^a-z0-9çğıöşü]+/g, "-").slice(0, 60)}.json`);
  fs.writeFileSync(dosya, JSON.stringify({ olusturma: new Date().toISOString(), ...s }, null, 1));
  console.log(`[${s.dil}] ${s.baslik} — ${s.aciklama}`);
  console.log(s.ozet);
  if (s.gorsel) console.log(`Görsel: ${s.gorsel}`);
  console.log(`→ ${path.relative(KOK, dosya)}`);
})().catch((e) => { console.error(`Vikipedi'ye ulaşılamadı: ${e.cause?.code || e.message}`); process.exit(3); });
