"use strict";
/**
 * Tufanbeyli Video Stüdyosu - Electron ana süreci.
 * Katmanlar:  yollar.js (klasörler) · surecler.js (panel + ses sunucuları, pencereden bağımsız)
 *             pencere.js (uygulama penceresi) · bu dosya (tek kopya, açılış, tepsi, menü, çıkış, ses araçları kurulumu)
 */
const { app, BrowserWindow, Menu, Tray, dialog, shell, clipboard, ipcMain } = require("electron");
const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { cozumle, calismaKlasorunuHazirla } = require("./yollar");
const { SurecYoneticisi } = require("./surecler");
const { PanelPenceresi, BASLIK, ARKA_PLAN } = require("./pencere");
const { Gunluk } = require("./gunluk");
const { guncellemeKur } = require("./guncelleme");
const { Bilesenler } = require("./bilesenler");
const { Modeller, MODEL_GRUPLARI } = require("./modeller");

app.setAppUserModelId("com.tufanbeyli.videostudyosu");
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const EKRAN = process.env.TUFANBEYLI_EKRAN_GORUNTUSU || ""; // deneme: ekran görüntülerinin klasörü
const TEST_CIK = process.env.TUFANBEYLI_TEST_CIK === "1"; // deneme: görüntülerden sonra çık

let yol;
let surecler;
let pencere;
let tepsi;
let acilis = null;
let cikiliyor = false;
let basliyor = false;
let kurulumPenceresi = null;
let kurulumSureci = null;
let kurulumCiktisi = "";
let guncelleme = { denetle: () => {} };
let bilesenler;
let modeller;
let ilerlemeIsi = null;
const ayarDosyasi = () => path.join(app.getPath("userData"), "ayarlar.json");
const ikon = (ad) => path.join(yol.varliklar, ad);

function ayarOku() {
  try {
    return JSON.parse(fs.readFileSync(ayarDosyasi(), "utf8"));
  } catch {
    return {};
  }
}
function ayarYaz(a) {
  try {
    fs.mkdirSync(path.dirname(ayarDosyasi()), { recursive: true });
    fs.writeFileSync(ayarDosyasi(), JSON.stringify({ ...ayarOku(), ...a }, null, 2));
  } catch {
    /* önemli değil */
  }
}

/**
 * İlk açılış sihirbazı gerekli mi (src/lib/setup-wizard.ts needsFirstRunWizard ile aynı kural): data/kurulum.json yoksa
 * (yeni bilgisayar) ya da sihirbaz bitirilmemiş ve panel hiç kullanılmamışsa (Flow girişi / ses sunucusu kaydı yok) evet.
 */
function ilkKurulumGerekli() {
  let kayit;
  try {
    kayit = JSON.parse(fs.readFileSync(path.join(yol.calisma, "data", "kurulum.json"), "utf8"));
  } catch {
    return true;
  }
  if (!kayit || typeof kayit !== "object") return true;
  if (kayit.wizardDoneAt) return false;
  return !kayit.flowLoginAt && !kayit.voicestudioOkAt;
}

function balon(icerik, tur = "info") {
  if (tepsi && !tepsi.isDestroyed()) tepsi.displayBalloon({ title: BASLIK, content: icerik, iconType: tur, noSound: tur === "info" });
}

// ------------------------------------------------------------------ açılış penceresi

function acilisGoster() {
  if (acilis && !acilis.isDestroyed()) return acilis;
  acilis = new BrowserWindow({
    width: 520,
    height: 300,
    frame: false,
    resizable: false,
    movable: true,
    center: true,
    show: false,
    skipTaskbar: false,
    alwaysOnTop: true,
    backgroundColor: ARKA_PLAN,
    icon: ikon("uygulama.ico"),
    title: BASLIK,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "ui", "preload.js") },
  });
  acilis.loadFile(path.join(__dirname, "ui", "acilis.html"));
  acilis.once("ready-to-show", () => acilis && acilis.show());
  acilis.on("closed", () => (acilis = null));
  return acilis;
}

function acilisDurum(metin) {
  if (acilis && !acilis.isDestroyed()) acilis.webContents.send("durum", metin);
}

function acilisKapat() {
  if (acilis && !acilis.isDestroyed()) acilis.close();
  acilis = null;
}

// ------------------------------------------------------------------ panel

async function paneliAc(hedefYol = "/", ilk = false) {
  if (cikiliyor) return;
  // İlk açılışta her zaman baslat(): panel açıksa bağlanır ve ses sunucularını da kontrol eder (BASLAT.cmd gibi)
  if (!ilk && (await surecler.panelYanitVeriyor(2500))) {
    pencere.goster(hedefYol);
    return;
  }
  if (basliyor) return;
  basliyor = true;
  const testAcilis = Boolean(EKRAN);
  if (testAcilis || !(await surecler.panelYanitVeriyor(1500))) acilisGoster();
  try {
    const sonuc = await surecler.baslat(acilisDurum);
    if (testAcilis) await ekranGoruntusuAcilis();
    acilisKapat();
    pencere.goster(hedefYol);
    if (sonuc.kurulumKodu) kurulumKoduGoster(sonuc.kurulumKodu);
    else if (sonuc.tur === "baslatildi") balon("Panel hazır. Pencereyi kapatınca program tepside çalışmaya devam eder.");
    if (testAcilis) setTimeout(ekranGoruntusuPencere, 4000);
  } catch (err) {
    acilisKapat();
    surecler.gunluk.not(`HATA: ${String(err.message || err).replace(/\n/g, " ")}`);
    await dialog.showMessageBox({ type: "error", title: BASLIK, message: "Panel açılamadı", detail: `${err.message || err}\n\nGünlük klasörü: ${yol.gunlukKlasoru}` });
    await cik(true);
  } finally {
    basliyor = false;
  }
}

async function kurulumKoduGoster(kod) {
  const r = await dialog.showMessageBox(pencere.pencere || undefined, {
    type: "info",
    title: `${BASLIK} - ilk kurulum`,
    message: `Kurulum kodu: ${kod}`,
    detail: "Panelde yönetici hesabınızı oluştururken bu kodu girin.\n(Kod data\\ilk-kurulum-kodu.txt dosyasında da durur.)",
    buttons: ["Kopyala", "Tamam"],
    defaultId: 0,
    cancelId: 1,
  });
  if (r.response === 0) clipboard.writeText(kod);
}

// ------------------------------------------------------------------ ekran görüntüsü (yalnız deneme)

async function ekranGoruntusuAcilis() {
  if (!acilis) acilisGoster();
  acilisDurum("Panel açılıyor (deneme görüntüsü)");
  await new Promise((r) => setTimeout(r, 2500));
  try {
    const img = await acilis.webContents.capturePage();
    fs.mkdirSync(EKRAN, { recursive: true });
    fs.writeFileSync(path.join(EKRAN, "acilis.png"), img.toPNG());
  } catch (err) {
    surecler.gunluk.not(`Açılış görüntüsü alınamadı: ${err}`);
  }
}

async function ekranGoruntusuPencere() {
  const w = pencere.pencere;
  if (!w) return;
  try {
    const img = await w.webContents.capturePage();
    fs.writeFileSync(path.join(EKRAN, "pencere-icerik.png"), img.toPNG());
    // Başlık çubuğuyla birlikte: ekrandan kopyala
    const b = w.getBounds();
    const cikti = path.join(EKRAN, "pencere.png");
    const ps = `Add-Type -AssemblyName System.Drawing; $b=New-Object Drawing.Bitmap ${b.width},${b.height}; $g=[Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(${b.x},${b.y},0,0,$b.Size); $b.Save('${cikti.replace(/'/g, "''")}')`;
    w.setAlwaysOnTop(true);
    w.focus();
    await new Promise((r) => setTimeout(r, 800));
    await new Promise((r) => execFile("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true }, () => r()));
    w.setAlwaysOnTop(false);
  } catch (err) {
    surecler.gunluk.not(`Pencere görüntüsü alınamadı: ${err}`);
  }
  if (TEST_CIK) await cik(true);
}

// ------------------------------------------------------------------ ses araçları kurulumu (ayrı pencere, gizli PowerShell)

function kurulumBetigi() {
  const paketli = yol.kurulumBetigi;
  return fs.existsSync(paketli) ? paketli : yol.kurulumBetigiGelistirme;
}
function eklerKlasoru() {
  const paketli = path.join(yol.paket, "araclar-ekleri");
  return fs.existsSync(paketli) ? paketli : path.join(yol.varliklar, "..", "ses-araclari");
}

function kurulumPenceresiAc() {
  if (kurulumPenceresi && !kurulumPenceresi.isDestroyed()) {
    kurulumPenceresi.show();
    kurulumPenceresi.focus();
    return;
  }
  kurulumPenceresi = new BrowserWindow({
    width: 980,
    height: 660,
    title: "Ses araçlarını kur",
    icon: ikon("uygulama.ico"),
    backgroundColor: ARKA_PLAN,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "ui", "preload.js") },
  });
  kurulumPenceresi.setMenu(null);
  kurulumPenceresi.loadFile(path.join(__dirname, "ui", "kurulum.html"));
  kurulumPenceresi.on("closed", () => (kurulumPenceresi = null));
}

function kurulumGonder(kanal, veri) {
  if (kurulumPenceresi && !kurulumPenceresi.isDestroyed()) kurulumPenceresi.webContents.send(kanal, veri);
}

ipcMain.handle("kurulum-bilgi", () => ({ calisiyor: Boolean(kurulumSureci), cikti: kurulumCiktisi }));
ipcMain.handle("kurulum-gunluk", () => shell.openPath(yol.gunlukKlasoru));
ipcMain.handle("kurulum-durdur", () => {
  if (kurulumSureci) execFile("taskkill.exe", ["/PID", String(kurulumSureci.pid), "/T", "/F"], { windowsHide: true }, () => {});
  return true;
});
ipcMain.handle("kurulum-baslat", (_e, secim) => {
  if (kurulumSureci) return { ok: false, hata: "Kurulum zaten çalışıyor" };
  const betik = kurulumBetigi();
  if (!fs.existsSync(betik)) return { ok: false, hata: `Kurulum betiği yok: ${betik}` };
  const izinli = (liste, gecerli) => (Array.isArray(liste) ? liste.filter((x) => gecerli.includes(x)) : []);
  const args = [
    "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", betik,
    "-VeriKlasoru", yol.calisma,
    "-EklerKlasoru", eklerKlasoru(),
    "-Onkosullar", izinli(secim.onkosul, ["ffmpeg", "chrome", "git", "uv"]).join(",") || "yok",
    "-Araclar", izinli(secim.araclar, ["chatterbox", "seedvc"]).join(",") || "yok",
  ];
  if (secim.modeller) args.push("-ModelleriIndir");
  if (secim.kuru) args.push("-KuruCalisma");
  const g = new Gunluk(yol.gunlukKlasoru, "ses-araclari-kur");
  g.yaz("");
  g.not(`powershell ${args.slice(5).join(" ")}`);
  kurulumCiktisi = "";
  kurulumSureci = spawn("powershell.exe", args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PATH: surecler.yolPath } });
  const satirla = (akis) => {
    let tampon = "";
    akis.setEncoding("utf8");
    akis.on("data", (p) => {
      tampon += p;
      const satirlar = tampon.split(/\r?\n/);
      tampon = satirlar.pop() ?? "";
      for (const s of satirlar) {
        g.yaz(s);
        kurulumCiktisi += s + "\n";
        kurulumGonder("kurulum-satir", s);
      }
    });
  };
  satirla(kurulumSureci.stdout);
  satirla(kurulumSureci.stderr);
  kurulumSureci.on("close", async (kod) => {
    g.not(`Bitti (kod ${kod}).`);
    kurulumSureci = null;
    kurulumGonder("kurulum-bitti", kod);
    if (secim.kuru) return;
    await surecler.pathTazele();
    // Yeni kurulan sunucular hemen açılsın: sihirbazın "Chatterbox ses sunucusu" adımı kendiliğinden tamamlanır
    if (kod === 0) {
      const notlar = await surecler.sesSunuculariniBaslat();
      if (notlar.length) g.not(`Ses sunucuları: ${notlar.join("; ")}`);
    }
  });
  return { ok: true };
});

// ------------------------------------------------------------------ bileşenler ve ses modelleri (ilerleme penceresi)

/** Bileşen ve model klasörlerinin kökü: %LOCALAPPDATA%\TufanbeyliStudyo (deneme: TUFANBEYLI_BILESEN_KOKU). */
function veriKoku() {
  return process.env.TUFANBEYLI_BILESEN_KOKU || path.join(process.env.LOCALAPPDATA || app.getPath("appData"), "TufanbeyliStudyo");
}

function yediZipYolu() {
  return app.isPackaged ? path.join(process.resourcesPath, "7za.exe") : path.join(__dirname, "..", "build", "araclar", "7za.exe");
}

/**
 * Uzun bir indirme işini kendi ilerleme penceresinde yürütür (aynı anda bir iş). is(gonder, kontrol) → hata listesi.
 * Pencereyi kapatmak işi durdurur; yeniden başlatınca kaldığı yerden devam eder.
 */
async function ilerlemeIsiCalistir({ baslik, aciklama, is }) {
  if (ilerlemeIsi) {
    ilerlemeIsi.pencere.show();
    ilerlemeIsi.pencere.focus();
    return ilerlemeIsi.sonuc;
  }
  const w = new BrowserWindow({
    width: 580,
    height: 310,
    resizable: false,
    maximizable: false,
    title: baslik,
    icon: ikon("uygulama.ico"),
    backgroundColor: ARKA_PLAN,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "ui", "preload.js") },
  });
  w.setMenu(null);
  const kontrol = { iptal: false };
  const gonder = (d) => {
    if (!w.isDestroyed()) w.webContents.send("ilerleme", d);
  };
  w.on("close", () => {
    kontrol.iptal = true;
  });
  await w.loadFile(path.join(__dirname, "ui", "ilerleme.html"));
  gonder({ baslik, aciklama });
  const sonuc = (async () => {
    let hatalar;
    try {
      hatalar = await is(gonder, kontrol);
    } catch (err) {
      hatalar = [String((err && err.message) || err)];
    }
    gonder({ bitti: true, baslik: hatalar.length ? `${baslik}: tamamlanamadı` : `${baslik}: tamam`, hata: hatalar.join("\n") });
    ilerlemeIsi = null;
    return hatalar;
  })();
  ilerlemeIsi = { pencere: w, sonuc, kontrol };
  return sonuc;
}

ipcMain.on("ilerleme-iptal", () => {
  if (ilerlemeIsi) ilerlemeIsi.kontrol.iptal = true;
});

const gb = (b) => `${(b / 1073741824).toFixed(1)} GB`;

/** Eksik bileşenleri (Python + ses sunucuları, FFmpeg) hazırlar; bitince ses sunucularını açar. */
async function bilesenleriHazirla() {
  const eksik = bilesenler.eksikler();
  if (!eksik.length) return [];
  const boyut = eksik.reduce((a, b) => a + b.parcalar.reduce((x, p) => x + p.boyut, 0), 0);
  const hatalar = await ilerlemeIsiCalistir({
    baslik: "Ses bileşenleri",
    aciklama: `${eksik.map((b) => b.aciklama || b.id).join(" · ")} (${gb(boyut)}). Kurulum dosyasının yanında yoksa internetten iner; yarıda kalırsa kaldığı yerden devam eder.`,
    is: (gonder, kontrol) =>
      bilesenler.hazirla((d) => gonder({ alinan: d.alinan, toplam: d.toplam, hiz: d.asama === "indiriliyor" ? d.hiz : 0, mesaj: d.mesaj, dosya: d.bilesen }), kontrol),
  });
  await surecler.pathTazele();
  surecler.bilesenDosyasiniYaz();
  if (!hatalar.length) await surecler.sesSunuculariniBaslat();
  return hatalar;
}

/** Ses modellerini (Chatterbox + Seed-VC) Hugging Face'ten indirir; bitince ses sunucularını açar. */
async function modelleriIndir() {
  const d = modeller.durum();
  const eksik = MODEL_GRUPLARI.filter((g) => !d[g].hazir);
  if (!eksik.length) {
    balon("Ses modelleri zaten hazır.");
    return [];
  }
  const boyut = eksik.reduce((a, g) => a + d[g].boyut, 0);
  const hatalar = await ilerlemeIsiCalistir({
    baslik: "Ses modelleri",
    aciklama: `Chatterbox (seslendirme) ve Seed-VC (aksan düzeltme) modelleri, ${gb(boyut)}. Hugging Face'ten iner, sha256 ile doğrulanır; yarıda kalırsa kaldığı yerden devam eder.`,
    is: (gonder, kontrol) => modeller.indir(eksik, (x) => gonder({ alinan: x.alinan, toplam: x.toplam, hiz: x.hiz, dosya: x.dosya }), kontrol),
  });
  if (!hatalar.length) await surecler.sesSunuculariniBaslat();
  return hatalar;
}

/** Bileşen kurulumu olan uygulamada "Ses araçlarını kur" = bileşenleri hazırla; yoksa eski (winget/uv) kurulum penceresi. */
function sesAraclariniKur() {
  if (bilesenler && bilesenler.liste.length) {
    if (bilesenler.eksikler().length) bilesenleriHazirla();
    else if (modeller && MODEL_GRUPLARI.some((g) => !modeller.durum()[g].hazir)) {
      // Bileşenler hazır ama modeller inmemiş: düğme boşa gitmesin, modelleri indir (sihirbaz eski durumu gösteriyor olabilir)
      surecler.bilesenDosyasiniYaz();
      modelleriIndir();
    } else {
      surecler.bilesenDosyasiniYaz();
      balon("Ses bileşenleri hazır.");
    }
    return;
  }
  kurulumPenceresiAc();
}

// Kurulum sihirbazının düğmeleri (panel-preload.js). Yalnız panel penceresinden kabul edilir.
const panelden = (e) => Boolean(pencere && pencere.pencere && e.sender === pencere.pencere.webContents);
ipcMain.on("ses-araclari-kur", (e) => {
  if (panelden(e)) sesAraclariniKur();
});
ipcMain.on("ses-modelleri-indir", (e) => {
  if (panelden(e)) modelleriIndir();
});

// ------------------------------------------------------------------ menü ve tepsi

function sesleriYenidenBaslat() {
  surecler.sesSunuculariniYenidenBaslat().then((notlar) => {
    if (notlar.length) balon(notlar.join("\n"), "warning");
    else balon("Ses sunucuları yeniden başlatılıyor; model yüklenmesi 1-2 dakika sürer.");
  });
}

function gunlukKlasoru() {
  fs.mkdirSync(yol.gunlukKlasoru, { recursive: true });
  shell.openPath(yol.gunlukKlasoru);
}

function uygulamaMenusu() {
  return Menu.buildFromTemplate([
    {
      label: "Uygulama",
      submenu: [
        { label: "Paneli aç", click: () => paneliAc("/") },
        { label: "Sistem", click: () => paneliAc("/sistem") },
        { label: "Kurulum sihirbazı", click: () => paneliAc("/setup") },
        { type: "separator" },
        { label: "Ses sunucularını yeniden başlat", click: sesleriYenidenBaslat },
        { label: "Ses araçlarını kur…", click: sesAraclariniKur },
        { label: "Ses modellerini indir…", click: () => modelleriIndir() },
        { label: "Güncellemeleri denetle", click: () => guncelleme.denetle(true) },
        { label: "Günlük klasörü", click: gunlukKlasoru },
        { label: "Veri klasörü", click: () => shell.openPath(yol.calisma) },
        { type: "separator" },
        { label: "Çıkış", accelerator: "Ctrl+Q", click: () => cik(false) },
      ],
    },
    {
      label: "Görünüm",
      submenu: [
        { role: "reload", label: "Yenile" },
        { role: "forceReload", label: "Tamamen yenile" },
        { type: "separator" },
        { label: "Geri", accelerator: "Alt+Left", click: () => pencere.pencere && pencere.pencere.webContents.navigationHistory.goBack() },
        { label: "İleri", accelerator: "Alt+Right", click: () => pencere.pencere && pencere.pencere.webContents.navigationHistory.goForward() },
        { type: "separator" },
        { role: "zoomIn", label: "Yakınlaştır" },
        { role: "zoomOut", label: "Uzaklaştır" },
        { role: "resetZoom", label: "Gerçek boyut" },
        { role: "togglefullscreen", label: "Tam ekran" },
        { type: "separator" },
        { role: "toggleDevTools", label: "Geliştirici araçları" },
      ],
    },
  ]);
}

function tepsiKur() {
  tepsi = new Tray(ikon("tepsi.ico"));
  tepsi.setToolTip(BASLIK);
  tepsi.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Paneli aç", click: () => paneliAc("/") },
      { label: "Sistem", click: () => paneliAc("/sistem") },
      { label: "Kurulum sihirbazı", click: () => paneliAc("/setup") },
      { type: "separator" },
      { label: "Ses sunucularını yeniden başlat", click: sesleriYenidenBaslat },
      { label: "Ses araçlarını kur…", click: sesAraclariniKur },
        { label: "Ses modellerini indir…", click: () => modelleriIndir() },
      { label: "Güncellemeleri denetle", click: () => guncelleme.denetle(true) },
      { label: "Günlük klasörü", click: gunlukKlasoru },
      { type: "separator" },
      { label: "Çıkış", click: () => cik(false) },
    ])
  );
  tepsi.on("click", () => paneliAc("/"));
  tepsi.on("double-click", () => paneliAc("/"));
}

// ------------------------------------------------------------------ çıkış

async function cik(sessiz) {
  if (cikiliyor) return;
  if (!sessiz && surecler.panelBizim) {
    const r = await dialog.showMessageBox({
      type: "question",
      title: BASLIK,
      message: "Program kapatılsın mı?",
      detail: "Panel ve bu programın açtığı ses sunucuları kapanacak. Çalışan işler durur.",
      buttons: ["Kapat", "Vazgeç"],
      defaultId: 1,
      cancelId: 1,
    });
    if (r.response !== 0) return;
  }
  if (surecler.panelBizim) {
    const hata = await surecler.flowKapat();
    if (hata && !sessiz) {
      const r = await dialog.showMessageBox({
        type: "warning",
        title: BASLIK,
        message: "Flow tarayıcısı kapatılamadı",
        detail: `${hata}\n\nYine de kapatılsın mı?`,
        buttons: ["Kapat", "Vazgeç"],
        defaultId: 1,
        cancelId: 1,
      });
      if (r.response !== 0) return;
    }
  }
  await cikisaHazirla({ flowKapat: false }); // Flow yukarıda kapatıldı
  app.exit(0);
}

/** Çıkış ve güncelleme kurulumu öncesi: yalnız bu uygulamanın başlattığı süreçleri kapatır. */
async function cikisaHazirla({ flowKapat = true } = {}) {
  if (flowKapat && !cikiliyor && surecler.panelBizim) await surecler.flowKapat();
  cikiliyor = true;
  if (kurulumSureci) execFile("taskkill.exe", ["/PID", String(kurulumSureci.pid), "/T", "/F"], { windowsHide: true }, () => {});
  await surecler.kendiSureclerimiDurdur();
  if (pencere) pencere.kapatmayaIzinVer();
  if (tepsi) tepsi.destroy();
}

// ------------------------------------------------------------------ başlangıç

app.on("second-instance", (_e, argv) => {
  paneliAc(argv.includes("--sistem") ? "/sistem" : "/");
});
app.on("window-all-closed", () => {
  /* tepside çalışmaya devam */
});
app.on("before-quit", (e) => {
  if (!cikiliyor) {
    e.preventDefault();
    cik(false);
  }
});

app.whenReady().then(async () => {
  yol = cozumle(app);
  const g = new Gunluk(yol.gunlukKlasoru, "baslatici");
  g.not(`Uygulama açıldı (Electron ${process.versions.electron}, Node ${process.versions.node}). Panel: ${yol.paket}  Veri: ${yol.calisma}`);
  try {
    calismaKlasorunuHazirla(yol, app.getVersion(), (m) => g.not(m));
  } catch (err) {
    g.not(`Çalışma klasörü hazırlanamadı: ${err}`);
    dialog.showErrorBox(BASLIK, `Veri klasörü hazırlanamadı:\n${yol.calisma}\n\n${err.message || err}`);
    app.exit(1);
    return;
  }
  bilesenler = new Bilesenler({ kok: path.join(veriKoku(), "bilesenler"), varliklar: yol.varliklar, yediZip: yediZipYolu(), gunluk: g });
  bilesenler.bekleyenAcilislariTamamla();
  modeller = new Modeller({ kok: path.join(veriKoku(), "modeller"), varliklar: yol.varliklar, gunluk: g });
  surecler = new SurecYoneticisi(yol, undefined, { bilesenler, modeller });
  surecler.on("uyari", (m) => balon(m, "warning"));
  surecler.on("panelKapandi", () => balon("Panel beklenmedik şekilde kapandı. 'Paneli aç' yeniden başlatır. Ayrıntı: Günlük klasörü.", "error"));

  Menu.setApplicationMenu(uygulamaMenusu());
  tepsiKur();
  guncelleme = guncellemeKur({ gunluk: g, balon, baslik: BASLIK, cikisaHazirla });
  pencere = new PanelPenceresi({
    port: surecler.port,
    ikon: ikon("uygulama.ico"),
    durumDosyasi: path.join(app.getPath("userData"), "pencere-durumu.json"),
    onTepsiye: () => {
      if (!ayarOku().tepsiBalonuGosterildi) {
        balon("Program tepside çalışmaya devam ediyor. Kapatmak için simgeye sağ tıklayıp Çıkış'ı seçin.");
        ayarYaz({ tepsiBalonuGosterildi: true });
      }
    },
  });
  // Yeni bilgisayarda ilk açılış: kurulum sihirbazı (henüz hesap yoksa panel önce ilk yönetici formunu, sonra sihirbazı açar)
  const ilkYol = process.argv.includes("--sistem") ? "/sistem" : ilkKurulumGerekli() ? "/setup?ilk=1" : "/";
  if (ilkYol.startsWith("/setup")) g.not("Kurulum sihirbazı açılıyor (ilk açılış).");
  await paneliAc(ilkYol, true);
  if (app.isPackaged && bilesenler.liste.length && bilesenler.eksikler().length) {
    g.not(`Eksik bileşenler: ${bilesenler.eksikler().map((b) => b.id).join(", ")}`);
    bilesenleriHazirla();
  }
});
