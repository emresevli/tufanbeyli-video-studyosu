import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

/**
 * Tek bir dosyayı kısa süre internetten erişilebilir yapar (23.10.2026, Instagram: "Instagram girişi" API'si dosya yüklemeyi
 * kabul etmiyor, yalnız herkese açık video_url'den çekiyor). Yöntem (Emre'nin seçimi): yalnız o dosyayı rastgele bir yolda sunan
 * küçük bir yerel sunucu + Cloudflare'in hesapsız geçici tüneli (cloudflared, *.trycloudflare.com). Panelin kendisi dışarı açılmaz;
 * iş bitince tünel ve sunucu kapanır.
 * cloudflared yeri: TUFANBEYLI_CLOUDFLARED > <panel>/araclar/cloudflared/cloudflared.exe > %USERPROFILE%\cloudflared\cloudflared.exe > PATH.
 */

export function cloudflaredPath(): string {
  const candidates = [
    process.env.TUFANBEYLI_CLOUDFLARED,
    path.join(process.cwd(), "araclar", "cloudflared", "cloudflared.exe"),
    path.join(process.env.USERPROFILE || "", "cloudflared", "cloudflared.exe"),
  ].filter(Boolean) as string[];
  return candidates.find((p) => fs.existsSync(p)) ?? "cloudflared";
}

/** Range destekli tek dosya sunucusu: yalnız GET/HEAD /<gizli>/<ad>; başka her istek 404. */
function serveOne(filePath: string, secretPath: string): Promise<{ server: http.Server; port: number }> {
  const size = fs.statSync(filePath).size;
  const server = http.createServer((req, res) => {
    if (!req.url || req.url.split("?")[0] !== secretPath || (req.method !== "GET" && req.method !== "HEAD")) {
      res.writeHead(404).end();
      return;
    }
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    let start = 0;
    let end = size - 1;
    if (m) {
      start = m[1] ? Number(m[1]) : size - Number(m[2]);
      end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    }
    res.writeHead(m ? 206 : 200, {
      "Content-Type": /\.jpe?g$/i.test(filePath) ? "image/jpeg" : /\.png$/i.test(filePath) ? "image/png" : "video/mp4",
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
      ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    });
    if (req.method === "HEAD") res.end();
    else fs.createReadStream(filePath, { start, end }).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, port: (server.address() as { port: number }).port }));
  });
}

/** Dosyayı geçici herkese açık adreste sunar, fn bitene kadar açık tutar; sonra her şeyi kapatır. */
export async function withPublicFile<T>(filePath: string, fn: (url: string) => Promise<T>): Promise<T> {
  const secretPath = `/${crypto.randomBytes(18).toString("base64url")}/${path.basename(filePath).replace(/[^\w.-]/g, "_")}`;
  const { server, port } = await serveOne(filePath, secretPath);
  const proc = spawn(cloudflaredPath(), ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`], { windowsHide: true });
  try {
    const base = await new Promise<string>((resolve, reject) => {
      let log = "";
      const timer = setTimeout(() => reject(new Error(`Cloudflare tüneli 60 sn'de açılmadı: ${log.slice(-300)}`)), 60_000);
      const onData = (d: Buffer) => {
        log += d.toString();
        const hit = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(log);
        if (hit) {
          clearTimeout(timer);
          resolve(hit[0]);
        }
      };
      proc.stdout.on("data", onData);
      proc.stderr.on("data", onData);
      proc.once("error", (e) => {
        clearTimeout(timer);
        reject(new Error(`cloudflared çalışmadı (${cloudflaredPath()}): ${e.message}`));
      });
      proc.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`cloudflared kapandı (${code}): ${log.slice(-300)}`));
      });
    });
    const url = `${base}${secretPath}`;
    // Yeni alan adının DNS'i birkaç saniye sonra oturur: dışarıdan erişilene kadar bekle (en çok 60 sn)
    for (let i = 0; ; i++) {
      const ok = await fetch(url, { method: "HEAD" })
        .then((r) => r.ok)
        .catch(() => false);
      if (ok) break;
      if (i >= 30) throw new Error("Geçici adres dışarıdan açılmadı (Cloudflare tüneli)");
      await new Promise((r) => setTimeout(r, 2000));
    }
    return await fn(url);
  } finally {
    proc.kill();
    server.close();
  }
}
