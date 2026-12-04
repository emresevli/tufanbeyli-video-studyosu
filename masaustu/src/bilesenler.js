"use strict";
/**
 * Sürümlü bileşenler (uygulama güncellemesinden ayrı): Python + ses sunucuları ("python") ve FFmpeg + Chromium ("araclar").
 * Liste: varliklar/bilesenler.json (kurulum/bilesen-paketle.cjs üretir). Her bileşen %LOCALAPPDATA%\TufanbeyliStudyo\bilesenler\<id>-<sürüm>
 * klasörüne açılır; içinde ".tamam" varsa hazırdır. Kaynak sırası:
 *   1. Kurulum dosyasının yanındaki parçalar (NSIS kurarken açar, bkz. varliklar/kaldir.nsh) → zaten hazır
 *   2. bilesenler\indirilen\ içindeki parçalar (yarım kalan indirme)
 *   3. GitHub Releases: https://github.com/<owner>/<repo>/releases/download/<etiket>/<parça> (package.json build.publish)
 * Parçalar sha256 ile doğrulanır, 7-Zip ile açılır; eski sürüm klasörleri yeni sürüm hazır olunca silinir.
 * Geliştirmede (electron .) bileşen yoksa eski düzen kullanılır (%USERPROFILE%\chatterbox-tts-ui, seed-vc, PATH'teki ffmpeg).
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { indir } = require("./indirme");

function liste(varliklar) {
  try {
    return JSON.parse(fs.readFileSync(path.join(varliklar, "bilesenler.json"), "utf8")).bilesenler || [];
  } catch {
    return [];
  }
}

/** Bileşen içinde kullanıcı verisine giden bağlantılar (surecler.js kurar). Silmeden önce yalnız bağlantının kendisi kaldırılır. */
const BAGLANTILAR = [
  ["chatterbox", "sesler"],
  ["seed-vc", "checkpoints"],
];

function baglantilariKaldir(klasor) {
  for (const parcalar of BAGLANTILAR) {
    const b = path.join(klasor, ...parcalar);
    try {
      if (fs.lstatSync(b).isSymbolicLink()) fs.rmdirSync(b); // junction: hedefe dokunmadan bağlantıyı siler
    } catch {
      /* yok */
    }
  }
}

/** Bileşen klasörünü siler; önce kullanıcı verisine giden bağlantılar kaldırılır (hedefler korunur). */
function bilesenKlasorunuSil(klasor) {
  if (!fs.existsSync(klasor)) return;
  baglantilariKaldir(klasor);
  for (const parcalar of BAGLANTILAR) {
    const b = path.join(klasor, ...parcalar);
    if (fs.existsSync(b) && !fs.lstatSync(b).isSymbolicLink() && fs.readdirSync(b).length > 0) {
      throw new Error(`${b} bağlantı değil ve dolu; güvenlik için silinmedi`);
    }
  }
  fs.rmSync(klasor, { recursive: true, force: true });
}

const GECERSIZ_SAHIP = /YER-TUTUCU|GITHUB-KULLANICI/i;

/**
 * Bileşen/güncelleme deposu. Paketlenmiş uygulamada electron-builder package.json'dan "build" alanını SİLER;
 * bu yüzden önce resources/app-update.yml (electron-builder yazar), sonra package.json (geliştirme) okunur.
 * TUFANBEYLI_GITHUB_DEPO="sahip/depo" ortam değişkeni ikisinin de önüne geçer.
 */
function githubDeposu() {
  const ortam = (process.env.TUFANBEYLI_GITHUB_DEPO || "").trim();
  if (/^[\w.-]+\/[\w.-]+$/.test(ortam)) {
    const [owner, repo] = ortam.split("/");
    return { owner, repo };
  }
  try {
    if (process.resourcesPath) {
      const yml = fs.readFileSync(path.join(process.resourcesPath, "app-update.yml"), "utf8");
      const al = (k) => ((yml.match(new RegExp(`^${k}:\\s*['"]?([^'"\\r\\n]+)`, "m")) || [])[1] || "").trim();
      if (al("provider") === "github" && al("owner") && al("repo") && !GECERSIZ_SAHIP.test(al("owner"))) return { owner: al("owner"), repo: al("repo") };
    }
  } catch {
    /* geliştirmede dosya yok */
  }
  try {
    const p = require("../package.json");
    const yayin = [].concat(p.build && p.build.publish ? p.build.publish : [])[0];
    if (!yayin || yayin.provider !== "github" || !yayin.owner || GECERSIZ_SAHIP.test(yayin.owner)) return null;
    return { owner: yayin.owner, repo: yayin.repo };
  } catch {
    return null;
  }
}

class Bilesenler {
  /** @param {{ kok: string, varliklar: string, yediZip: string, gunluk: { not(m: string): void } }} o */
  constructor({ kok, varliklar, yediZip, gunluk }) {
    this.kok = kok;
    this.liste = liste(varliklar);
    this.yediZip = yediZip;
    this.gunluk = gunluk;
  }

  klasor(b) {
    return path.join(this.kok, `${b.id}-${b.surum}`);
  }

  /**
   * Kurulum (NSIS) hedef klasör yarım kaldığı için ".acilis"e açtıysa: yarımı güvenle siler (bağlantılar korunur), hazırı yerine koyar.
   * Uygulama açılışında çağrılır.
   */
  bekleyenAcilislariTamamla() {
    for (const b of this.liste) {
      const k = this.klasor(b);
      const bekleyen = `${k}.acilis`;
      if (this.hazirMi(b) || !fs.existsSync(path.join(bekleyen, ".tamam"))) continue;
      try {
        bilesenKlasorunuSil(k);
        fs.renameSync(bekleyen, k);
        this.gunluk.not(`Kurulumun açtığı bileşen yerine kondu: ${b.id} ${b.surum}`);
        this.eskileriTemizle(b);
      } catch (err) {
        this.gunluk.not(`Bekleyen bileşen tamamlanamadı (${b.id}): ${err.message || err}`);
      }
    }
  }

  hazirMi(b) {
    return fs.existsSync(path.join(this.klasor(b), ".tamam"));
  }

  durum() {
    return this.liste.map((b) => ({ id: b.id, surum: b.surum, hazir: this.hazirMi(b), klasor: this.klasor(b), boyut: b.parcalar.reduce((a, p) => a + p.boyut, 0) }));
  }

  /** Hazır bileşenlerin yolları (yoksa null alanlar). */
  yollar() {
    const bul = (id) => this.liste.find((b) => b.id === id && this.hazirMi(b));
    const py = bul("python");
    const ff = bul("ffmpeg");
    const ar = bul("araclar");
    const wh = bul("whisper");
    const out = { python: null, ffmpegBin: null, playwright: null, whisper: null };
    if (py) {
      const k = this.klasor(py);
      out.python = {
        exe: path.join(k, "python", "python.exe"),
        chatterbox: path.join(k, "chatterbox"),
        seedvc: path.join(k, "seed-vc"),
        seedvcKatman: path.join(k, "seedvc-katman"),
      };
    }
    // 24.10.2026: ffmpeg bileşeni kökünde bin/ffmpeg.exe taşır. Eskiden yalnız "araclar" aranıyordu; temiz bilgisayarda
    // ffmpeg bileşeni kurulu olsa bile PATH'e girmiyor, final birleştirme FFmpeg bulamıyordu.
    if (ff) out.ffmpegBin = path.join(this.klasor(ff), "bin");
    if (ar) {
      const k = this.klasor(ar);
      out.ffmpegBin = out.ffmpegBin || path.join(k, "ffmpeg", "bin");
      out.playwright = path.join(k, "ms-playwright");
    }
    // Türkçe telaffuz denetimi (faster-whisper small): python bileşeninin python'u + bu bileşenin kütüphane katmanı
    if (wh && out.python) {
      const k = this.klasor(wh);
      out.whisper = { python: out.python.exe, script: path.join(k, "denetim.py"), katman: path.join(k, "katman") };
    }
    return out;
  }

  eksikler() {
    return this.liste.filter((b) => !this.hazirMi(b));
  }

  /**
   * Eksik bileşenleri indirir (gerekirse) ve açar. ilerleme({ bilesen, asama, alinan, toplam, hiz, mesaj })
   * @returns {Promise<string[]>} hata mesajları (boşsa hepsi hazır)
   */
  async hazirla(ilerleme = () => {}, kontrol = {}) {
    const hatalar = [];
    for (const b of this.eksikler()) {
      try {
        await this._hazirla(b, ilerleme, kontrol);
      } catch (err) {
        const m = `${b.id}: ${err.message || err}`;
        this.gunluk.not(`Bileşen hazırlanamadı: ${m}`);
        hatalar.push(m);
      }
    }
    return hatalar;
  }

  async _hazirla(b, ilerleme, kontrol) {
    const depo = githubDeposu();
    const indirilen = path.join(this.kok, "indirilen");
    const toplam = b.parcalar.reduce((a, p) => a + p.boyut, 0);
    let onceki = 0;
    for (const p of b.parcalar) {
      const hedef = path.join(indirilen, p.ad);
      if (!fs.existsSync(hedef) && !depo) {
        throw new Error(`${p.ad} yok ve indirme adresi ayarlı değil (GitHub deposu). Kurulum dosyasının yanındaki parçalarla yeniden kurun.`);
      }
      const url = depo ? `https://github.com/${depo.owner}/${depo.repo}/releases/download/${b.etiket}/${p.ad}` : "";
      this.gunluk.not(`Bileşen parçası: ${p.ad} (${(p.boyut / 1048576).toFixed(0)} MB)${fs.existsSync(hedef) ? " hazır" : ` indiriliyor: ${url}`}`);
      await indir({
        url,
        hedef,
        boyut: p.boyut,
        sha256: p.sha256,
        kontrol,
        ilerleme: (d) => ilerleme({ bilesen: b.id, asama: "indiriliyor", alinan: onceki + d.alinan, toplam, hiz: d.hiz }),
      });
      onceki += p.boyut;
    }
    ilerleme({ bilesen: b.id, asama: "aciliyor", alinan: toplam, toplam, mesaj: "Açılıyor (birkaç dakika sürebilir)" });
    const hedefKlasor = this.klasor(b);
    const gecici = `${hedefKlasor}.acilis`;
    fs.rmSync(gecici, { recursive: true, force: true });
    await this._ac(path.join(indirilen, b.parcalar[0].ad), gecici);
    fs.writeFileSync(path.join(gecici, ".tamam"), `${b.surum}\n`);
    bilesenKlasorunuSil(hedefKlasor);
    fs.renameSync(gecici, hedefKlasor);
    for (const p of b.parcalar) fs.rmSync(path.join(indirilen, p.ad), { force: true });
    this.eskileriTemizle(b);
    this.gunluk.not(`Bileşen hazır: ${b.id} ${b.surum}`);
  }

  _ac(arsiv, hedef) {
    return new Promise((resolve, reject) => {
      if (!fs.existsSync(this.yediZip)) {
        reject(new Error(`7-Zip yok: ${this.yediZip}`));
        return;
      }
      execFile(this.yediZip, ["x", arsiv, `-o${hedef}`, "-y", "-bso0", "-bsp0"], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, _out, hataCiktisi) => {
        if (err) reject(new Error(`açılamadı: ${String(hataCiktisi || err.message).trim().split("\n").slice(-3).join(" ")}`));
        else resolve();
      });
    });
  }

  /** Aynı bileşenin eski sürüm klasörlerini siler (yeni sürüm hazırsa). */
  eskileriTemizle(b) {
    if (!this.hazirMi(b)) return;
    let girdiler = [];
    try {
      girdiler = fs.readdirSync(this.kok, { withFileTypes: true });
    } catch {
      return;
    }
    for (const g of girdiler) {
      if (g.isDirectory() && g.name.startsWith(`${b.id}-`) && g.name !== `${b.id}-${b.surum}`) {
        this.gunluk.not(`Eski bileşen sürümü siliniyor: ${g.name}`);
        try {
          bilesenKlasorunuSil(path.join(this.kok, g.name));
        } catch (err) {
          this.gunluk.not(`Eski sürüm silinmedi: ${err.message || err}`);
        }
      }
    }
  }
}

module.exports = { Bilesenler, githubDeposu, BAGLANTILAR };
