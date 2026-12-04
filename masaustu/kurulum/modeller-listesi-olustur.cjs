"use strict";
/**
 * Ses modelleri listesi (masaustu/varliklar/modeller.json): uygulamanın ilk açılışta Hugging Face'ten indireceği dosyalar.
 * Bu bilgisayardaki çalışan önbelleklerden YALNIZ OKUYARAK üretilir (boyut + sha256 + sabit commit), hiçbir şey indirmez.
 *   node masaustu/kurulum/modeller-listesi-olustur.cjs
 * Kaynaklar: %USERPROFILE%\.cache\huggingface\hub (Chatterbox + Seed-VC'nin transformers modelleri) ve
 * %USERPROFILE%\seed-vc\checkpoints (Seed-VC'nin kendi cache_dir'i). İndirme yeri uygulamada:
 *   hedef "hf"          -> <modeller>\hf\hub\models--org--ad\snapshots\<rev>\<yol>   (HF_HOME = <modeller>\hf)
 *   hedef "seedvc"      -> <modeller>\seed-vc-checkpoints\models--org--ad\snapshots\<rev>\<yol>  (Seed-VC "checkpoints" bağlantısı)
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const HF = path.join(os.homedir(), ".cache", "huggingface", "hub");
const SEEDVC = path.join(os.homedir(), "seed-vc", "checkpoints");

// Sunucuların gerçekten yüklediği dosyalar (chatterbox mtl_tts allow_patterns, Seed-VC v2 vc_wrapper.py)
const LISTE = [
  { grup: "chatterbox", hedef: "hf", depo: "ResembleAI/chatterbox", dosyalar: ["ve.pt", "t3_mtl23ls_v3.safetensors", "s3gen.pt", "grapheme_mtl_merged_expanded_v1.json", "conds.pt", "Cangjie5_TC.json"] },
  { grup: "seedvc", hedef: "seedvc", depo: "Plachta/Seed-VC", dosyalar: ["v2/cfm_small.pth", "v2/ar_base.pth"] },
  { grup: "seedvc", hedef: "seedvc", depo: "Plachta/ASTRAL-quantization", dosyalar: ["bsq32/bsq32_light.pth", "bsq2048/bsq2048_light.pth"] },
  { grup: "seedvc", hedef: "seedvc", depo: "funasr/campplus", dosyalar: ["campplus_cn_common.bin"] },
  { grup: "seedvc", hedef: "hf", depo: "facebook/hubert-large-ll60k", dosyalar: ["config.json", "preprocessor_config.json", "pytorch_model.bin"] },
  { grup: "seedvc", hedef: "hf", depo: "nvidia/bigvgan_v2_22khz_80band_256x", dosyalar: ["config.json", "bigvgan_generator.pt"] },
  {
    grup: "seedvc",
    hedef: "hf",
    depo: "openai/whisper-small",
    dosyalar: ["added_tokens.json", "merges.txt", "normalizer.json", "special_tokens_map.json", "tokenizer.json", "tokenizer_config.json", "vocab.json"],
  },
];

function sha256(dosya) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(dosya, "r");
  const tampon = Buffer.alloc(8 * 1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, tampon, 0, tampon.length, null)) > 0) h.update(tampon.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest("hex");
}

const dosyalar = [];
for (const d of LISTE) {
  const kok = path.join(d.hedef === "hf" ? HF : SEEDVC, `models--${d.depo.replace("/", "--")}`);
  const rev = fs.readFileSync(path.join(kok, "refs", "main"), "utf8").trim();
  for (const yol of d.dosyalar) {
    const tam = path.join(kok, "snapshots", rev, ...yol.split("/"));
    const boyut = fs.statSync(tam).size;
    process.stdout.write(`${d.depo}/${yol} (${(boyut / 1048576).toFixed(1)} MB) ... `);
    dosyalar.push({ grup: d.grup, hedef: d.hedef, depo: d.depo, rev, yol, boyut, sha256: sha256(tam) });
    process.stdout.write("tamam\n");
  }
}
const toplam = (g) => dosyalar.filter((f) => !g || f.grup === g).reduce((a, f) => a + f.boyut, 0);
const cikti = {
  surum: 1,
  aciklama: "Ses modelleri: ilk açılışta Hugging Face'ten iner (huggingface.co/<depo>/resolve/<rev>/<yol>), sha256 ile doğrulanır.",
  toplamBayt: toplam(),
  gruplar: { chatterbox: toplam("chatterbox"), seedvc: toplam("seedvc") },
  dosyalar,
};
const hedef = path.join(__dirname, "..", "varliklar", "modeller.json");
fs.writeFileSync(hedef, JSON.stringify(cikti, null, 2) + "\n");
console.log(`\n${dosyalar.length} dosya, ${(toplam() / 1073741824).toFixed(2)} GB -> ${hedef}`);
