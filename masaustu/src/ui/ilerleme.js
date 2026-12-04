"use strict";
const $ = (id) => document.getElementById(id);
const boyut = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} GB` : `${(b / 1048576).toFixed(0)} MB`);
const sure = (sn) => (sn >= 3600 ? `${Math.floor(sn / 3600)} sa ${Math.round((sn % 3600) / 60)} dk` : sn >= 60 ? `${Math.round(sn / 60)} dk` : `${Math.max(1, Math.round(sn))} sn`);

window.ilerleme.durum((d) => {
  if (d.baslik) {
    $("baslik").textContent = d.baslik;
    document.title = d.baslik;
  }
  if (d.aciklama !== undefined) $("aciklama").textContent = d.aciklama;
  if (d.toplam) {
    $("dolu").style.width = `${Math.min(100, (100 * (d.alinan || 0)) / d.toplam).toFixed(1)}%`;
    $("miktar").textContent = `${boyut(d.alinan || 0)} / ${boyut(d.toplam)}`;
  }
  if (d.hiz) {
    const kalan = d.toplam ? (d.toplam - d.alinan) / d.hiz : 0;
    $("hiz").textContent = `${boyut(d.hiz)}/sn${kalan > 0 ? ` · kalan ~${sure(kalan)}` : ""}`;
  } else if (d.mesaj) {
    $("hiz").textContent = d.mesaj;
  }
  if (d.dosya !== undefined) $("dosya").textContent = d.dosya;
  if (d.hata) $("hata").textContent = d.hata;
  if (d.bitti) {
    $("iptal").hidden = true;
    $("kapat").hidden = false;
    $("hiz").textContent = d.hata ? "" : "Tamam";
    if (!d.hata) $("dolu").style.width = "100%";
  }
});

$("iptal").addEventListener("click", () => {
  $("iptal").disabled = true;
  $("iptal").textContent = "Durduruluyor…";
  window.ilerleme.iptal();
});
$("kapat").addEventListener("click", () => window.close());
