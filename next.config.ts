import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Guvenli derleme (scripts/guvenli-derle.cjs): yeni surum ayri klasore (.next-yeni) derlenir, calisan panelin .next'ine dokunulmaz;
  // bitince yer degistirilir. Calisma aninda degisken yok → .next.
  ...(process.env.TUFANBEYLI_DIST_DIR ? { distDir: process.env.TUFANBEYLI_DIST_DIR } : {}),
  serverExternalPackages: ["playwright", "playwright-core", "@prisma/client", "prisma", "pino"],
  // 09.11: tip denetimi derleme dışında (npx tsc --noEmit -p .) yapılır; derleme belleği yetmiyordu
  typescript: { ignoreBuildErrors: true },
  eslint: {
    ignoreDuringBuilds: true,
  },
  poweredByHeader: false,
  // Guvenlik basliklari: panel baska sitede cerceve icinde acilamaz (tiklama tuzagi), tarayici dosya
  // turunu tahmin etmez, adres baska sitelere sizmaz, kamera/mikrofon gibi izinler kapali.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob:",
              "media-src 'self' blob:",
              "font-src 'self' data:",
              "connect-src 'self'",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self' https://accounts.google.com",
              "object-src 'none'",
            ].join("; "),
          },
        ],
      },
    ];
  },
  // Proje klasoru altindaki medya dosyalarini (video/gorsel) API uzerinden akitiyoruz;
  // buyuk dosya yanitlari icin govde siniri kaldirilmali.
  experimental: {
    // 09.11: derleme 2 kez "JavaScript heap out of memory" (Committing semi space failed) ile düştü; işçi sayısı sınırlı
    cpus: 1,
    serverActions: {
      bodySizeLimit: "20mb",
    },
  },
  /**
   * Dev modunda proje olusturma / otomasyon dosya yazimi Next'in file watcher'ini
   * tetikleyip sunucuyu yeniden baslatiyordu (projects/, sqlite, logs, chrome profili).
   */
  webpack: (config, { dev }) => {
    if (dev) {
      const runtimeIgnored = [
        path.join(process.cwd(), "projects"),
        path.join(process.cwd(), "chrome-profile"),
        path.join(process.cwd(), "logs"),
      ];
      const patternIgnored = [
        "**/projects/**",
        "**/chrome-profile/**",
        "**/logs/**",
        "**/*.db",
        "**/*.db-journal",
        "**/*.db-wal",
      ];
      const prev = config.watchOptions?.ignored;
      const prevList = Array.isArray(prev) ? prev : prev ? [prev] : [];
      const ignored = [...prevList, ...runtimeIgnored, ...patternIgnored].filter(
        (item): item is string => typeof item === "string" && item.length > 0,
      );
      config.watchOptions = {
        ...config.watchOptions,
        ignored,
      };
    }
    return config;
  },
};

export default nextConfig;
