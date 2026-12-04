"use strict";
// Uygulamanın kendi sayfaları (açılış, ses araçları kurulumu) için dar köprü.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("acilis", {
  durum: (cb) => ipcRenderer.on("durum", (_e, metin) => cb(String(metin))),
});

contextBridge.exposeInMainWorld("ilerleme", {
  durum: (cb) => ipcRenderer.on("ilerleme", (_e, d) => cb(d)),
  iptal: () => ipcRenderer.send("ilerleme-iptal"),
});

contextBridge.exposeInMainWorld("kurulum", {
  bilgi: () => ipcRenderer.invoke("kurulum-bilgi"),
  baslat: (secim) => ipcRenderer.invoke("kurulum-baslat", secim),
  durdur: () => ipcRenderer.invoke("kurulum-durdur"),
  gunlukAc: () => ipcRenderer.invoke("kurulum-gunluk"),
  satir: (cb) => ipcRenderer.on("kurulum-satir", (_e, s) => cb(String(s))),
  bitti: (cb) => ipcRenderer.on("kurulum-bitti", (_e, kod) => cb(kod)),
});
