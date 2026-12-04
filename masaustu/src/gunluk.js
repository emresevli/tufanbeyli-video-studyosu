"use strict";
// Günlük dosyaları: <calisma>/data/logs/<ad>-YYYYMMDD.log (gün değişince yeni dosya).
const fs = require("node:fs");
const path = require("node:path");

function gun() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

function zaman() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

class Gunluk {
  constructor(klasor, ad) {
    this.klasor = klasor;
    this.ad = ad;
    this.akis = null;
    this.akisGunu = null;
    this.yarim = "";
  }

  get yol() {
    return path.join(this.klasor, `${this.ad}-${gun()}.log`);
  }

  _akis() {
    const g = gun();
    if (!this.akis || this.akisGunu !== g) {
      if (this.akis) this.akis.end();
      fs.mkdirSync(this.klasor, { recursive: true });
      this.akis = fs.createWriteStream(this.yol, { flags: "a" });
      this.akis.on("error", () => {});
      this.akisGunu = g;
    }
    return this.akis;
  }

  /** Ham satır (süreç çıktısı). */
  yaz(satir) {
    try {
      this._akis().write(String(satir).replace(/\r?\n?$/, "") + "\r\n");
    } catch {
      /* günlük yazılamazsa uygulama durmasın */
    }
  }

  /** Zaman damgalı başlatıcı satırı. */
  not(satir) {
    this.yaz(`[${zaman()}] [masaustu] ${satir}`);
  }

  /** Bir akışı (stdout/stderr) satır satır günlüğe bağlar. */
  bagla(akis) {
    if (!akis) return;
    let tampon = "";
    akis.setEncoding("utf8");
    akis.on("data", (parca) => {
      tampon += parca;
      const satirlar = tampon.split(/\r?\n/);
      tampon = satirlar.pop() ?? "";
      for (const s of satirlar) this.yaz(s);
    });
    akis.on("end", () => {
      if (tampon) this.yaz(tampon);
      tampon = "";
    });
  }

  kapat() {
    if (this.akis) this.akis.end();
    this.akis = null;
  }
}

/** Dosyanın son N dolu satırı (hata pencereleri için). */
function sonSatirlar(dosya, n = 10) {
  try {
    const metin = fs.readFileSync(dosya, "utf8");
    return metin
      .split(/\r?\n/)
      .filter((s) => s.trim())
      .slice(-n)
      .join("\n");
  } catch {
    return "";
  }
}

module.exports = { Gunluk, sonSatirlar };
