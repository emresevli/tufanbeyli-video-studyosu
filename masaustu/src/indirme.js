"use strict";
/**
 * Dosya indirme yardımcıları (bileşenler ve ses modelleri için ortak):
 *  - kaldığı yerden devam (<hedef>.part + HTTP Range), yönlendirmeleri izler (GitHub / Hugging Face CDN)
 *  - sha256 doğrulaması (devam eden indirmede önce mevcut parça okunur)
 *  - ilerleme: ilerleme({ alinan, toplam, hiz }) — hiz bayt/sn
 * Terminal yok: her şey Electron'un net modülüyle (sistem vekil sunucusu ve sertifikaları kullanılır).
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { net } = require("electron");

function dosyaSha256(dosya) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(dosya)
      .on("data", (p) => h.update(p))
      .on("end", () => resolve(h.digest("hex")))
      .on("error", reject);
  });
}

/** İptal için: const kontrol = { iptal: false } → kontrol.iptal = true */
async function indir({ url, hedef, boyut, sha256, ilerleme = () => {}, kontrol = {} }) {
  fs.mkdirSync(path.dirname(hedef), { recursive: true });
  if (fs.existsSync(hedef) && (!boyut || fs.statSync(hedef).size === boyut)) {
    if (!sha256 || (await dosyaSha256(hedef)) === sha256) return { atlandi: true };
    fs.rmSync(hedef, { force: true });
  }
  const parca = `${hedef}.part`;
  let baslangic = fs.existsSync(parca) ? fs.statSync(parca).size : 0;
  if (boyut && baslangic > boyut) {
    fs.rmSync(parca, { force: true });
    baslangic = 0;
  }
  const h = crypto.createHash("sha256");
  if (baslangic > 0) {
    await new Promise((resolve, reject) => fs.createReadStream(parca).on("data", (p) => h.update(p)).on("end", resolve).on("error", reject));
  }

  if (!boyut || baslangic < boyut) {
    await new Promise((resolve, reject) => {
      const istek = net.request({ url, redirect: "follow" });
      if (baslangic > 0) istek.setHeader("Range", `bytes=${baslangic}-`);
      istek.setHeader("User-Agent", "TufanbeyliVideoStudyosu");
      let bitti = false;
      const hata = (e) => {
        if (bitti) return;
        bitti = true;
        reject(e);
      };
      istek.on("response", (yanit) => {
        const kod = yanit.statusCode;
        if (kod === 416 && boyut && baslangic === boyut) {
          bitti = true;
          resolve();
          return;
        }
        if (kod !== 200 && kod !== 206) {
          hata(new Error(`${url}: HTTP ${kod}`));
          return;
        }
        // Sunucu Range'i yok saydıysa baştan
        if (kod === 200 && baslangic > 0) {
          baslangic = 0;
          h.destroy?.();
        }
        const ozet = kod === 200 ? crypto.createHash("sha256") : h;
        const yaz = fs.createWriteStream(parca, { flags: kod === 206 ? "a" : "w" });
        let alinan = baslangic;
        const toplam = boyut || baslangic + Number(yanit.headers["content-length"] || 0);
        let sonZaman = Date.now();
        let sonAlinan = alinan;
        let hiz = 0;
        yanit.on("data", (p) => {
          if (kontrol.iptal) {
            istek.abort();
            yaz.end();
            hata(new Error("İptal edildi"));
            return;
          }
          ozet.update(p);
          yaz.write(p);
          alinan += p.length;
          const simdi = Date.now();
          if (simdi - sonZaman >= 500) {
            hiz = ((alinan - sonAlinan) * 1000) / (simdi - sonZaman);
            sonZaman = simdi;
            sonAlinan = alinan;
            ilerleme({ alinan, toplam, hiz });
          }
        });
        yanit.on("end", () => {
          yaz.end(() => {
            if (bitti) return;
            bitti = true;
            ilerleme({ alinan, toplam, hiz });
            kontrol._ozet = ozet;
            resolve();
          });
        });
        yanit.on("error", hata);
      });
      istek.on("error", hata);
      istek.end();
    });
  }
  const son = fs.statSync(parca).size;
  if (boyut && son !== boyut) throw new Error(`${path.basename(hedef)}: boyut ${son}, beklenen ${boyut} (bağlantı koptu; yeniden deneyin, kaldığı yerden devam eder)`);
  const ozet = kontrol._ozet || h;
  delete kontrol._ozet;
  if (sha256) {
    const gercek = ozet.digest("hex");
    if (gercek !== sha256) {
      fs.rmSync(parca, { force: true });
      throw new Error(`${path.basename(hedef)}: sha256 uyuşmadı (dosya bozuk indi, silindi; yeniden deneyin)`);
    }
  }
  fs.renameSync(parca, hedef);
  return { atlandi: false };
}

module.exports = { indir, dosyaSha256 };
