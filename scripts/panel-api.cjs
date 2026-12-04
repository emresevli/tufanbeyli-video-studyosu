// Panel API yardımcısı (27.10.2026): context-mode eklentisi Bash'te çıplak `curl`'ü engelliyor; ajanlar ve rutinler panel isteklerini bununla atar.
//   node scripts/panel-api.cjs <GET|POST|PUT|PATCH|DELETE> </api/yol> ['{"json":"gövde"}' | @dosya.json] [--form alan=@dosya ...] [--alan a.b.c]
// x-panel-key + Origin başlıklarını kendisi ekler; çıktı: JSON (--alan ile yalnız o alan). Hata kodunda çıkış 1.
const fs = require("fs");
const path = require("path");

const KOK = path.resolve(__dirname, "..");
const [yontem = "GET", yolHam = "/api/health", ...kalan] = process.argv.slice(2);
// Git Bash "/api/..." argümanını "C:/Program Files/Git/api/..." yapıyor → geri çevir
const yol = yolHam.replace(/^[A-Za-z]:[\\/].*?([\\/]api[\\/].*)$/, "$1").replace(/\\/g, "/");
const anahtar = fs.readFileSync(path.join(KOK, "data", "yerel-anahtar"), "utf8").trim();
const basliklar = { "x-panel-key": anahtar, Origin: "http://127.0.0.1:3333" };

let govde;
let alan;
const form = [];
for (let i = 0; i < kalan.length; i++) {
  const a = kalan[i];
  if (a === "--alan") alan = kalan[++i];
  else if (a === "--form") form.push(kalan[++i]);
  else if (govde === undefined) govde = a.startsWith("@") ? fs.readFileSync(a.slice(1), "utf8") : a;
}

(async () => {
  let body;
  if (form.length) {
    body = new FormData();
    for (const f of form) {
      const [k, v] = f.split(/=(.*)/s);
      if (v.startsWith("@")) body.append(k, new Blob([fs.readFileSync(v.slice(1))]), path.basename(v.slice(1)));
      else body.append(k, v);
    }
  } else if (govde !== undefined) {
    body = govde;
    basliklar["Content-Type"] = "application/json";
  }
  const r = await fetch(`http://127.0.0.1:3333${yol}`, { method: yontem.toUpperCase(), headers: basliklar, body });
  const metin = await r.text();
  let cikti = metin;
  try {
    let j = JSON.parse(metin);
    if (alan) for (const p of alan.split(".")) j = j?.[p];
    cikti = typeof j === "string" ? j : JSON.stringify(j ?? null, null, alan ? 2 : 0);
  } catch {}
  console.log(cikti.length > 4000 ? cikti.slice(0, 4000) + ` …(${cikti.length} karakter)` : cikti);
  if (!r.ok) process.exit(1);
})().catch((e) => { console.error(e.message); process.exit(1); });
