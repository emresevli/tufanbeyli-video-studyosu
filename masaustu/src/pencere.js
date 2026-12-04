"use strict";
/**
 * Pencere katmanı: paneli gösteren uygulama penceresi (BrowserWindow). Süreç yöneticisinden bağımsızdır;
 * main.js yalnızca şunları kullanır:
 *   const p = new PanelPenceresi({ port, ikon, durumDosyasi, onTepsiye })
 *   p.goster(yol)      -> pencereyi açar / öne getirir ve panel yolunu ("/", "/sistem") yükler
 *   p.kapatmayaIzinVer()  -> çıkışta "tepsiye küçült" davranışını kapatır
 *   p.pencere          -> BrowserWindow (yoksa null)
 * Dış bağlantılar (YouTube, Google OAuth, Flow, ...) sistem tarayıcısında açılır; localhost:<port> uygulamada kalır.
 */
const { BrowserWindow, Menu, nativeTheme, screen, shell, session, net, app, ipcMain, clipboard } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const BASLIK = "Tufanbeyli Video Stüdyosu";
const ARKA_PLAN = "#0f172a";

class PanelPenceresi {
  constructor({ port, ikon, durumDosyasi, onTepsiye }) {
    this.port = port;
    this.ikon = ikon;
    this.durumDosyasi = durumDosyasi;
    this.onTepsiye = onTepsiye || (() => {});
    this.pencere = null;
    this.kapatilabilir = false;
    this.adresler = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
    this._oturumKur();
    ipcMain.on("panel-tema", (e, tema) => {
      if (this.pencere && e.sender === this.pencere.webContents) {
        nativeTheme.themeSource = tema === "dark" ? "dark" : tema === "light" ? "light" : "system";
      }
    });
  }

  ic(url) {
    try {
      const u = new URL(url);
      return this.adresler.includes(u.origin);
    } catch {
      return false;
    }
  }

  _oturumKur() {
    const ses = session.defaultSession;
    // İndirmeler (zip, mp4): her zaman "Farklı kaydet" penceresi
    ses.on("will-download", (_e, item) => {
      item.setSaveDialogOptions({
        title: "Kaydet",
        buttonLabel: "Kaydet",
        defaultPath: path.join(app.getPath("downloads"), item.getFilename()),
      });
    });
    // Panel kamera/mikrofon vb. istemez
    ses.setPermissionRequestHandler((_wc, izin, cevap) => cevap(izin === "clipboard-sanitized-write" || izin === "fullscreen"));
  }

  _durumOku() {
    try {
      const d = JSON.parse(fs.readFileSync(this.durumDosyasi, "utf8"));
      const alan = screen.getDisplayMatching(d).workArea;
      // Ekran değiştiyse (ör. ikinci monitör çıkarıldı) pencere görünür alana alınır
      const gorunur = d.x + 80 < alan.x + alan.width && d.y + 40 < alan.y + alan.height && d.x + d.width > alan.x + 80 && d.y >= alan.y - 20;
      return gorunur ? d : { width: d.width, height: d.height, maximized: d.maximized };
    } catch {
      const alan = screen.getPrimaryDisplay().workArea;
      return { width: Math.min(1480, alan.width - 40), height: Math.min(940, alan.height - 40), maximized: alan.width < 1500 };
    }
  }

  _durumYaz() {
    if (!this.pencere || this.pencere.isDestroyed()) return;
    const b = this.pencere.getNormalBounds();
    const d = { ...b, maximized: this.pencere.isMaximized() };
    try {
      fs.mkdirSync(path.dirname(this.durumDosyasi), { recursive: true });
      fs.writeFileSync(this.durumDosyasi, JSON.stringify(d));
    } catch {
      /* önemli değil */
    }
  }

  _olustur() {
    const d = this._durumOku();
    const w = new BrowserWindow({
      title: BASLIK,
      icon: this.ikon,
      x: d.x,
      y: d.y,
      width: d.width,
      height: d.height,
      minWidth: 900,
      minHeight: 600,
      show: false,
      backgroundColor: ARKA_PLAN,
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        preload: path.join(__dirname, "panel-preload.js"),
      },
    });
    this.pencere = w;
    if (d.maximized) w.maximize();
    w.once("ready-to-show", () => w.show());
    w.on("page-title-updated", (e) => e.preventDefault());

    let zamanlayici = null;
    const kaydet = () => {
      clearTimeout(zamanlayici);
      zamanlayici = setTimeout(() => this._durumYaz(), 400);
    };
    w.on("resize", kaydet);
    w.on("move", kaydet);
    w.on("close", (e) => {
      this._durumYaz();
      if (!this.kapatilabilir) {
        e.preventDefault();
        w.hide();
        this.onTepsiye();
      }
    });
    w.on("closed", () => {
      this.pencere = null;
    });

    const wc = w.webContents;
    wc.setWindowOpenHandler(({ url }) => {
      this._bagla(url, true);
      return { action: "deny" };
    });
    wc.on("will-navigate", (e, url) => {
      if (this.ic(url) && !this._youtubeIzni(url)) return;
      e.preventDefault();
      this._bagla(url, false);
    });
    wc.on("will-redirect", (e, url) => {
      if (this.ic(url)) return;
      e.preventDefault();
      shell.openExternal(url);
    });
    wc.on("context-menu", (_e, p) => {
      const ogeler = [];
      if (p.isEditable) ogeler.push({ role: "cut", label: "Kes" }, { role: "copy", label: "Kopyala" }, { role: "paste", label: "Yapıştır" }, { type: "separator" }, { role: "selectAll", label: "Tümünü seç" });
      else if (p.selectionText) ogeler.push({ role: "copy", label: "Kopyala" });
      if (p.linkURL && !this.ic(p.linkURL)) ogeler.push({ label: "Bağlantıyı tarayıcıda aç", click: () => shell.openExternal(p.linkURL) });
      // Görsel / video: "Farklı kaydet" (will-download her zaman kaydet penceresi açar)
      if ((p.mediaType === "image" || p.mediaType === "video") && p.srcURL && this.ic(p.srcURL)) {
        if (ogeler.length) ogeler.push({ type: "separator" });
        ogeler.push({ label: p.mediaType === "image" ? "Resmi farklı kaydet…" : "Videoyu farklı kaydet…", click: () => wc.downloadURL(p.srcURL) });
        if (p.mediaType === "image") ogeler.push({ label: "Resmi kopyala", click: () => wc.copyImageAt(p.x, p.y) });
      }
      if (p.linkURL) {
        if (ogeler.length) ogeler.push({ type: "separator" });
        ogeler.push({ label: "Bağlantıyı kopyala", click: () => clipboard.writeText(p.linkURL) });
      }
      // Her yerde: gezinme, yenileme, yakınlaştırma
      const gecmis = wc.navigationHistory;
      if (ogeler.length) ogeler.push({ type: "separator" });
      ogeler.push(
        { label: "Geri", accelerator: "Alt+Left", enabled: gecmis.canGoBack(), click: () => gecmis.goBack() },
        { label: "İleri", accelerator: "Alt+Right", enabled: gecmis.canGoForward(), click: () => gecmis.goForward() },
        { label: "Yenile", accelerator: "F5", click: () => wc.reload() },
        { label: "Tamamen yenile (önbelleksiz)", accelerator: "Ctrl+F5", click: () => wc.reloadIgnoringCache() },
        { type: "separator" },
        { label: "Sayfa adresini kopyala", click: () => clipboard.writeText(wc.getURL()) },
        { type: "separator" },
        { label: "Yakınlaştır", accelerator: "Ctrl+=", click: () => wc.setZoomLevel(Math.min(wc.getZoomLevel() + 0.5, 5)) },
        { label: "Uzaklaştır", accelerator: "Ctrl+-", click: () => wc.setZoomLevel(Math.max(wc.getZoomLevel() - 0.5, -3)) },
        { label: "Gerçek boyut", accelerator: "Ctrl+0", click: () => wc.setZoomLevel(0) },
        { label: w.isFullScreen() ? "Tam ekrandan çık" : "Tam ekran", accelerator: "F11", click: () => w.setFullScreen(!w.isFullScreen()) },
      );
      Menu.buildFromTemplate(ogeler).popup({ window: w });
    });
    // Tarayıcı kısayolları: F5 / Ctrl+R yenile, Ctrl+F5 / Ctrl+Shift+R önbelleksiz, F11 tam ekran, Alt+←/→, Esc tam ekrandan çık
    wc.on("before-input-event", (e, g) => {
      if (g.type !== "keyDown") return;
      const tus = g.key;
      const ctrl = g.control || g.meta;
      let is = null;
      if ((tus === "F5" && ctrl) || (ctrl && g.shift && tus.toLowerCase() === "r")) is = () => wc.reloadIgnoringCache();
      else if (tus === "F5" || (ctrl && !g.shift && tus.toLowerCase() === "r")) is = () => wc.reload();
      else if (tus === "F11") is = () => w.setFullScreen(!w.isFullScreen());
      else if (tus === "Escape" && w.isFullScreen()) is = () => w.setFullScreen(false);
      else if (g.alt && tus === "ArrowLeft") is = () => wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack();
      else if (g.alt && tus === "ArrowRight") is = () => wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward();
      if (!is) return;
      e.preventDefault();
      is();
    });
    // Farenin geri/ileri yan tuşları
    w.on("app-command", (_e, komut) => {
      if (komut === "browser-backward" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
      else if (komut === "browser-forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
      else if (komut === "browser-refresh") wc.reload();
    });
    wc.on("render-process-gone", () => {
      if (!w.isDestroyed()) wc.reload();
    });
  }

  _youtubeIzni(url) {
    try {
      return new URL(url).pathname === "/api/youtube/auth";
    } catch {
      return false;
    }
  }

  /** Bağlantı: panel içi -> bu pencere; YouTube izni -> Google adresi sistem tarayıcısında; dışarısı -> sistem tarayıcısı. */
  _bagla(url, yeniPencere) {
    if (!/^https?:/i.test(url)) return;
    if (this.ic(url)) {
      if (this._youtubeIzni(url)) {
        this._youtubeIzniAc(url);
        return;
      }
      if (yeniPencere && this.pencere) this.pencere.loadURL(url);
      return;
    }
    shell.openExternal(url);
  }

  /**
   * /api/youtube/auth oturum çereziyle burada istenir; dönen Google izin adresi (302) sistem tarayıcısında açılır
   * (Google, gömülü pencerelerde girişi engelliyor). Google, izin sonrası http://localhost:<port>/api/youtube/callback'e döner.
   */
  _youtubeIzniAc(url) {
    const istek = net.request({ url, session: session.defaultSession, useSessionCookies: true, redirect: "manual" });
    istek.on("redirect", (_durum, _yontem, hedef) => {
      istek.abort();
      if (this.ic(hedef)) this.pencere && this.pencere.loadURL(hedef);
      else shell.openExternal(hedef);
    });
    istek.on("response", () => {
      // Yönlendirme yoksa (ör. oturum yok) sayfayı pencerede göster
      if (this.pencere) this.pencere.loadURL(url);
    });
    istek.on("error", () => {});
    istek.end();
  }

  goster(yol = "/") {
    if (!this.pencere || this.pencere.isDestroyed()) this._olustur();
    const w = this.pencere;
    const hedef = `http://localhost:${this.port}${yol}`;
    const simdiki = w.webContents.getURL();
    if (!simdiki || yol !== "/" || !this.ic(simdiki)) w.loadURL(hedef);
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
  }

  kapatmayaIzinVer() {
    this.kapatilabilir = true;
  }
}

module.exports = { PanelPenceresi, BASLIK, ARKA_PLAN };
