"use strict";
/**
 * Süreç yöneticisi (pencereden bağımsız): panel (next start), Chatterbox (3901) ve Seed-VC (3902).
 * BASLAT.cmd + scripts/panel-info.cjs ile aynı kurallar; hiçbir süreç konsol penceresi açmaz (windowsHide).
 * Panel ve Node betikleri Electron'un kendi Node'u ile çalışır: process.execPath + ELECTRON_RUN_AS_NODE=1
 * (hedef bilgisayarda Node.js gerekmez).
 */
const { EventEmitter } = require("node:events");
const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { Gunluk, sonSatirlar } = require("./gunluk");
const { baglantiKur } = require("./yollar");

const EN_FAZLA_YENIDEN = 10;
const YENIDEN_BEKLE_MS = 5000;

const SES_SUNUCULARI = [
  // Portlar sunucuların okuduğu değişkenlerle aynı (deneme için değiştirilebilir; panel 3901/3902 bekler)
  { id: "chatterbox", baslik: "Chatterbox ses sunucusu", klasor: "chatterbox-tts-ui", betik: "tufanbeyli_tts_server.py", port: Number(process.env.TUFANBEYLI_TTS_PORT) || 3901 },
  { id: "seedvc", baslik: "Seed-VC aksan düzeltme", klasor: "seed-vc", betik: "tufanbeyli_seedvc_server.py", port: Number(process.env.TUFANBEYLI_SEEDVC_PORT) || 3902 },
];

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

function portAcikMi(port, ms = 700) {
  return new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port });
    const bitir = (v) => {
      s.destroy();
      resolve(v);
    };
    s.setTimeout(ms, () => bitir(false));
    s.once("connect", () => bitir(true));
    s.once("error", () => bitir(false));
  });
}

function istek(yontem, url, basliklar = {}, ms = 3000) {
  return new Promise((resolve) => {
    const req = http.request(url, { method: yontem, headers: basliklar, timeout: ms }, (res) => {
      let govde = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (govde += c));
      res.on("end", () => resolve({ durum: res.statusCode || 0, govde }));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve({ durum: 0, govde: "" }));
    if (yontem === "POST") req.setHeader("content-length", "0");
    req.end();
  });
}

function agacOldur(pid) {
  return new Promise((resolve) => {
    execFile(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 15000 }, () => resolve());
  });
}

class SurecYoneticisi extends EventEmitter {
  /**
   * @param {object} yol yollar.js cozumle()
   * @param {{ bilesenler?: import("./bilesenler").Bilesenler, modeller?: import("./modeller").Modeller, sesKlasoru?: string }} [ek]
   *   Bileşen kurulumu (kurulu uygulama): sunucular bileşendeki Python'la, modeller ve referans sesler kullanıcı verisinden.
   *   Yoksa eski düzen: %USERPROFILE%\chatterbox-tts-ui ve seed-vc içindeki .venv'ler.
   */
  constructor(yol, port = Number(process.env.PORT) || 3333, ek = {}) {
    super();
    this.yol = yol;
    this.port = port;
    this.bilesenler = ek.bilesenler || null;
    this.modeller = ek.modeller || null;
    this.sesKlasoru = ek.sesKlasoru || path.join(yol.calisma, "sesler");
    this.gunluk = new Gunluk(yol.gunlukKlasoru, "baslatici");
    this.panelGunlugu = new Gunluk(yol.gunlukKlasoru, "panel");
    this.panel = null; // yalnız bizim başlattığımız panel
    this.cikiliyor = false;
    this.yolPath = process.env.PATH || "";
    this.sunucular = SES_SUNUCULARI.map((s) => ({
      ...s,
      surec: null,
      yeniden: 0,
      baslangic: 0,
      durduruluyor: false,
      gunluk: new Gunluk(yol.gunlukKlasoru, s.id),
    }));
  }

  get panelAdresi() {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Kurulumdan sonra Gezgin eski PATH'i taşır: kayıt defterindeki güncel PATH okunur. */
  async pathTazele() {
    const komut =
      "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')";
    const taze = await new Promise((resolve) => {
      execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", komut], { windowsHide: true, timeout: 15000 }, (err, out) =>
        resolve(err ? "" : String(out).trim())
      );
    });
    const ekler = [
      path.join(process.env.LOCALAPPDATA || "", "Microsoft", "WinGet", "Links"),
      path.join(os.homedir(), ".local", "bin"),
    ];
    const gorulen = new Set();
    // Bileşendeki FFmpeg önce gelir (kullanıcının PATH'inde başka sürüm olsa da)
    const ffmpegBin = this.bilesenler ? this.bilesenler.yollar().ffmpegBin : null;
    this.yolPath = [ffmpegBin || "", taze, process.env.PATH || "", ...ekler]
      .join(";")
      .split(";")
      .map((p) => p.trim())
      .filter((p) => p && !gorulen.has(p.toLowerCase()) && gorulen.add(p.toLowerCase()))
      .join(";");
    return this.yolPath;
  }

  pathtaBul(exe) {
    for (const d of this.yolPath.split(";")) {
      const p = path.join(d, exe);
      try {
        if (fs.existsSync(p)) return p;
      } catch {
        /* geçersiz yol */
      }
    }
    return null;
  }

  ortam(ek = {}) {
    return { ...process.env, PATH: this.yolPath, ...ek };
  }

  /**
   * Bileşen yollarını data\masaustu-bilesenler.json'a yazar; panel ortam değişkeninden önce bunu okur
   * (src/server/lib/desktop-components.ts). Neden: panel ilk açılışta bileşenler inmeden başlar, ortamı o anda donar;
   * dosya olmadan ses sunucuları ve Whisper uygulama yeniden açılana kadar "kurulu değil" görünüyordu.
   */
  bilesenDosyasiniYaz() {
    const sunucular = this.panelSunucuTanimlari();
    const whisper = this.bilesenler ? this.bilesenler.yollar().whisper : null;
    try {
      const dosya = path.join(this.yol.calisma, "data", "masaustu-bilesenler.json");
      fs.mkdirSync(path.dirname(dosya), { recursive: true });
      const ffmpegBin = this.bilesenler ? this.bilesenler.yollar().ffmpegBin : null;
      fs.writeFileSync(dosya, JSON.stringify({ sesSunuculari: sunucular, whisper, ffmpegBin }, null, 2), "utf8");
    } catch (err) {
      this.gunluk.not(`Bileşen dosyası yazılamadı: ${err.message || err}`);
    }
    return { sunucular, whisper };
  }

  nodeOrtami(ek = {}) {
    // TUFANBEYLI_MASAUSTU: panel ses sunucularını .bat penceresi yerine konsolsuz açar (voice-servers.ts)
    // TUFANBEYLI_SES_SUNUCULARI: bileşen kurulumunda sunucuların python'u, klasörü, ortamı ve model işareti (JSON)
    const { sunucular, whisper } = this.bilesenDosyasiniYaz();
    return this.ortam({
      ELECTRON_RUN_AS_NODE: "1",
      NEXT_TELEMETRY_DISABLED: "1",
      TUFANBEYLI_MASAUSTU: "1",
      ...(sunucular ? { TUFANBEYLI_SES_SUNUCULARI: JSON.stringify(sunucular) } : {}),
      // TUFANBEYLI_WHISPER: telaffuz denetimi bileşeni {python, script, katman} (pronunciation-check.ts whisperTool)
      ...(whisper ? { TUFANBEYLI_WHISPER: JSON.stringify(whisper) } : {}),
      ...this.veritabaniOrtami(),
      ...ek,
    });
  }

  /** Kurulu uygulamada veritabanı çalışma klasöründe (Prisma'nın göreli yolu paket klasörünü gösterirdi). */
  veritabaniOrtami() {
    if (!this.yol.ayri) return {};
    return { DATABASE_URL: `file:${path.join(this.yol.calisma, "prisma", "dev.db").replace(/\\/g, "/")}` };
  }

  /** Electron'un Node'u ile bir betik çalıştırır, bitmesini bekler. */
  nodeCalistir(args, { zamanAsimi = 60000, gunlugeYaz = true } = {}) {
    return new Promise((resolve) => {
      let cikti = "";
      let ch;
      try {
        ch = spawn(process.execPath, args, { cwd: this.yol.calisma, env: this.nodeOrtami(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      } catch (err) {
        resolve({ kod: -1, cikti: String(err) });
        return;
      }
      ch.stdout.setEncoding("utf8");
      ch.stderr.setEncoding("utf8");
      ch.stdout.on("data", (d) => (cikti += d));
      ch.stderr.on("data", (d) => (cikti += d));
      const zamanlayici = setTimeout(() => agacOldur(ch.pid), zamanAsimi);
      ch.on("close", (kod) => {
        clearTimeout(zamanlayici);
        if (gunlugeYaz) this.gunluk.not(`node ${args.map((a) => path.basename(a)).join(" ")} -> ${kod}${cikti.trim() ? "\n" + cikti.trimEnd() : ""}`);
        resolve({ kod: kod ?? -1, cikti });
      });
      ch.on("error", (err) => {
        clearTimeout(zamanlayici);
        resolve({ kod: -1, cikti: String(err) });
      });
    });
  }

  async panelYanitVeriyor(ms = 2000) {
    const r = await istek("GET", `${this.panelAdresi}/api/auth/status`, {}, ms);
    return r.durum === 200 && r.govde.includes("hasUsers");
  }

  async paneliBekle(saniye, surec) {
    const son = Date.now() + saniye * 1000;
    while (Date.now() < son) {
      if (this.cikiliyor) return false;
      if (surec && surec.exitCode !== null) return false;
      if (await this.panelYanitVeriyor(2000)) return true;
      await bekle(700);
    }
    return false;
  }

  /**
   * Paneli hazırlar ve başlatır. durum(metin): açılış penceresine yazılır.
   * Dönüş: { tur: "bagli" | "baslatildi", kurulumKodu? } ya da hata fırlatır (Türkçe mesaj).
   */
  async baslat(durum = () => {}) {
    await this.pathTazele();
    if (await this.panelYanitVeriyor(2000)) {
      this.gunluk.not(`Panel ${this.port} portunda zaten çalışıyor; yalnızca pencere açılıyor.`);
      await this.sesSunuculariniBaslat();
      return { tur: "bagli" };
    }
    if (await portAcikMi(this.port)) {
      durum(`Port ${this.port} meşgul; panelin yanıt vermesi bekleniyor`);
      if (await this.paneliBekle(60, null)) {
        await this.sesSunuculariniBaslat();
        return { tur: "bagli" };
      }
      throw new Error(`Port ${this.port} başka bir program tarafından kullanılıyor ve panel yanıt vermiyor.\nO programı kapatıp yeniden deneyin.`);
    }

    const { calisma } = this.yol;
    const nextBin = path.join(calisma, "node_modules", "next", "dist", "bin", "next");
    if (!fs.existsSync(nextBin)) throw new Error("Kütüphaneler eksik (node_modules\\next yok). Uygulamayı yeniden kurun.");
    if (!fs.existsSync(path.join(calisma, ".next", "BUILD_ID"))) throw new Error("Panel derlemesi yok (.next\\BUILD_ID). Uygulamayı yeniden kurun.");
    if (!this.pathtaBul("ffmpeg.exe")) this.emit("uyari", "FFmpeg bulunamadı. Final videoyu birleştirmek için gerekli: menüden 'Ses araçlarını kur' ya da winget install Gyan.FFmpeg");

    durum("Ayarlar hazırlanıyor");
    await this.nodeCalistir([path.join(calisma, "scripts", "ensure-env.cjs")], { zamanAsimi: 30000 });

    durum("Veritabanı hazırlanıyor");
    const prismaCli = path.join(calisma, "node_modules", "prisma", "build", "index.js");
    if (fs.existsSync(prismaCli)) {
      const r = await this.nodeCalistir([prismaCli, "migrate", "deploy"], { zamanAsimi: 180000 });
      if (r.kod !== 0) throw new Error(`Veritabanı hazırlanamadı (prisma migrate deploy, çıkış kodu ${r.kod}).\n\n${r.cikti.trim().split(/\r?\n/).slice(-8).join("\n")}`);
    }

    const panelInfo = path.join(calisma, "scripts", "panel-info.cjs");
    const hostR = await this.nodeCalistir([panelInfo, "--host"], { zamanAsimi: 15000 });
    const host = hostR.cikti.trim() === "0.0.0.0" ? "0.0.0.0" : "127.0.0.1";

    let kurulumKodu = null;
    if (!this.kullaniciVar()) {
      const r = await this.nodeCalistir([panelInfo, "--show"], { zamanAsimi: 15000, gunlugeYaz: false });
      const m = /Kurulum kodu:\s*(\d{6,})/.exec(r.cikti);
      if (m) kurulumKodu = m[1];
    }

    durum("Ses sunucuları kontrol ediliyor");
    await this.sesSunuculariniBaslat();

    durum(`Panel başlatılıyor${host === "0.0.0.0" ? " (ev ağına açık)" : ""}`);
    this.panelGunlugu.yaz("");
    this.panelGunlugu.not(`next start -H ${host} -p ${this.port} (Electron Node ${process.versions.node}, klasör ${calisma})`);
    const p = spawn(process.execPath, [nextBin, "start", "-H", host, "-p", String(this.port)], {
      cwd: calisma,
      env: this.nodeOrtami({ PORT: String(this.port) }),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.panel = p;
    this.panelGunlugu.bagla(p.stdout);
    this.panelGunlugu.bagla(p.stderr);
    p.on("exit", (kod) => {
      this.panelGunlugu.not(`Panel kapandı (çıkış kodu ${kod}).`);
      if (this.panel === p) this.panel = null;
      if (!this.cikiliyor) this.emit("panelKapandi", kod);
    });

    durum("Panel açılıyor (ilk açılış 10-30 sn sürebilir)");
    if (!(await this.paneliBekle(150, p))) {
      const ayrinti = sonSatirlar(this.panelGunlugu.yol, 10);
      if (p.exitCode !== null) throw new Error(`Panel başlatılamadı (çıkış kodu ${p.exitCode}).\n\n${ayrinti}`);
      throw new Error(`Panel 150 sn içinde yanıt vermedi.\n\nGünlük: ${this.panelGunlugu.yol}`);
    }
    this.gunluk.not(`Panel hazır: http://localhost:${this.port}`);
    return { tur: "baslatildi", kurulumKodu };
  }

  kullaniciVar() {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(this.yol.calisma, "data", "kullanicilar.json"), "utf8"));
      return Array.isArray(j.users) && j.users.length > 0;
    } catch {
      return false;
    }
  }

  get panelBizim() {
    return Boolean(this.panel && this.panel.exitCode === null);
  }

  // ------------------------------------------------------------------ ses sunucuları

  /**
   * Sunucunun nasıl açılacağı: bileşen (kurulu uygulama) ya da eski .venv düzeni. Model işareti yoksa
   * çevrimdışı bayrakları konmaz (o durumda bileşen sunucusu zaten açılmaz).
   * @returns {{ py: string, dir: string, env: Record<string,string>, bilesen: boolean } | null}
   */
  sunucuTanimi(s) {
    const py = this.bilesenler ? this.bilesenler.yollar().python : null;
    if (py) {
      const env = { PYTHONNOUSERSITE: "1", ...(this.modeller ? this.modeller.ortam(s.id) : {}) };
      if (s.id === "seedvc") Object.assign(env, { PYTHONPATH: py.seedvcKatman, TUFANBEYLI_VOICES: this.sesKlasoru });
      return { py: py.exe, dir: s.id === "chatterbox" ? py.chatterbox : py.seedvc, env, bilesen: true };
    }
    const dir = this.aracKlasoru(s.klasor);
    return dir ? { py: path.join(dir, ".venv", "Scripts", "python.exe"), dir, env: {}, bilesen: false } : null;
  }

  /** Bileşen kurulumunda referans sesler ve Seed-VC model klasörü kullanıcı verisine bağlanır (bileşen güncellenince kaybolmasın). */
  bilesenBaglantilariniKur() {
    const py = this.bilesenler ? this.bilesenler.yollar().python : null;
    if (!py || !this.modeller) return;
    this.sunucuDosyalariniGuncelle(py);
    try {
      fs.mkdirSync(this.sesKlasoru, { recursive: true });
      fs.mkdirSync(this.modeller.seedvcCheckpoints, { recursive: true });
      baglantiKur(this.sesKlasoru, path.join(py.chatterbox, "sesler"));
      baglantiKur(this.modeller.seedvcCheckpoints, path.join(py.seedvc, "checkpoints"));
    } catch (err) {
      this.gunluk.not(`Bileşen bağlantıları kurulamadı: ${err.message || err}`);
    }
  }

  /**
   * Uygulamayla gelen sunucu dosyaları (resources\ses-araclari\<klasör>\tufanbeyli_*.py) bileşendekinden farklıysa üzerine yazılır:
   * sunucu düzeltmeleri 1,6 GB'lık python bileşeni yeniden indirilmeden kullanıcıya ulaşır. Bileşenle gelen eski
   * seed-vc\sunucu.log (geliştirme bilgisayarının kaydı) bir kez silinir.
   */
  sunucuDosyalariniGuncelle(py) {
    const kaynakKok = process.resourcesPath ? path.join(process.resourcesPath, "ses-araclari") : null;
    const hedefler = [
      ["chatterbox-tts-ui", py.chatterbox],
      ["seed-vc", py.seedvc],
    ];
    for (const [klasor, hedef] of hedefler) {
      const kaynak = kaynakKok ? path.join(kaynakKok, klasor) : null;
      if (!kaynak || !fs.existsSync(kaynak) || !fs.existsSync(hedef)) continue;
      for (const ad of fs.readdirSync(kaynak)) {
        if (!/^tufanbeyli_.*\.py$/.test(ad)) continue;
        try {
          const yeni = fs.readFileSync(path.join(kaynak, ad));
          const hedefDosya = path.join(hedef, ad);
          if (fs.existsSync(hedefDosya) && fs.readFileSync(hedefDosya).equals(yeni)) continue;
          fs.writeFileSync(hedefDosya, yeni);
          this.gunluk.not(`Ses sunucusu dosyası güncellendi: ${klasor}\\${ad}`);
        } catch (err) {
          this.gunluk.not(`Ses sunucusu dosyası güncellenemedi (${klasor}\\${ad}): ${err.message || err}`);
        }
      }
    }
    try {
      const isaret = path.join(py.seedvc, ".eski-gunluk-silindi");
      if (fs.existsSync(py.seedvc) && !fs.existsSync(isaret)) {
        fs.rmSync(path.join(py.seedvc, "sunucu.log"), { force: true });
        fs.writeFileSync(isaret, "1");
      }
    } catch {
      /* önemli değil */
    }
  }

  /** Panelin Ses › Başlat ve Sistem › Yeniden başlat düğmeleri için (voice-servers.ts okur). Bileşen yoksa null. */
  panelSunucuTanimlari() {
    const py = this.bilesenler ? this.bilesenler.yollar().python : null;
    if (!py) return null;
    const out = {};
    for (const s of this.sunucular) {
      const t = this.sunucuTanimi(s);
      const { HF_HUB_OFFLINE: _a, TRANSFORMERS_OFFLINE: _b, ...env } = t.env;
      out[s.id] = { python: t.py, dir: t.dir, script: s.betik, env, modelIsaret: this.modeller ? this.modeller.isaret(s.id) : null };
    }
    return out;
  }

  aracKlasoru(ad) {
    for (const kok of [path.join(this.yol.calisma, "araclar"), process.env.USERPROFILE || os.homedir()]) {
      const d = path.join(kok, ad);
      if (fs.existsSync(d)) return d;
    }
    return null;
  }

  async chatterboxArayuzuAcik() {
    const komut =
      "if(Get-CimInstance Win32_Process -Filter \"Name like 'python%'\" | Where-Object { $_.CommandLine -match 'launch_app|main\\.py' }){'EVET'}";
    return new Promise((resolve) => {
      execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", komut], { windowsHide: true, timeout: 20000 }, (err, out) =>
        resolve(!err && String(out).includes("EVET"))
      );
    });
  }

  async sesSunuculariniBaslat() {
    this.bilesenDosyasiniYaz(); // bileşenler/modeller bu arada inmiş olabilir: açık panel yeni yolları görsün
    const notlar = [];
    for (const s of this.sunucular) {
      const neden = await this.sesSunucusunuBaslat(s);
      if (neden) notlar.push(neden);
    }
    return notlar;
  }

  /** @returns null: başladı ya da zaten açık; aksi halde neden. */
  async sesSunucusunuBaslat(s) {
    if (s.surec && s.surec.exitCode === null) return null;
    if (await portAcikMi(s.port)) {
      this.gunluk.not(`${s.baslik} zaten açık (port ${s.port}), dokunulmadı.`);
      return null;
    }
    const t = this.sunucuTanimi(s);
    if (!t || !fs.existsSync(t.py) || !fs.existsSync(path.join(t.dir, s.betik))) {
      this.gunluk.not(`${s.baslik} kurulu değil (ses bileşeni ya da araclar\\${s.klasor} içinde .venv + ${s.betik} yok).`);
      return `${s.baslik} kurulu değil`;
    }
    if (t.bilesen && this.modeller && !this.modeller.hazirMi(s.id)) {
      // Modeller inmeden açılırsa sunucu onları kendisi, ilerleme göstermeden indirmeye çalışırdı
      this.gunluk.not(`${s.baslik}: ses modelleri henüz inmedi; açılmadı (Kurulum sihirbazı › Ses modelleri).`);
      return `${s.baslik}: ses modelleri inmedi`;
    }
    if (t.bilesen) this.bilesenBaglantilariniKur();
    if (!t.bilesen && s.id === "chatterbox" && (await this.chatterboxArayuzuAcik())) {
      const m = "Chatterbox arayüzü açık. Ses sunucusu bellek yetmediği için açılmadı; arayüzü kapatıp 'Ses sunucularını yeniden başlat'ı seçin.";
      this.gunluk.not(m);
      this.emit("uyari", m);
      return "Chatterbox arayüzü açık";
    }
    s.tanim = t;
    s.yeniden = 0;
    s.durduruluyor = false;
    this._sesAc(s);
    return null;
  }

  _sesAc(s) {
    // Yeniden açılışta tanım tazelenir (modeller bu arada inmiş olabilir: çevrimdışı bayrağı)
    const t = this.sunucuTanimi(s) || s.tanim;
    s.gunluk.yaz("");
    s.gunluk.not(`${s.baslik} başlatılıyor: ${t.py} ${s.betik} (klasör ${t.dir}${t.bilesen ? ", bileşen" : ""})`);
    let p;
    try {
      p = spawn(t.py, [s.betik], {
        cwd: t.dir,
        env: this.ortam({ PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", ...t.env }),
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      s.gunluk.not(`Başlatılamadı: ${err}`);
      return;
    }
    s.surec = p;
    s.baslangic = Date.now();
    s.gunluk.bagla(p.stdout);
    s.gunluk.bagla(p.stderr);
    p.on("error", (err) => s.gunluk.not(`Hata: ${err.message}`));
    p.on("exit", (kod) => this._sesKapandi(s, p, kod));
    this.gunluk.not(`${s.baslik} başlatıldı (PID ${p.pid}).`);
  }

  _sesKapandi(s, p, kod) {
    s.gunluk.not(`${s.baslik} kapandı (çıkış kodu ${kod}).`);
    if (this.cikiliyor || s.durduruluyor || s.surec !== p) return;
    // 10 dakikadan uzun çalıştıysa sayaç sıfırlanır; Seed-VC bekçisi (os._exit(3)) her seferinde geri gelir
    if (Date.now() - s.baslangic > 10 * 60 * 1000) s.yeniden = 0;
    s.yeniden++;
    if (s.yeniden > EN_FAZLA_YENIDEN) {
      s.gunluk.not(`${EN_FAZLA_YENIDEN} kez üst üste kapandı; yeniden açılmıyor.`);
      s.surec = null;
      this.emit("uyari", `${s.baslik} ${EN_FAZLA_YENIDEN} kez üst üste kapandı. Günlük klasörüne bakın, sonra 'Ses sunucularını yeniden başlat'.`);
      return;
    }
    s.gunluk.not(`${YENIDEN_BEKLE_MS / 1000} sn sonra yeniden açılıyor (${s.yeniden}/${EN_FAZLA_YENIDEN}).`);
    setTimeout(async () => {
      if (this.cikiliyor || s.durduruluyor || s.surec !== p) return;
      if (await portAcikMi(s.port)) {
        s.gunluk.not(`Port ${s.port} başka bir süreçte açık; yeniden açılmadı.`);
        s.surec = null;
        return;
      }
      this._sesAc(s);
    }, YENIDEN_BEKLE_MS);
  }

  async sesSunuculariniYenidenBaslat() {
    await this.pathTazele();
    const notlar = [];
    for (const s of this.sunucular) {
      if (s.surec && s.surec.exitCode === null) {
        s.durduruluyor = true;
        await agacOldur(s.surec.pid);
        for (let i = 0; i < 40 && (await portAcikMi(s.port, 300)); i++) await bekle(250);
        s.surec = null;
        s.durduruluyor = false;
      } else if (await portAcikMi(s.port)) {
        notlar.push(`${s.baslik} başka bir pencereden açılmış; o pencereyi kapatıp yeniden deneyin.`);
        continue;
      }
      const neden = await this.sesSunucusunuBaslat(s);
      if (neden) notlar.push(neden);
    }
    return notlar;
  }

  // ------------------------------------------------------------------ çıkış

  /** @returns null: kapandı ya da gerek yok; aksi halde hata metni. */
  async flowKapat() {
    const anahtarDosyasi = path.join(this.yol.calisma, "data", "yerel-anahtar");
    if (!fs.existsSync(anahtarDosyasi)) {
      this.gunluk.not("data\\yerel-anahtar yok; Flow kapatma isteği atlandı.");
      return null;
    }
    const anahtar = fs.readFileSync(anahtarDosyasi, "utf8").trim();
    const r = await istek("POST", `${this.panelAdresi}/api/flow/close`, { "x-panel-key": anahtar, origin: this.panelAdresi }, 20000);
    this.gunluk.not(`POST /api/flow/close -> ${r.durum}`);
    if (r.durum === 200 || r.durum === 0) return null;
    try {
      return JSON.parse(r.govde).error || `HTTP ${r.durum}`;
    } catch {
      return `HTTP ${r.durum}`;
    }
  }

  /** Yalnız bu uygulamanın başlattığı süreçleri (süreç ağacıyla) durdurur. */
  async kendiSureclerimiDurdur() {
    this.cikiliyor = true;
    const isler = [];
    for (const s of this.sunucular) {
      if (s.surec && s.surec.exitCode === null) {
        s.durduruluyor = true;
        this.gunluk.not(`${s.baslik} durduruluyor (PID ${s.surec.pid}).`);
        isler.push(agacOldur(s.surec.pid));
      }
    }
    if (this.panel && this.panel.exitCode === null) {
      this.gunluk.not(`Panel durduruluyor (PID ${this.panel.pid}).`);
      isler.push(agacOldur(this.panel.pid));
    }
    await Promise.all(isler);
    this.gunluk.not("Uygulama kapandı.");
  }
}

module.exports = { SurecYoneticisi, portAcikMi, istek };
