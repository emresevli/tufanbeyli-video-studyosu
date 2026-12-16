import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/server/db";
import { notify } from "@/server/services/notifications";

/**
 * Günlük yedek (24.10.2026, optimizasyon 8). Tek kopya duran değerli kayıtlar panel klasörünün DIŞINA, günlük klasöre kopyalanır;
 * son 14 gün tutulur. Veritabanı açıkken bozuk kopya olmasın diye SQLite `VACUUM INTO` ile alınır.
 * Hedef: TUFANBEYLI_YEDEK > Belgeler\Tufanbeyli Yedek (ikinci disk/bulut için ortam değişkeni değiştirilir).
 */

const KOK = () => process.env.TUFANBEYLI_YEDEK || path.join(os.homedir(), "Documents", "Tufanbeyli Yedek");
const SAKLA_GUN = 14;
/** Panel kökünden göreli: dosyalar ve klasörler (klasörler tümüyle) */
const KAYITLAR = [
  "data/telaffuz/tr.txt",
  "data/telaffuz/dogrulanmis-kelimeler-chatterbox.txt",
  "data/sosyal.json",
  "data/sosyal-plani.json",
  "data/bildirimler.json",
  "data/kanallar.json",
  "data/kanallar",
  "data/youtube.json",
  "data/ses-profilleri.json",
  "data/ek-ozellikler.json",
  "data/kullanicilar.json",
  "config",
];

function gun(d = new Date()): string {
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
}

export async function runBackup(): Promise<string> {
  const hedef = path.join(KOK(), gun());
  fs.mkdirSync(hedef, { recursive: true });
  const root = process.cwd();
  for (const k of KAYITLAR) {
    const src = path.join(root, k);
    if (!fs.existsSync(src)) continue;
    fs.cpSync(src, path.join(hedef, k), { recursive: true, force: true });
  }
  const db = path.join(hedef, "dev.db");
  fs.rmSync(db, { force: true });
  await prisma.$executeRawUnsafe(`VACUUM INTO '${db.replace(/'/g, "''")}'`);
  // Eski günler
  for (const d of fs.readdirSync(KOK())) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    if (Date.now() - Date.parse(d) > SAKLA_GUN * 86_400_000) fs.rmSync(path.join(KOK(), d), { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(KOK(), "son-yedek.txt"), new Date().toISOString(), "utf8");
  return hedef;
}

/** Saatte bir bakar; o günün yedeği yoksa alır. Hata olursa bildirim (günde bir). */
export function startBackupScheduler(): void {
  let sonHata = 0;
  const bak = async () => {
    try {
      if (fs.existsSync(path.join(KOK(), gun(), "dev.db"))) return;
      await runBackup();
    } catch (err) {
      if (Date.now() - sonHata < 24 * 3600_000) return;
      sonHata = Date.now();
      notify({ platform: "panel", level: "error", title: "Günlük yedek alınamadı", detail: err instanceof Error ? err.message : String(err) });
    }
  };
  setTimeout(() => void bak(), 10 * 60_000).unref?.();
  setInterval(() => void bak(), 3600_000).unref?.();
}
