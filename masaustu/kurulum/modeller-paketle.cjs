"use strict";
/**
 * Çevrimdışı ses modelleri paketi (24.10.2026): varliklar/modeller.json'daki 23 dosyayı bu PC'nin önbelleklerinden
 * (Hugging Face hub + Seed-VC checkpoints) uygulamanın kendi düzenine (modeller.js hedefYol) kopyalar, sha256 doğrular,
 * 7z parçalarına (sıkıştırmasız; ağırlıklar zaten sıkışmaz, en çok 1900 MB) böler.
 *   node masaustu/kurulum/modeller-paketle.cjs [--dogrulama-yok]
 * Çıktı: masaustu/dist/bilesenler/modeller-<surum>.7z.00N + varliklar/modeller-paket.json; ardından bilesenler.nsh yeniden yazılır.
 * NSIS kurarken parçalar Setup.exe'nin yanındaysa %LOCALAPPDATA%\TufanbeyliStudyo\ altına açar ve .tamam-<grup>-<surum>
 * işaretlerini yazar (işaretler arşivde yok: yarım açılış "hazır" sayılmasın). Parça yoksa sihirbaz eskisi gibi indirir.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const MASAUSTU = path.join(__dirname, "..");
const LISTE = JSON.parse(fs.readFileSync(path.join(MASAUSTU, "varliklar", "modeller.json"), "utf8"));
const SAHNE = path.join(MASAUSTU, "build", "modeller-paket");
const CIKTI = path.join(MASAUSTU, "dist", "bilesenler");
const YEDIZIP = path.join(MASAUSTU, "build", "araclar", "7za.exe");
const PAKET_KAYDI = path.join(MASAUSTU, "varliklar", "modeller-paket.json");
const dogrula = !process.argv.includes("--dogrulama-yok");

// Kaynak önbellekler (Emre'nin PC'si; modeller-listesi-olustur.cjs de bunları okur)
const HF_HUB = process.env.HF_HUB_KAYNAK || path.join(os.homedir(), ".cache", "huggingface", "hub");
const SEEDVC = process.env.SEEDVC_KAYNAK || path.join(os.homedir(), "seed-vc", "checkpoints");

const depo = (f) => `models--${f.depo.replace("/", "--")}`;
const kaynakYol = (f) => path.join(f.hedef === "hf" ? HF_HUB : SEEDVC, depo(f), "snapshots", f.rev, ...f.yol.split("/"));
const hedefYol = (f) =>
  path.join(SAHNE, "modeller", f.hedef === "hf" ? path.join("hf", "hub") : "seed-vc-checkpoints", depo(f), "snapshots", f.rev, ...f.yol.split("/"));

function sha256(dosya) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(dosya, "r");
  const t = Buffer.alloc(8 * 1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, t, 0, t.length, null)) > 0) h.update(t.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest("hex");
}

fs.rmSync(SAHNE, { recursive: true, force: true });
let toplam = 0;
for (const f of LISTE.dosyalar) {
  const k = kaynakYol(f);
  if (!fs.existsSync(k)) throw new Error(`Model dosyası yok: ${k}`);
  const boyut = fs.statSync(k).size; // bağlantıysa hedefin boyutu
  if (boyut !== f.boyut) throw new Error(`Boyut tutmuyor: ${k} (${boyut} ≠ ${f.boyut})`);
  if (dogrula && sha256(k) !== f.sha256) throw new Error(`sha256 tutmuyor: ${k}`);
  const h = hedefYol(f);
  fs.mkdirSync(path.dirname(h), { recursive: true });
  fs.copyFileSync(k, h); // bağlantıyı izler, gerçek dosya kopyalanır
  const refs = path.join(path.dirname(h).split(path.sep + "snapshots" + path.sep)[0], "refs", "main");
  fs.mkdirSync(path.dirname(refs), { recursive: true });
  fs.writeFileSync(refs, f.rev);
  toplam += f.boyut;
  console.log(`  ${f.depo}/${f.yol}  ${(f.boyut / 1048576).toFixed(0)} MB`);
}
fs.writeFileSync(
  path.join(SAHNE, "modeller", "MODELLER-LISANS.txt"),
  "Tufanbeyli Video Stüdyosu - ses modelleri (değiştirilmemiş). Her model kendi model kartındaki lisansla gelir:\r\n" +
    [...new Set(LISTE.dosyalar.map((f) => f.depo))].map((d) => `  https://huggingface.co/${d}`).join("\r\n") +
    "\r\n"
);

const etiket = `modeller-${LISTE.surum}`;
fs.mkdirSync(CIKTI, { recursive: true });
for (const eski of fs.readdirSync(CIKTI)) if (eski.startsWith(`${etiket}.7z`)) fs.rmSync(path.join(CIKTI, eski));
console.log(`${etiket}: ${(toplam / 1073741824).toFixed(2)} GB arşivleniyor (sıkıştırmasız)...`);
execFileSync(YEDIZIP, ["a", "-t7z", "-mx=0", "-v1900m", "-bso0", "-bsp0", path.join(CIKTI, `${etiket}.7z`), path.join(SAHNE, "modeller")], {
  stdio: "inherit",
  windowsHide: true,
});
const parcalar = fs
  .readdirSync(CIKTI)
  .filter((f) => f.startsWith(`${etiket}.7z.`))
  .sort()
  .map((ad) => ({ ad, boyut: fs.statSync(path.join(CIKTI, ad)).size }));
fs.writeFileSync(PAKET_KAYDI, JSON.stringify({ surum: LISTE.surum, etiket, gruplar: [...new Set(LISTE.dosyalar.map((f) => f.grup))], parcalar }, null, 2) + "\n");
fs.rmSync(SAHNE, { recursive: true, force: true });
console.log(`  ${parcalar.length} parça → ${CIKTI}`);
execFileSync(process.execPath, [path.join(__dirname, "bilesen-paketle.cjs"), "--nsh"], { stdio: "inherit" });
