"use strict";
/**
 * Otomatik güncelleme (electron-updater, GitHub Releases). Depo tek yerde: package.json build.publish (owner/repo).
 * - Yalnız kurulu (paketlenmiş) uygulamada çalışır; geliştirmede (electron .) hiçbir şey yapmaz.
 * - Açılıştan 1 dk sonra ve 6 saatte bir denetler; yeni sürümü arka planda indirir (blockmap ile yalnız değişen parçalar),
 *   inince "Yeniden başlat ve güncelle" diye sorar. Tepsi › "Güncellemeleri denetle" elle denetler.
 * - Ses bileşenleri (Python, FFmpeg, Chromium) bu yolla güncellenmez: bileşenler.js kendi sürümüne bakar.
 */
const { app, dialog } = require("electron");
const { githubDeposu } = require("./bilesenler");

const ILK_DENETIM_MS = 60 * 1000;
const ARALIK_MS = 6 * 60 * 60 * 1000;

function guncellemeKur({ gunluk, balon, baslik, cikisaHazirla }) {
  let autoUpdater = null;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch (err) {
    gunluk.not(`Güncelleme modülü yüklenemedi: ${err.message || err}`);
  }
  // Depo package.json build.publish'ta yer tutucuyken (GITHUB-KULLANICI-ADI) kapalı: boşuna 404 almasın
  const depo = githubDeposu();
  const etkin = Boolean(autoUpdater) && app.isPackaged && Boolean(depo);
  if (app.isPackaged && !depo) gunluk.not("Otomatik güncelleme kapalı: GitHub deposu ayarlı değil (masaustu/package.json build.publish).");
  let elle = false;
  let indirildi = null;
  let soruluyor = false;

  if (etkin) {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = false; // kurulum yalnız kullanıcı "Yeniden başlat ve güncelle" deyince
    autoUpdater.logger = { info: (m) => gunluk.not(`güncelleme: ${m}`), warn: (m) => gunluk.not(`güncelleme uyarı: ${m}`), error: (m) => gunluk.not(`güncelleme hata: ${m}`), debug: () => {} };
    autoUpdater.on("update-available", (b) => {
      gunluk.not(`Yeni sürüm var: ${b.version}; indiriliyor.`);
      if (elle) balon(`Yeni sürüm ${b.version} indiriliyor. Bitince haber verilecek.`);
    });
    autoUpdater.on("update-not-available", () => {
      if (elle) balon(`Güncel: ${app.getVersion()}`);
      elle = false;
    });
    autoUpdater.on("error", (err) => {
      gunluk.not(`Güncelleme denetimi başarısız: ${String((err && err.message) || err).split("\n")[0]}`);
      if (elle) balon("Güncelleme denetlenemedi. İnternet bağlantısını kontrol edin; ayrıntı: Günlük klasörü.", "warning");
      elle = false;
    });
    autoUpdater.on("update-downloaded", (b) => {
      indirildi = b;
      elle = false;
      sor();
    });
  }

  async function sor() {
    if (!indirildi || soruluyor) return;
    soruluyor = true;
    try {
      const r = await dialog.showMessageBox({
        type: "info",
        title: baslik,
        message: `Yeni sürüm hazır: ${indirildi.version}`,
        detail: `Şu an ${app.getVersion()} çalışıyor. Yeniden başlatınca güncelleme kurulur; çalışan işler (seslendirme, render) durur.`,
        buttons: ["Yeniden başlat ve güncelle", "Sonra"],
        defaultId: 0,
        cancelId: 1,
      });
      if (r.response === 0) {
        await cikisaHazirla();
        autoUpdater.quitAndInstall(false, true);
      } else {
        balon("Güncelleme bekliyor: tepsi › Güncellemeleri denetle ile kurabilirsiniz.");
      }
    } finally {
      soruluyor = false;
    }
  }

  function denetle(elleMi = false) {
    if (!etkin) {
      if (elleMi) balon(!app.isPackaged ? "Geliştirme sürümünde otomatik güncelleme kapalı." : !depo ? "Güncelleme adresi (GitHub deposu) henüz ayarlı değil." : "Güncelleme modülü yok; günlüğe bakın.");
      return;
    }
    if (indirildi) {
      sor();
      return;
    }
    elle = elleMi;
    autoUpdater.checkForUpdates().catch(() => {
      /* "error" olayı günlüğe yazar */
    });
  }

  if (etkin) {
    setTimeout(() => denetle(false), ILK_DENETIM_MS);
    setInterval(() => denetle(false), ARALIK_MS);
  }
  return { denetle, etkin };
}

module.exports = { guncellemeKur };
