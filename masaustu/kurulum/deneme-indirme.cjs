"use strict";
/**
 * İndirici denemesi (yalnız küçük dosyalar): electron kurulum/deneme-indirme.cjs <hedef klasör>
 * modeller.json'dan 4 MB altındaki dosyaları indirir; ilk dosyayı %40'ta kesip kaldığı yerden devam ettirir,
 * sha256 doğrular, HF önbellek düzenini (snapshots + refs/main) ve grup işaretini kontrol eder.
 */
const fs = require("node:fs");
const path = require("node:path");
const { app } = require("electron");
const { indir } = require("../src/indirme");
const { Modeller } = require("../src/modeller");

const hedefKok = path.resolve(process.argv[2] || path.join(__dirname, "..", "build", "deneme-indirme"));
const gunluk = { not: (m) => console.log(`  [günlük] ${m}`) };

app.whenReady().then(async () => {
  try {
    const varliklar = path.join(__dirname, "..", "varliklar");
    const tam = JSON.parse(fs.readFileSync(path.join(varliklar, "modeller.json"), "utf8"));
    const kucuk = tam.dosyalar.filter((f) => f.boyut < 4 * 1048576);
    const gecici = path.join(hedefKok, "liste");
    fs.mkdirSync(gecici, { recursive: true });
    // Deneme listesi: yalnız küçük dosyalar, tek grup
    fs.writeFileSync(path.join(gecici, "modeller.json"), JSON.stringify({ surum: 99, dosyalar: kucuk.map((f) => ({ ...f, grup: "seedvc" })) }));
    const m = new Modeller({ kok: path.join(hedefKok, "modeller"), varliklar: gecici, gunluk });
    console.log(`${kucuk.length} küçük dosya, ${(kucuk.reduce((a, f) => a + f.boyut, 0) / 1048576).toFixed(1)} MB`);

    // 1) Yarıda kesme + devam: en büyük küçük dosya
    const ilk = [...kucuk].sort((a, b) => b.boyut - a.boyut)[0];
    const url = `https://huggingface.co/${ilk.depo}/resolve/${ilk.rev}/${ilk.yol}`;
    const hedef = m.hedefYol({ ...ilk, grup: "seedvc" });
    const kontrol = { iptal: false };
    let kesildi = false;
    try {
      await indir({ url, hedef, boyut: ilk.boyut, sha256: ilk.sha256, kontrol, ilerleme: (d) => { if (d.alinan > ilk.boyut * 0.4) kontrol.iptal = true; } });
    } catch (err) {
      kesildi = /İptal/.test(String(err.message));
    }
    const parca = `${hedef}.part`;
    const yarim = fs.existsSync(parca) ? fs.statSync(parca).size : 0;
    console.log(`Kesme: ${kesildi ? "evet" : "HAYIR"}, yarım parça ${yarim} / ${ilk.boyut} bayt`);

    // 2) Tüm grup (ilk dosya kaldığı yerden devam eder)
    const t0 = Date.now();
    const hatalar = await m.indir(["seedvc"], () => {});
    console.log(`Grup indirmesi: ${hatalar.length ? "HATA " + hatalar.join("; ") : "tamam"} (${((Date.now() - t0) / 1000).toFixed(1)} sn)`);
    console.log(`İşaret: ${m.hazirMi("seedvc") ? "var" : "YOK"}; ilk dosya: ${fs.existsSync(hedef) ? fs.statSync(hedef).size : 0} bayt`);
    const refs = path.join(m.depoKlasoru(ilk), "refs", "main");
    console.log(`refs/main: ${fs.existsSync(refs) ? fs.readFileSync(refs, "utf8") : "YOK"} (beklenen ${ilk.rev})`);

    // 3) Bozuk dosya: sha256 uyuşmazlığı yakalanmalı
    const bozukHedef = path.join(hedefKok, "bozuk", "x.json");
    let bozukYakalandi = false;
    try {
      await indir({ url, hedef: bozukHedef, boyut: ilk.boyut, sha256: "0".repeat(64) });
    } catch (err) {
      bozukYakalandi = /sha256/.test(String(err.message));
    }
    console.log(`Bozuk sha256 yakalandı: ${bozukYakalandi ? "evet" : "HAYIR"}`);
  } catch (err) {
    console.error("DENEME HATASI:", err);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
