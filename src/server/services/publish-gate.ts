import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/**
 * Yayin kapisi (27.10.2026, auto-publish yuklemeden once yayin kapisini cagirir): scripts/hareket/kalite-kapisi.cjs --yayin ile ayni kural.
 * Rapor: <proje>/output/elestirmen/elestirmen-raporu.md (elestirmen.cjs <output>/final.mp4 yazar; rutin _yerel'de calistirdiysa klasoru buraya kopyalar).
 * "Göz kontrolü: TAMAM" yoksa ya da rapor final.mp4'ten eskiyse yukleme yapilmaz.
 * Yalniz otomatik yayin (autoPublish) ve ajan/betik istekleri (x-panel-key) icin; panelden elle yukleme etkilenmez.
 * Acil atlama: <proje>/output/elestirmen/kapi-atla.txt (icinde sebep).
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
