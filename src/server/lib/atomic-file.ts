import fs from "node:fs";
import path from "node:path";

/**
 * Atomik dosya yazma (24.10.2026, optimizasyon 1): önce yanına geçici dosya yazılır, sonra tek adımda yerine taşınır. Yazma
 * sırasında panel çökse ya da elektrik gitse kayıt yarım kalmaz (eski hâli ya da yeni hâli durur). Plan, bağlantı ve bildirim
 * dosyaları bunu kullanır.
 */
export function writeFileAtomic(file: string, data: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data, { encoding: "utf8", ...(mode ? { mode } : {}) });
  try {
    fs.renameSync(tmp, file);
  } catch {
    // Windows'ta hedef o an başka süreçte açıksa rename EPERM verebilir: kısa bekleyip bir kez daha dene, olmazsa doğrudan yaz
    try {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      fs.renameSync(tmp, file);
    } catch {
      fs.writeFileSync(file, data, "utf8");
      fs.rmSync(tmp, { force: true });
    }
  }
}
