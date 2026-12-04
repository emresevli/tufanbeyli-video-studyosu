"use strict";
/**
 * GitHub Releases'e yayın (Emre çalıştırır; ajan çalıştırmaz):  set GH_TOKEN=...  &&  npm run yayinla
 * Önce: masaustu/package.json build.publish[0].owner/repo gerçek depo olmalı, sürüm (version) artırılmış olmalı,
 *       ../scripts/paket-olustur.ps1 ve (bileşen değiştiyse) npm run bilesen-paketle çalıştırılmış olmalı.
 * 1. Uygulama: electron-builder --publish always → v<sürüm> sürümüne Setup.exe + .blockmap + latest.yml (otomatik güncelleme bunu okur).
 * 2. Bileşenler: her bileşen kendi etiketinde (ör. bilesen-python-py311-cu126-1); sürüm yoksa açılır, eksik parçalar yüklenir.
 *    Bileşen değişmediyse hiçbir şey yüklenmez (kullanıcılar da yeniden indirmez).
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const MASAUSTU = path.join(__dirname, "..");
const paket = require(path.join(MASAUSTU, "package.json"));
const yayin = [].concat(paket.build.publish || [])[0] || {};
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;

function dur(m) {
  console.error(`\n[DURDU] ${m}\n`);
  process.exit(1);
}

if (yayin.provider !== "github" || !yayin.owner || /GITHUB-KULLANICI|YER-TUTUCU/i.test(yayin.owner)) {
  dur("masaustu/package.json build.publish içinde gerçek GitHub kullanıcı adı ve depo adı yok (owner/repo).");
}
if (!token) dur("GH_TOKEN ortam değişkeni yok (GitHub > Settings > Developer settings > Fine-grained token, bu depoya Contents: Read and write).");

const api = async (yontem, url, govde, basliklar = {}) => {
  const r = await fetch(url.startsWith("http") ? url : `https://api.github.com${url}`, {
    method: yontem,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "tufanbeyli-yayin", ...basliklar },
    body: govde,
    duplex: govde && typeof govde.pipe === "function" ? "half" : undefined,
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${yontem} ${url}: HTTP ${r.status} ${await r.text()}`);
  return r.status === 204 ? {} : r.json();
};

(async () => {
  console.log(`Depo: ${yayin.owner}/${yayin.repo}  sürüm: ${paket.version}`);

  console.log("\n1 · Uygulama (electron-builder --publish always)");
  const eb = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["electron-builder", "--win", "nsis", "--x64", "--publish", "always"], {
    cwd: MASAUSTU,
    stdio: "inherit",
    env: { ...process.env, GH_TOKEN: token },
    shell: process.platform === "win32",
  });
  if (eb.status !== 0) dur("electron-builder yayını başarısız.");

  console.log("\n2 · Bileşenler");
  const liste = JSON.parse(fs.readFileSync(path.join(MASAUSTU, "varliklar", "bilesenler.json"), "utf8")).bilesenler || [];
  const depo = `/repos/${yayin.owner}/${yayin.repo}`;
  for (const b of liste) {
    let surum = await api("GET", `${depo}/releases/tags/${b.etiket}`);
    if (!surum) {
      console.log(`  ${b.etiket}: sürüm açılıyor`);
      surum = await api(
        "POST",
        `${depo}/releases`,
        JSON.stringify({ tag_name: b.etiket, name: `Bileşen: ${b.aciklama || b.id} (${b.surum})`, body: "Uygulama bu parçaları kendisi indirir; elle indirmeniz gerekmez.", prerelease: false }),
        { "Content-Type": "application/json" }
      );
    }
    const mevcut = new Map((surum.assets || []).map((a) => [a.name, a]));
    for (const p of b.parcalar) {
      const yerel = path.join(MASAUSTU, "dist", "bilesenler", p.ad);
      const var_ = mevcut.get(p.ad);
      if (var_ && var_.size === p.boyut) {
        console.log(`  ${p.ad}: zaten yüklü`);
        continue;
      }
      if (!fs.existsSync(yerel)) dur(`${yerel} yok (npm run bilesen-paketle).`);
      if (var_) await api("DELETE", `${depo}/releases/assets/${var_.id}`);
      console.log(`  ${p.ad}: yükleniyor (${(p.boyut / 1048576).toFixed(0)} MB)`);
      const yukleUrl = surum.upload_url.replace(/\{.*$/, `?name=${encodeURIComponent(p.ad)}`);
      await api("POST", yukleUrl, fs.createReadStream(yerel), { "Content-Type": "application/octet-stream", "Content-Length": String(p.boyut) });
    }
  }
  console.log("\nBitti. Kullanıcılar uygulamayı açınca 6 saat içinde (ya da tepsi › Güncellemeleri denetle) güncellemeyi alır.");
})().catch((e) => dur(e.message || String(e)));
