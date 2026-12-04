"use strict";
/**
 * Dosya indirme yardımcıları (bileşenler ve ses modelleri için ortak):
 *  - büyük dosyalar (≥ 32 MB) aynı anda birkaç bağlantıyla parça parça iner (HTTP Range); tek bağlantıya göre
 *    yavaş hatlarda ve GitHub / Hugging Face CDN'inde belirgin hızlıdır (1.0.2)
 *  - kaldığı yerden devam: tek bağlantıda <hedef>.part + Range, çok bağlantıda <hedef>.part + <hedef>.part.json (biten parçalar)
 *  - sunucu Range desteklemiyorsa kendiliğinden tek bağlantıya döner
 *  - sha256 doğrulaması, ilerleme({ alinan, toplam, hiz }) — hiz bayt/sn
 * Terminal yok: her şey Electron'un net modülüyle (sistem vekil sunucusu ve sertifikaları kullanılır).
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { net } = require("electron");

const COKLU_ESIK = 32 * 1024 * 1024; // bundan küçük dosya tek bağlantıyla iner
const PARCA_BOYUT = 16 * 1024 * 1024;
const BAGLANTI = 6;
const PARCA_DENEME = 5;

function dosyaSha256(dosya) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(dosya)
      .on("data", (p) => h.update(p))
      .on("end", () => resolve(h.digest("hex")))
      .on("error", reject);
  });
}

function bekle(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** İlerleme ölçer: toplam alınan + 0,5 sn pencereli hız. */
function olcer(toplam, ilerleme) {
  let alinan = 0;
  let sonZaman = Date.now();
  let sonAlinan = 0;
  let hiz = 0;
  return {
    ekle(n) {
      alinan += n;
      const simdi = Date.now();
      if (simdi - sonZaman >= 500) {
        hiz = ((alinan - sonAlinan) * 1000) / (simdi - sonZaman);
        sonZaman = simdi;
        sonAlinan = alinan;
        ilerleme({ alinan, toplam, hiz });
      }
    },
    bitir() {
      ilerleme({ alinan, toplam, hiz });
    },
    get alinan() {
      return alinan;
    },
  };
}

class AralikYok extends Error {}

/** Tek bir bayt aralığını [bas, son] dosyaya yazar; yazılan bayt sayısını döndürür. */
function aralikIndir({ url, fd, bas, son, kontrol, ekle, istekler }) {
  return new Promise((resolve, reject) => {
    const istek = net.request({ url, redirect: "follow" });
    istekler.add(istek);
    istek.setHeader("Range", `bytes=${bas}-${son}`);
    istek.setHeader("User-Agent", "TufanbeyliVideoStudyosu");
    let bitti = false;
    let konum = bas;
    const kapat = (fn, deger) => {
      if (bitti) return;
      bitti = true;
      istekler.delete(istek);
      fn(deger);
    };
    istek.on("response", (yanit) => {
      if (yanit.statusCode === 200) {
        istek.abort();
        kapat(reject, new AralikYok("sunucu Range desteklemiyor"));
        return;
      }
      if (yanit.statusCode !== 206) {
        kapat(reject, new Error(`HTTP ${yanit.statusCode}`));
        return;
      }
      yanit.on("data", (p) => {
        if (bitti) return;
        if (kontrol.iptal) {
          istek.abort();
          kapat(reject, new Error("İptal edildi"));
          return;
        }
        const yazilacak = Math.min(p.length, son + 1 - konum);
        if (yazilacak > 0) {
          fs.writeSync(fd, p, 0, yazilacak, konum);
          konum += yazilacak;
          ekle(yazilacak);
        }
      });
      yanit.on("end", () => kapat(resolve, konum - bas));
      yanit.on("error", (e) => kapat(reject, Object.assign(e, { yazilan: konum - bas })));
      yanit.on("aborted", () => kapat(reject, Object.assign(new Error("bağlantı kesildi"), { yazilan: konum - bas })));
    });
    istek.on("error", (e) => kapat(reject, Object.assign(e, { yazilan: konum - bas })));
    istek.on("abort", () => kapat(reject, Object.assign(new Error("durduruldu"), { yazilan: konum - bas })));
    istek.end();
  });
}

/** Çok bağlantılı indirme. Range yoksa AralikYok fırlatır (çağıran tek bağlantıya döner). */
async function cokluIndir({ url, parca, boyut, ilerleme, kontrol }) {
  const durumDosya = `${parca}.json`;
  const adet = Math.ceil(boyut / PARCA_BOYUT);
  let biten = new Set();
  try {
    const d = JSON.parse(fs.readFileSync(durumDosya, "utf8"));
    if (d.boyut === boyut && d.parcaBoyut === PARCA_BOYUT && fs.existsSync(parca) && fs.statSync(parca).size === boyut) biten = new Set(d.biten);
  } catch {
    /* yeni indirme */
  }
  if (biten.size === 0) {
    fs.rmSync(parca, { force: true });
    const fd0 = fs.openSync(parca, "w");
    fs.ftruncateSync(fd0, boyut);
    fs.closeSync(fd0);
  }
  const kaydet = () => fs.writeFileSync(durumDosya, JSON.stringify({ boyut, parcaBoyut: PARCA_BOYUT, biten: [...biten] }));
  kaydet();

  const o = olcer(boyut, ilerleme);
  for (const i of biten) o.ekle(Math.min(PARCA_BOYUT, boyut - i * PARCA_BOYUT));
  const kuyruk = [];
  for (let i = 0; i < adet; i++) if (!biten.has(i)) kuyruk.push(i);

  const fd = fs.openSync(parca, "r+");
  const istekler = new Set();
  let ilkHata = null;
  const isci = async () => {
    while (kuyruk.length && !ilkHata) {
      const i = kuyruk.shift();
      let bas = i * PARCA_BOYUT;
      const son = Math.min(boyut, bas + PARCA_BOYUT) - 1;
      for (let deneme = 1; ; deneme++) {
        try {
          bas += await aralikIndir({ url, fd, bas, son, kontrol, ekle: (n) => o.ekle(n), istekler });
          if (bas <= son) throw Object.assign(new Error("eksik parça"), { yazilan: 0 });
          break;
        } catch (e) {
          bas += e.yazilan || 0;
          if (e instanceof AralikYok || kontrol.iptal || deneme >= PARCA_DENEME || ilkHata) throw e;
          await bekle(1000 * deneme);
        }
      }
      biten.add(i);
      kaydet();
    }
  };
  try {
    await Promise.all(
      Array.from({ length: Math.min(BAGLANTI, kuyruk.length || 1) }, () =>
        isci().catch((e) => {
          ilkHata = ilkHata || e;
          for (const r of istekler) r.abort();
        }),
      ),
    );
  } finally {
    fs.closeSync(fd);
  }
  if (ilkHata) {
    if (ilkHata instanceof AralikYok) {
      fs.rmSync(parca, { force: true });
      fs.rmSync(durumDosya, { force: true });
    }
    throw ilkHata;
  }
  o.bitir();
  fs.rmSync(durumDosya, { force: true });
}

/** Tek bağlantılı indirme (küçük dosyalar, Range desteklemeyen sunucular, eski yarım .part dosyaları). */
async function tekIndir({ url, parca, boyut, ilerleme, kontrol }) {
  let baslangic = fs.existsSync(parca) ? fs.statSync(parca).size : 0;
  if (boyut && baslangic > boyut) {
    fs.rmSync(parca, { force: true });
    baslangic = 0;
  }
  if (boyut && baslangic === boyut) return;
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
      if (kod !== 200 && kod !== 206) {
        hata(new Error(`${url}: HTTP ${kod}`));
        return;
      }
      if (kod === 200) baslangic = 0; // sunucu Range'i yok saydı: baştan
      const yaz = fs.createWriteStream(parca, { flags: kod === 206 ? "a" : "w" });
      const toplam = boyut || baslangic + Number(yanit.headers["content-length"] || 0);
      const o = olcer(toplam, ilerleme);
      o.ekle(baslangic);
      yanit.on("data", (p) => {
        if (kontrol.iptal) {
          istek.abort();
          yaz.end();
          hata(new Error("İptal edildi"));
          return;
        }
        yaz.write(p);
        o.ekle(p.length);
      });
      yanit.on("end", () => {
        yaz.end(() => {
          if (bitti) return;
          bitti = true;
          o.bitir();
          resolve();
        });
      });
      yanit.on("error", hata);
    });
    istek.on("error", hata);
    istek.end();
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
  // Eski sürümden (tek bağlantı) kalan yarım .part varsa onu tek bağlantıyla tamamla.
  const eskiYarim = fs.existsSync(parca) && !fs.existsSync(`${parca}.json`) && fs.statSync(parca).size > 0;
  if (boyut && boyut >= COKLU_ESIK && !eskiYarim) {
    try {
      await cokluIndir({ url, parca, boyut, ilerleme, kontrol });
    } catch (e) {
      if (!(e instanceof AralikYok)) {
        throw new Error(`${path.basename(hedef)}: ${e.message || e} (yeniden deneyin, kaldığı yerden devam eder)`);
      }
      await tekIndir({ url, parca, boyut, ilerleme, kontrol });
    }
  } else {
    await tekIndir({ url, parca, boyut, ilerleme, kontrol });
  }
  const son = fs.statSync(parca).size;
  if (boyut && son !== boyut) throw new Error(`${path.basename(hedef)}: boyut ${son}, beklenen ${boyut} (bağlantı koptu; yeniden deneyin, kaldığı yerden devam eder)`);
  if (sha256) {
    const gercek = await dosyaSha256(parca);
    if (gercek !== sha256) {
      fs.rmSync(parca, { force: true });
      fs.rmSync(`${parca}.json`, { force: true });
      throw new Error(`${path.basename(hedef)}: sha256 uyuşmadı (dosya bozuk indi, silindi; yeniden deneyin)`);
    }
  }
  fs.renameSync(parca, hedef);
  return { atlandi: false };
}

module.exports = { indir, dosyaSha256 };
