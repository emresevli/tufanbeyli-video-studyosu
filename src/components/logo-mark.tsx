import * as React from "react";

/**
 * Tufanbeyli Video Stüdyosu logo işareti (v5, 24.10.2026): grafit karo (alt köşede yeşil ışık), altın parmaklı pati (Çakır'ın),
 * beyaz ayada yeşil oynat üçgeni (tema v5, 24.10 akşam). İndigo karolu ilk v5: _v5-indigo/. Eski v4 (gün doğumu + oynat) brand/app-logo/studyo/_v4/. Kaynak: brand/app-logo/studyo/mark.svg (değiştirirsen burayı da güncelle,
 * sonra `node scripts/logo-seti-olustur.cjs` favicon / uygulama simgelerini üretir).
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  const raw = React.useId();
  const id = `tvs${raw.replace(/[^a-zA-Z0-9]/g, "")}`;
  const ref = (name: string) => `url(#${id}-${name})`;
  return (
    <svg
      viewBox="0 0 512 512"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2c2c31" />
          <stop offset="0.55" stopColor="#1c1c20" />
          <stop offset="1" stopColor="#121214" />
        </linearGradient>
        <radialGradient id={`${id}-hi`} cx="120" cy="60" r="360" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.14" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-cy`} cx="470" cy="480" r="300" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#14b8a6" stopOpacity="0.45" />
          <stop offset="1" stopColor="#22d3ee" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-sun`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fde68a" />
          <stop offset="0.5" stopColor="#fbbf24" />
          <stop offset="1" stopColor="#f97316" />
        </linearGradient>
        <linearGradient id={`${id}-pad`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e7f5f2" />
        </linearGradient>
        <filter id={`${id}-sh`} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="12" stdDeviation="14" floodColor="#000000" floodOpacity="0.45" />
        </filter>
        <clipPath id={`${id}-tile`}>
          <rect width="512" height="512" rx="116" />
        </clipPath>
      </defs>
      <g clipPath={ref("tile")}>
        <rect width="512" height="512" fill={ref("bg")} />
        <rect width="512" height="512" fill={ref("cy")} />
        <rect width="512" height="512" fill={ref("hi")} />
        <g filter={ref("sh")} transform="translate(0 14)">
          <ellipse cx="136" cy="236" rx="40" ry="52" transform="rotate(-24 136 236)" fill={ref("sun")} />
          <ellipse cx="210" cy="162" rx="42" ry="56" transform="rotate(-8 210 162)" fill={ref("sun")} />
          <ellipse cx="302" cy="162" rx="42" ry="56" transform="rotate(8 302 162)" fill={ref("sun")} />
          <ellipse cx="376" cy="236" rx="40" ry="52" transform="rotate(24 376 236)" fill={ref("sun")} />
          <path
            d="M256 250 C304 250 334 284 358 318 C388 360 380 418 326 422 C298 424 282 410 256 410 C230 410 214 424 186 422 C132 418 124 360 154 318 C178 284 208 250 256 250 Z"
            fill={ref("pad")}
          />
        </g>
        <path d="M238 320 L238 388 L294 354 Z" fill="#0f766e" stroke="#0f766e" strokeWidth="18" strokeLinejoin="round" />
      </g>
      <rect x="4" y="4" width="504" height="504" rx="112" fill="none" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="8" />
    </svg>
  );
}
