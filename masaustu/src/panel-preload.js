"use strict";
// Panel sayfası için önyükleme (sandbox): panelin temasını (html[data-theme]) ana sürece bildirir,
// böylece pencerenin başlık çubuğu panelle aynı açık/koyu temada olur.
// Sayfaya tek köprü açılır (kurulum sihirbazının düğmeleri): window.tufanbeyliMasaustu.sesAraclariniKur() / modelleriIndir().
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("tufanbeyliMasaustu", {
  sesAraclariniKur: () => ipcRenderer.send("ses-araclari-kur"),
  modelleriIndir: () => ipcRenderer.send("ses-modelleri-indir"),
});

function bildir() {
  const t = document.documentElement && document.documentElement.getAttribute("data-theme");
  ipcRenderer.send("panel-tema", t || "system");
}

window.addEventListener("DOMContentLoaded", () => {
  bildir();
  new MutationObserver(bildir).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
});
