"use strict";
/**
 * Ses modelleri (varliklar/modeller.json; kurulum/modeller-listesi-olustur.cjs üretir). Pakete girmez, ilk açılışta
 * sihirbazın "Ses modelleri" adımında Hugging Face'ten iner: huggingface.co/<depo>/resolve/<rev>/<yol>.
 * Yerleşim Hugging Face önbelleği düzeninde (sembolik bağlantısız Windows düzeni), böylece sunucular HF_HUB_OFFLINE=1 ile
 * internetsiz açılır:
 *   hedef "hf"     -> <kok>\hf\hub\models--org--ad\snapshots\<rev>\<yol>          (HF_HOME = <kok>\hf)
 *   hedef "seedvc" -> <kok>\seed-vc-checkpoints\models--org--ad\snapshots\<rev>\<yol> (Seed-VC "checkpoints" bağlantısı)
 * Grup (chatterbox / seedvc) tamamlanınca <kok>\.tamam-<grup>-<liste sürümü> yazılır.
 */
const fs = require("node:fs");
const path = require("node:path");
const { indir } = require("./indirme");

const GRUPLAR = ["chatterbox", "seedvc"];

class Modeller {
  constructor({ kok, varliklar, gunluk }) {
    this.kok = kok;
    this.gunluk = gunluk;
    try {
      this.liste = JSON.parse(fs.readFileSync(path.join(varliklar, "modeller.json"), "utf8"));
    } catch {
      this.liste = { surum: 0, dosyalar: [] };
    }
  }

  get hfHome() {
    return path.join(this.kok, "hf");
  }

  get seedvcCheckpoints() {
    return path.join(this.kok, "seed-vc-checkpoints");
  }

  depoKlasoru(f) {
    const ust = f.hedef === "hf" ? path.join(this.hfHome, "hub") : this.seedvcCheckpoints;
    return path.join(ust, `models--${f.depo.replace("/", "--")}`);
  }

  hedefYol(f) {
    return path.join(this.depoKlasoru(f), "snapshots", f.rev, ...f.yol.split("/"));
  }

  isaret(grup) {
    return path.join(this.kok, `.tamam-${grup}-${this.liste.surum}`);
  }

  hazirMi(grup) {
    return this.liste.dosyalar.some((f) => f.grup === grup) && fs.existsSync(this.isaret(grup));
  }

  durum() {
    const out = {};
    for (const g of GRUPLAR) {
      const dosyalar = this.liste.dosyalar.filter((f) => f.grup === g);
      out[g] = { hazir: this.hazirMi(g), boyut: dosyalar.reduce((a, f) => a + f.boyut, 0), dosya: dosyalar.length };
    }
    return out;
  }

  /** Sunucu ortamı: HF_HOME bu klasör; grup hazırsa çevrimdışı (sunucu kendi başına internete çıkmaz). */
  ortam(grup) {
    const e = { HF_HOME: this.hfHome };
    if (this.hazirMi(grup)) Object.assign(e, { HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1" });
    return e;
  }

  /**
   * Eksik grupları indirir. ilerleme({ grup, dosya, alinan, toplam, hiz })
   * @returns {Promise<string[]>} hatalar
   */
  async indir(gruplar = GRUPLAR, ilerleme = () => {}, kontrol = {}) {
    const hatalar = [];
    const istenen = this.liste.dosyalar.filter((f) => gruplar.includes(f.grup) && !this.hazirMi(f.grup));
    const toplam = istenen.reduce((a, f) => a + f.boyut, 0);
    let biten = 0;
    for (const g of gruplar) {
      if (this.hazirMi(g)) continue;
      let grupHatasi = false;
      for (const f of istenen.filter((x) => x.grup === g)) {
        if (kontrol.iptal) {
          hatalar.push("İptal edildi");
          return hatalar;
        }
        const url = `https://huggingface.co/${f.depo}/resolve/${f.rev}/${f.yol.split("/").map(encodeURIComponent).join("/")}`;
        try {
          await indir({
            url,
            hedef: this.hedefYol(f),
            boyut: f.boyut,
            sha256: f.sha256,
            kontrol,
            ilerleme: (d) => ilerleme({ grup: g, dosya: `${f.depo}/${f.yol}`, alinan: biten + d.alinan, toplam, hiz: d.hiz }),
          });
          const refs = path.join(this.depoKlasoru(f), "refs", "main");
          fs.mkdirSync(path.dirname(refs), { recursive: true });
          fs.writeFileSync(refs, f.rev);
        } catch (err) {
          grupHatasi = true;
          hatalar.push(`${f.depo}/${f.yol}: ${err.message || err}`);
          this.gunluk.not(`Model inmedi: ${f.depo}/${f.yol}: ${err.message || err}`);
          if (kontrol.iptal) return hatalar;
        }
        biten += f.boyut;
      }
      if (!grupHatasi) {
        fs.mkdirSync(this.kok, { recursive: true });
        fs.writeFileSync(this.isaret(g), new Date().toISOString());
        this.gunluk.not(`Ses modelleri hazır: ${g}`);
      }
    }
    return hatalar;
  }
}

module.exports = { Modeller, MODEL_GRUPLARI: GRUPLAR };
