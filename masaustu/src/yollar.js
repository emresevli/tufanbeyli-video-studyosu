"use strict";
/**
 * Yollar ve çalışma klasörü.
 *
 * Panel tüm verisini çalışma dizinine (process.cwd()) göre tutar: data/, projects/, prisma/dev.db, chrome-profile/,
 * logs/, config/, brand/, music/, fonts/, araclar/. Bu yüzden:
 *  - Geliştirme (electron . , paketlenmemiş): panel kökü = deponun kökü (masaustu/..), çalışma dizini de orası (bugünkü düzen).
 *  - Kurulu uygulama: panel dosyaları <kurulum>\resources\panel içinde (salt okunur sayılır);
 *    çalışma dizini %LOCALAPPDATA%\TufanbeyliStudyo\calisma. .next ve node_modules oraya bağlantı (junction) ile bağlanır,
 *    küçük dosyalar (package.json, next.config.ts, scripts, prisma şeması + göçler) her sürümde kopyalanır,
 *    music/fonts/brand yalnız eksikse kopyalanır (kullanıcının eklediği dosyalar korunur).
 * Ortam değişkenleri (deneme için): TUFANBEYLI_PANEL_KOKU (panel paketi), TUFANBEYLI_VERI (çalışma dizini).
 */
const fs = require("node:fs");
const path = require("node:path");

function cozumle(app) {
  const masaustuKoku = path.resolve(__dirname, "..");
  const varliklar = path.join(masaustuKoku, "varliklar");
  let paket;
  if (process.env.TUFANBEYLI_PANEL_KOKU) paket = path.resolve(process.env.TUFANBEYLI_PANEL_KOKU);
  else if (app.isPackaged) paket = path.join(process.resourcesPath, "panel");
  else paket = path.resolve(masaustuKoku, "..");

  let calisma;
  if (process.env.TUFANBEYLI_VERI) calisma = path.resolve(process.env.TUFANBEYLI_VERI);
  else if (app.isPackaged || process.env.TUFANBEYLI_PANEL_KOKU)
    calisma = path.join(process.env.LOCALAPPDATA || app.getPath("appData"), "TufanbeyliStudyo", "calisma");
  else calisma = paket;

  return {
    paket,
    calisma,
    ayri: path.resolve(paket).toLowerCase() !== path.resolve(calisma).toLowerCase(),
    varliklar,
    gunlukKlasoru: path.join(calisma, "data", "logs"),
    kurulumBetigi: path.join(paket, "kurulum", "ses-araclari-kur.ps1"),
    // Geliştirmede betik depoda durur
    kurulumBetigiGelistirme: path.join(masaustuKoku, "kurulum", "ses-araclari-kur.ps1"),
  };
}

function baglantiKur(hedef, baglanti) {
  try {
    const st = fs.lstatSync(baglanti);
    if (st.isSymbolicLink()) {
      const simdiki = fs.readlinkSync(baglanti);
      if (path.resolve(simdiki).toLowerCase().replace(/\\$/, "") === path.resolve(hedef).toLowerCase()) return;
      fs.rmSync(baglanti, { force: true });
    } else {
      return; // gerçek klasör var: dokunma
    }
  } catch {
    /* yok */
  }
  fs.symlinkSync(hedef, baglanti, "junction");
}

function kopyala(kaynak, hedef, uzerineYaz) {
  if (!fs.existsSync(kaynak)) return;
  fs.cpSync(kaynak, hedef, { recursive: true, force: uzerineYaz, errorOnExist: false });
}

/** Kurulu uygulamada çalışma dizinini hazırlar. Geliştirmede (paket = çalışma) hiçbir şey yapmaz. */
function calismaKlasorunuHazirla(yol, uygulamaSurumu, not) {
  if (!yol.ayri) return;
  const { paket, calisma } = yol;
  for (const d of ["", "data", "data/logs", "prisma", "araclar"]) fs.mkdirSync(path.join(calisma, d), { recursive: true });
  baglantiKur(path.join(paket, ".next"), path.join(calisma, ".next"));
  baglantiKur(path.join(paket, "node_modules"), path.join(calisma, "node_modules"));

  let buildId = "";
  try {
    buildId = fs.readFileSync(path.join(paket, ".next", "BUILD_ID"), "utf8").trim();
  } catch {
    /* derleme yok: açılışta hata verilir */
  }
  const damga = `${uygulamaSurumu}|${buildId}`;
  const damgaDosyasi = path.join(calisma, ".panel-surumu");
  let eski = "";
  try {
    eski = fs.readFileSync(damgaDosyasi, "utf8").trim();
  } catch {
    /* ilk açılış */
  }
  if (eski === damga) return;

  not(`Çalışma klasörü güncelleniyor (${eski || "ilk kurulum"} -> ${damga}): ${calisma}`);
  for (const f of ["package.json", "package-lock.json", "next.config.ts", ".env.example"]) {
    kopyala(path.join(paket, f), path.join(calisma, f), true);
  }
  kopyala(path.join(paket, "scripts"), path.join(calisma, "scripts"), true);
  kopyala(path.join(paket, "prisma", "schema.prisma"), path.join(calisma, "prisma", "schema.prisma"), true);
  kopyala(path.join(paket, "prisma", "migrations"), path.join(calisma, "prisma", "migrations"), true);
  // Paketle gelen varsayılan veriler (telaffuz sözlüğü vb.; data/ yoksa oradan kopyalanır) — uygulamaya ait, her güncellemede yenilenir
  kopyala(path.join(paket, "varsayilan-veri"), path.join(calisma, "varsayilan-veri"), true);
  // Kullanıcının değiştirebileceği klasörler: yalnız eksik dosyalar
  for (const d of ["music", "fonts", "brand", "public"]) kopyala(path.join(paket, d), path.join(calisma, d), false);
  fs.writeFileSync(damgaDosyasi, damga, "utf8");
}

module.exports = { cozumle, calismaKlasorunuHazirla, baglantiKur };
