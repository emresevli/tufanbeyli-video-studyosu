/**
 * Kurulum yardimcisi: .env yoksa .env.example'dan olusturur.
 * .env git'e girmez; paylasilan kopyada eksik olunca "npm run db:deploy"
 * DATABASE_URL bulunamadi diye duruyordu. Ornek dosyada gizli bilgi yoktur.
 */
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const env = path.join(root, ".env");
const example = path.join(root, ".env.example");

if (!fs.existsSync(env) && fs.existsSync(example)) {
  fs.copyFileSync(example, env);
  console.log("[kurulum] .env olusturuldu (.env.example kopyalandi)");
}
