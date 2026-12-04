// BASLAT.cmd yardimcisi.
//   node scripts/panel-info.cjs --host  → "0.0.0.0" (ev agi acik) ya da "127.0.0.1" (yalniz bu PC)
//   node scripts/panel-info.cjs --show  → kurulum kodu (ilk acilista) ve ev agi adresleri
// Ayar: data/ag-erisimi.json { "lan": true }  (panelde Ayarlar'dan da degistirilebilir)
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

const data = path.join(__dirname, "..", "data");
fs.mkdirSync(data, { recursive: true });

function lanEnabled() {
  try {
    return JSON.parse(fs.readFileSync(path.join(data, "ag-erisimi.json"), "utf8")).lan === true;
  } catch {
    return false;
  }
}

function hasUsers() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(data, "kullanicilar.json"), "utf8"));
    return Array.isArray(raw.users) && raw.users.length > 0;
  } catch {
    return false;
  }
}

function setupCode() {
  const file = path.join(data, "ilk-kurulum-kodu.txt");
  try {
    const v = fs.readFileSync(file, "utf8").trim();
    if (v.length >= 12) return v;
  } catch {}
  const v = (crypto.randomInt(100000, 999999).toString() + crypto.randomInt(100000, 999999).toString()).slice(0, 12);
  fs.writeFileSync(file, v, { encoding: "utf8", mode: 0o600 });
  return v;
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === "IPv4" && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) out.push(a.address);
    }
  }
  return out;
}

const port = process.env.PORT || "3333";
if (process.argv.includes("--host")) {
  process.stdout.write(lanEnabled() ? "0.0.0.0" : "127.0.0.1");
} else {
  console.log(`  Panel (bu bilgisayar): http://localhost:${port}`);
  if (lanEnabled()) {
    for (const ip of lanAddresses()) console.log(`  Ev agindan (telefon / diger PC): http://${ip}:${port}`);
  } else {
    console.log("  Ev agi erisimi kapali (Ayarlar > Ag erisimi ile acilir).");
  }
  if (!hasUsers()) {
    console.log("");
    console.log("  ============ ILK KURULUM ============");
    console.log(`  Kurulum kodu: ${setupCode()}`);
    console.log("  Panelde yonetici hesabini olustururken bu kodu girin.");
    console.log("  =====================================");
  }
}
