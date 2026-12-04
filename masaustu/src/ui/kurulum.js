"use strict";
const $ = (id) => document.getElementById(id);
const cikti = $("cikti");
const durum = $("durum");
let calisiyor = false;

function secim(kuru) {
  const onkosul = ["ffmpeg", "chrome", "git", "uv"].filter((k) => $(k).checked);
  const araclar = ["chatterbox", "seedvc"].filter((k) => $(k).checked);
  return { onkosul, araclar, modeller: $("modeller").checked, kuru };
}

function kilit(v) {
  calisiyor = v;
  for (const id of ["kontrol", "kur"]) $(id).disabled = v;
  $("durdur").disabled = !v;
}

async function baslat(kuru) {
  if (calisiyor) return;
  cikti.textContent = "";
  kilit(true);
  durum.textContent = kuru ? "Kontrol ediliyor (hiçbir şey kurulmaz)…" : "Kuruluyor… Pencereyi kapatabilirsiniz; kurulum arka planda sürer.";
  const r = await window.kurulum.baslat(secim(kuru));
  if (!r.ok) {
    kilit(false);
    durum.textContent = r.hata || "Başlatılamadı";
  }
}

window.kurulum.satir((s) => {
  cikti.textContent += s + "\n";
  cikti.scrollTop = cikti.scrollHeight;
});
window.kurulum.bitti((kod) => {
  kilit(false);
  durum.textContent = kod === 0 ? "Bitti. Ses sunucuları menüden 'Ses sunucularını yeniden başlat' ile açılır." : `Bazı adımlar tamamlanamadı (kod ${kod}). Yeniden 'Kur' demek kaldığı yerden sürdürür.`;
});

$("kontrol").onclick = () => baslat(true);
$("kur").onclick = () => baslat(false);
$("durdur").onclick = () => window.kurulum.durdur();
$("gunlukAc").onclick = () => window.kurulum.gunlukAc();

window.kurulum.bilgi().then((b) => {
  if (b.calisiyor) {
    kilit(true);
    durum.textContent = "Kurulum sürüyor…";
    cikti.textContent = b.cikti || "";
  } else {
    baslat(true);
  }
});
