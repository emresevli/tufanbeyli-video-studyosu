import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/**
 * Yayin kapisi (27.10.2026, Emre: "auto-publish yuklemeden once yayin kapisini cagirsin"): scripts/hareket/kalite-kapisi.cjs --yayin ile ayni kural.
 * Rapor: <proje>/output/elestirmen/elestirmen-raporu.md (elestirmen.cjs <output>/final.mp4 yazar; rutin _yerel'de calistirdiysa klasoru buraya kopyalar).
 * "Göz kontrolü: TAMAM" yoksa ya da rapor final.mp4'ten eskiyse yukleme yapilmaz.
 * Yalniz otomatik yayin (autoPublish) ve ajan/betik istekleri (x-panel-key) icin; Emre'nin panelden elle yuklemesi etkilenmez.
 * Acil atlama: <proje>/output/elestirmen/kapi-atla.txt (icinde sebep; yalniz Emre isterse).
 */
export function publishGateIssues(videoPath: string): string[] {
  // Açık sürüm: eleştirmen/kalite kapısı betikleri (kanala özel) pakette yoksa kapı devre dışıdır.
  if (!fs.existsSync(path.join(process.cwd(), "scripts", "hareket", "elestirmen.cjs"))) return [];
  const dir = path.join(path.dirname(videoPath), "elestirmen");
  const atla = path.join(dir, "kapi-atla.txt");
  if (fs.existsSync(atla) && fs.readFileSync(atla, "utf8").trim()) return [];
  const rapor = path.join(dir, "elestirmen-raporu.md");
  if (!fs.existsSync(rapor)) {
    return [`eleştirmen raporu yok (${rapor}): node scripts/hareket/elestirmen.cjs "${videoPath}" --senaryo <senaryo.md> çalıştır, kontaklara bak`];
  }
  const issues: string[] = [];
  // 03.11 kimlik2: Sunrise projesi (longform/sunrise-ek.json var) icin KANAL-KIMLIGI §2.2 imzalari + YENI-TARZ kapisi (kural = kod); atlama: longform/kimlik-yok.txt, tarz-yok.txt (yalniz Emre)
  const proje = path.dirname(path.dirname(videoPath));
  if (fs.existsSync(path.join(proje, "longform", "sunrise-ek.json"))) {
    const betik = path.join(process.cwd(), "scripts", "hareket", "kalite-kapisi.cjs");
    const r = spawnSync(process.execPath, [betik, "--sunrise", proje, "--asama", "yayin"], { encoding: "utf8", windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
    if (r.status !== 0) issues.push("Sunrise kimlik/yeni tarz kapısı kaldı: " + ((r.stdout || "") + (r.stderr || "")).split("\n").filter((l) => /^- /.test(l)).slice(0, 8).join(" · "));
  }
  if (!/^Göz kontrolü:\s*TAMAM/m.test(fs.readFileSync(rapor, "utf8"))) {
    issues.push(`eleştirmen raporunda "Göz kontrolü: TAMAM" yok (${rapor})`);
  }
  if (fs.existsSync(videoPath) && fs.statSync(videoPath).mtimeMs > fs.statSync(rapor).mtimeMs + 1000) {
    issues.push("eleştirmen raporu final.mp4'ten eski: elestirmen.cjs'i yeniden çalıştır, göz kontrolünü tekrarla");
  }
  return issues;
}

export function assertPublishGate(videoPath: string): void {
  const issues = publishGateIssues(videoPath);
  if (issues.length) throw new Error(`Yayın kapısı: ${issues.join(" · ")}`);
}
