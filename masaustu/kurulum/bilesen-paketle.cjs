"use strict";
/**
 * Bileşen paketleri: masaustu/build/bilesenler/<id> klasörlerini 7z parçalarına (en çok 1900 MB; GitHub sürüm eki sınırı 2 GB)
 * sıkıştırır, sha256'larını masaustu/varliklar/bilesenler.json'a yazar ve üçüncü taraf lisanslarını toplar.
 *   node masaustu/kurulum/bilesen-paketle.cjs [--yalniz python|ffmpeg] [--hizli] [--nsh]
 * Çıktı: masaustu/dist/bilesenler/<etiket>.7z.001 ...  (Setup.exe ile aynı klasöre konur; NSIS kurarken açar)
 * Güvenlik: bileşen klasöründe bağlantı (junction/symlink) varsa durur — modeller ya da kullanıcı sesleri pakete girmesin.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const MASAUSTU = path.join(__dirname, "..");
const KAYNAK = path.join(MASAUSTU, "build", "bilesenler");
const CIKTI = path.join(MASAUSTU, "dist", "bilesenler");
const YEDIZIP = path.join(MASAUSTU, "build", "araclar", "7za.exe");
const LISTE_DOSYASI = path.join(MASAUSTU, "varliklar", "bilesenler.json");

// Sürüm değişince yalnız o bileşen yeniden iner (uygulama güncellemesinden bağımsız)
const BILESENLER = [
  { id: "python", surum: "py311-cu126-1", aciklama: "Python 3.11 + PyTorch 2.6 (CUDA 12.6) + Chatterbox + Seed-VC sunucuları" },
  { id: "ffmpeg", surum: "9.0.2-1", aciklama: "FFmpeg 9.0.2 (ffmpeg.exe, ffprobe.exe)" },
  // 24.10.2026: Türkçe telaffuz denetimi. python bileşeninin python'uyla çalışır (katman PYTHONPATH ile), model içinde.
  { id: "whisper", surum: "fw-small-1", aciklama: "Türkçe telaffuz denetimi: faster-whisper 1.2.1 + small modeli (CPU)" },
];

const arg = process.argv.slice(2);
const yalniz = arg.includes("--yalniz") ? arg[arg.indexOf("--yalniz") + 1] : null;
const seviye = arg.includes("--hizli") ? "-mx=1" : "-mx=5";
const yalnizNsh = arg.includes("--nsh"); // sıkıştırmadan yalnız varliklar/bilesenler.nsh

function baglantiAra(klasor) {
  const bulunan = [];
  const yigin = [klasor];
  while (yigin.length) {
    const d = yigin.pop();
    for (const g of fs.readdirSync(d, { withFileTypes: true })) {
      const tam = path.join(d, g.name);
      if (fs.lstatSync(tam).isSymbolicLink()) bulunan.push(tam);
      else if (g.isDirectory()) yigin.push(tam);
    }
  }
  return bulunan;
}

function sha256(dosya) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(dosya, "r");
  const t = Buffer.alloc(8 * 1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, t, 0, t.length, null)) > 0) h.update(t.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest("hex");
}

function oku(p) {
  try {
    return fs.readFileSync(p, "utf8").trim();
  } catch {
    return "(dosya bulunamadı)";
  }
}

function lisansMetni(id, kok) {
  const ayrac = "\n\n" + "=".repeat(78) + "\n";
  const bolum = (baslik, govde) => `${ayrac}${baslik}${ayrac.slice(0, 80)}\n${govde}`;
  const giris = `Tufanbeyli Video Stüdyosu - üçüncü taraf bileşenleri ve lisansları (${id})
Bu bileşen değiştirilmemiş açık kaynak yazılımlar içerir. Her paketin tam lisansı kendi klasöründedir
(Python paketleri: python\\Lib\\site-packages\\<paket>.dist-info\\ içinde LICENSE / licenses).`;
  if (id === "whisper") {
    const kt = path.join(kok, "katman");
    return (
      giris.replace("python\\Lib\\site-packages", "katman") +
      bolum("faster-whisper 1.2.1 (SYSTRAN) - MIT", `Kaynak: https://github.com/SYSTRAN/faster-whisper\n\n${oku(path.join(kt, "faster_whisper-1.2.1.dist-info", "LICENSE"))}`) +
      bolum("CTranslate2 (OpenNMT) - MIT", "Kaynak: https://github.com/OpenNMT/CTranslate2 (lisans: katman\\ctranslate2-*.dist-info)") +
      bolum("PyAV - BSD-3-Clause (FFmpeg kitaplıkları LGPL)", "Kaynak: https://github.com/PyAV-Org/PyAV (lisans: katman\\av-*.dist-info, av.libs)") +
      bolum("ONNX Runtime (Microsoft) - MIT", "Kaynak: https://github.com/microsoft/onnxruntime (lisans: katman\\onnxruntime-*.dist-info)") +
      bolum("Model: Systran/faster-whisper-small - MIT", "https://huggingface.co/Systran/faster-whisper-small (OpenAI Whisper small'un CTranslate2 dönüşümü, MIT)")
    );
  }
  if (id === "ffmpeg") {
    return (
      giris +
      bolum("FFmpeg 9.0.2 (GNU GPL v3) - ffmpeg.exe, ffprobe.exe", `${oku(path.join(kok, "KAYNAK.txt"))}\n\n${oku(path.join(kok, "LICENSE.txt"))}`)
    );
  }
  const sp = path.join(kok, "python", "Lib", "site-packages");
  return (
    giris +
    bolum("Python 3.11.16 (PSF License)", oku(path.join(kok, "python", "LICENSE.txt"))) +
    bolum(
      "PyTorch 2.6.0+cu126 (BSD-3-Clause) ve NVIDIA CUDA çalışma kitaplıkları",
      `PyTorch tekerleği CUDA 12.6 çalışma kitaplıklarını (cuBLAS, cuDNN vb.) içerir; bunlar NVIDIA'nın yeniden dağıtım koşullarıyla gelir:
https://docs.nvidia.com/cuda/eula/ ve https://docs.nvidia.com/deeplearning/cudnn/latest/reference/eula.html\n\n${oku(path.join(sp, "torch-2.6.0+cu126.dist-info", "LICENSE"))}\n\n${oku(path.join(sp, "torch-2.6.0+cu126.dist-info", "NOTICE"))}`
    ) +
    bolum("Chatterbox (Resemble AI) - MIT", `Kaynak: https://github.com/resemble-ai/chatterbox\nArayüz/sunucu temeli: https://github.com/actepukc/chatterbox-tts-ui\n\n${oku(path.join(kok, "chatterbox", "LICENSE"))}`) +
    bolum(
      "Seed-VC (Plachtaa) - GNU GPL v3",
      `Kaynak: https://github.com/Plachtaa/seed-vc (commit 51383ef). Bu bileşenin seed-vc\\ klasörü, kullanılan Seed-VC kaynak
kodunu (modules\\, configs\\, hf_utils.py) değiştirilmemiş olarak ve Tufanbeyli sunucu dosyasını (tufanbeyli_seedvc_server.py,
GPL v3 ile uyumlu olarak aynı lisansla) kaynak kodu hâlinde içerir.\n\n${oku(path.join(kok, "seed-vc", "LICENSE"))}`
    ) +
    bolum(
      "Ses modelleri (bu pakette YOK; ilk açılışta Hugging Face'ten iner)",
      "ResembleAI/chatterbox, Plachta/Seed-VC, Plachta/ASTRAL-quantization, funasr/campplus, facebook/hubert-large-ll60k,\nnvidia/bigvgan_v2_22khz_80band_256x, openai/whisper-small - her biri kendi model kartındaki lisansla (huggingface.co/<depo>)."
    )
  );
}

fs.mkdirSync(CIKTI, { recursive: true });
let liste = { bilesenler: [] };
try {
  liste = JSON.parse(fs.readFileSync(LISTE_DOSYASI, "utf8"));
} catch {
  /* ilk kez */
}

for (const b of BILESENLER) {
  if (yalnizNsh || (yalniz && b.id !== yalniz)) continue;
  const kok = path.join(KAYNAK, b.id);
  if (!fs.existsSync(kok)) throw new Error(`Bileşen klasörü yok: ${kok}`);
  const baglantilar = baglantiAra(kok);
  if (baglantilar.length) throw new Error(`Bileşende bağlantı var (pakete girmemeli):\n  ${baglantilar.join("\n  ")}`);
  fs.writeFileSync(path.join(kok, "ucuncu-taraf-lisanslar.txt"), lisansMetni(b.id, kok) + "\n", "utf8");

  const etiket = `bilesen-${b.id}-${b.surum}`;
  for (const eski of fs.readdirSync(CIKTI)) if (eski.startsWith(`${etiket}.7z`)) fs.rmSync(path.join(CIKTI, eski));
  console.log(`${etiket}: sıkıştırılıyor (${seviye})...`);
  const t0 = Date.now();
  execFileSync(YEDIZIP, ["a", "-t7z", seviye, "-mmt=on", "-v1900m", "-bso0", "-bsp0", path.join(CIKTI, `${etiket}.7z`), path.join(kok, "*")], {
    stdio: "inherit",
    windowsHide: true,
  });
  const parcalar = fs
    .readdirSync(CIKTI)
    .filter((f) => f.startsWith(`${etiket}.7z.`))
    .sort()
    .map((ad) => {
      const tam = path.join(CIKTI, ad);
      return { ad, boyut: fs.statSync(tam).size, sha256: sha256(tam) };
    });
  const kayit = { id: b.id, surum: b.surum, etiket, aciklama: b.aciklama, parcalar };
  liste.bilesenler = [...liste.bilesenler.filter((x) => x.id !== b.id), kayit].sort((x, y) => x.id.localeCompare(y.id));
  const toplam = parcalar.reduce((a, p) => a + p.boyut, 0);
  console.log(`  ${parcalar.length} parça, ${(toplam / 1073741824).toFixed(2)} GB, ${Math.round((Date.now() - t0) / 1000)} sn`);
}
fs.writeFileSync(LISTE_DOSYASI, JSON.stringify(liste, null, 2) + "\n");
console.log(`Liste: ${LISTE_DOSYASI}`);
nsisYaz(liste.bilesenler);

/**
 * Çevrimdışı ses modelleri (kurulum/modeller-paketle.cjs, varliklar/modeller-paket.json): parçalar Setup.exe'nin yanındaysa
 * %LOCALAPPDATA%\TufanbeyliStudyo\ altına açılır, sonra grup işaretleri yazılır. Bütün gruplar hazırsa atlanır.
 */
function modelSatirlari() {
  let p;
  try {
    p = JSON.parse(fs.readFileSync(path.join(MASAUSTU, "varliklar", "modeller-paket.json"), "utf8"));
  } catch {
    return [];
  }
  const kok = "$LOCALAPPDATA\\TufanbeyliStudyo";
  const ilk = `$EXEDIR\\${p.parcalar[0].ad}`;
  const isaret = (g) => `${kok}\\modeller\\.tamam-${g}-${p.surum}`;
  const s = ["  ; Ses modelleri (çevrimdışı paket)"];
  // Bütün işaretler varsa atla; biri eksikse aç
  p.gruplar.forEach((g, i) => s.push(`  IfFileExists "${isaret(g)}" 0 tb_modeller_ac`));
  s.push(
    "  Goto tb_modeller_son",
    "  tb_modeller_ac:",
    `  IfFileExists "${ilk}" 0 tb_modeller_son`,
    '  DetailPrint "Ses modelleri açılıyor (yaklaşık 5,4 GB, birkaç dakika sürebilir)..."',
    `  CreateDirectory "${kok}"`,
    `  nsExec::ExecToLog '"$INSTDIR\\resources\\7za.exe" x "${ilk}" -o"${kok}" -y -bso0 -bsp0'`,
    "  Pop $R0",
    '  StrCmp $R0 "0" 0 tb_modeller_hata'
  );
  for (const g of p.gruplar) s.push(`  FileOpen $R2 "${isaret(g)}" w`, '  FileWrite $R2 "kurulum"', "  FileClose $R2");
  s.push(
    '  DetailPrint "Ses modelleri hazır"',
    "  Goto tb_modeller_son",
    "  tb_modeller_hata:",
    '    DetailPrint "Ses modelleri açılamadı (kod $R0). Kurulum sihirbazı ilk açılışta indirir."',
    "  tb_modeller_son:"
  );
  return s;
}

/**
 * varliklar/bilesenler.nsh: NSIS kurarken Setup.exe'nin yanındaki parçaları açar ($EXEDIR). Parça yoksa atlar (uygulama ilk
 * açılışta GitHub'dan indirir). Hedef klasör varsa ama hazır değilse (yarım), ".acilis"e açar; uygulama açılışta tamamlar
 * (bilesenler.js bekleyenAcilislariTamamla) — NSIS RMDir /r'nin kullanıcı verisine giden bağlantılara girmemesi için.
 */
function nsisYaz(bilesenler) {
  const satirlar = [
    "; Otomatik üretildi: masaustu/kurulum/bilesen-paketle.cjs (elle değiştirme)",
    "!macro customInstall",
    '  SetOutPath "$INSTDIR"',
  ];
  for (const b of bilesenler) {
    const ad = `${b.id}-${b.surum}`;
    const k = `tb_${b.id.replace(/[^a-z0-9]/gi, "_")}`;
    const hedef = `$LOCALAPPDATA\\TufanbeyliStudyo\\bilesenler\\${ad}`;
    const ilk = `$EXEDIR\\${b.parcalar[0].ad}`;
    satirlar.push(
      `  ; ${b.aciklama || b.id}`,
      `  IfFileExists "${hedef}\\.tamam" ${k}_son 0`,
      `  IfFileExists "${ilk}" 0 ${k}_son`,
      `  StrCpy $R1 "${hedef}"`,
      `  IfFileExists "${hedef}\\*.*" 0 +2`,
      `    StrCpy $R1 "${hedef}.acilis"`,
      `  DetailPrint "Ses bileşeni açılıyor: ${b.aciklama || b.id} (birkaç dakika sürebilir)..."`,
      `  RMDir /r "${hedef}.acilis"`,
      `  CreateDirectory "$R1"`,
      `  nsExec::ExecToLog '"$INSTDIR\\resources\\7za.exe" x "${ilk}" -o"$R1" -y -bso0 -bsp0'`,
      "  Pop $R0",
      `  StrCmp $R0 "0" 0 ${k}_hata`,
      `  FileOpen $R2 "$R1\\.tamam" w`,
      `  FileWrite $R2 "${b.surum}"`,
      "  FileClose $R2",
      `  DetailPrint "Ses bileşeni hazır: ${ad}"`,
      `  Goto ${k}_son`,
      `  ${k}_hata:`,
      `    DetailPrint "Ses bileşeni açılamadı (kod $R0). Uygulama ilk açılışta yeniden dener."`,
      `  ${k}_son:`
    );
  }
  satirlar.push(...modelSatirlari());
  satirlar.push("!macroend", "");
  const hedefDosya = path.join(MASAUSTU, "varliklar", "bilesenler.nsh");
  fs.writeFileSync(hedefDosya, "﻿" + satirlar.join("\r\n"), "utf8");
  console.log(`NSIS: ${hedefDosya}`);
}
