import * as React from "react";

/**
 * Çakır Tufanbeyli (24.10.2026): Emre'nin tekir kedisi, panelin "kalite kontrolcüsü". Kahverengi tekir, alında çizgiler,
 * yeşil gözler, çenede beyaz leke (fotoğraflar brand/cakir/foto/). Kaynak çizim brand/cakir/cakir-yuz.svg (açılış penceresi
 * onu kullanır); değiştirirsen ikisini birlikte güncelle. Ton: samimi ama abartısız, şirin/kadınsı değil.
 *   awake  : açık gözler (blink ile ara ara göz kırpar, globals.css .kedi-blink)
 *   sleepy : kapalı gözler (boş ekranlarda bekleyen hâli)
 */
export function CatFace({
  className,
  mood = "awake",
  blink = false,
  title,
}: {
  className?: string;
  mood?: "awake" | "sleepy";
  blink?: boolean;
  title?: string;
}) {
  const raw = React.useId();
  const id = `ckr${raw.replace(/[^a-zA-Z0-9]/g, "")}`;
  const fur = `url(#${id}-fur)`;
  const ink = "#2b2017";
  const stripe = "#3a2a1d";
  return (
    <svg
      viewBox="0 0 200 200"
      className={[className, blink && mood === "awake" ? "kedi-blink" : ""].filter(Boolean).join(" ")}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      xmlns="http://www.w3.org/2000/svg"
    >
      {title && <title>{title}</title>}
      <defs>
        <radialGradient id={`${id}-fur`} cx="100" cy="96" r="88" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ad875c" />
          <stop offset="1" stopColor="#7c5c3e" />
        </radialGradient>
      </defs>
      <g stroke={ink} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" fill={fur}>
        <path d="M42 96 L48 38 Q49 31 55 34 L96 62 Z" />
        <path d="M158 96 L152 38 Q151 31 145 34 L104 62 Z" />
        <path d="M100 58 C146 58 170 86 172 118 C174 152 142 174 100 174 C58 174 26 152 28 118 C30 86 54 58 100 58 Z" />
      </g>
      <path d="M54 74 L56 46 L78 62 Z" fill="#c99178" />
      <path d="M146 74 L144 46 L122 62 Z" fill="#c99178" />
      <g fill={stripe}>
        <path d="M97 60 L103 60 L101.5 86 L98.5 86 Z" />
        <path d="M86 62 L91 61 L93 82 L90 83 Z" />
        <path d="M114 62 L109 61 L107 82 L110 83 Z" />
        <path d="M74 68 L79 66 L84 84 L81 85 Z" />
        <path d="M126 68 L121 66 L116 84 L119 85 Z" />
      </g>
      <g fill="none" stroke={stripe} strokeWidth="3.4" strokeLinecap="round">
        <path d="M30 110 Q42 108 54 113" />
        <path d="M31 124 Q42 122 52 126" />
        <path d="M170 110 Q158 108 146 113" />
        <path d="M169 124 Q158 122 148 126" />
        <path d="M90 104 Q86 112 80 120" strokeWidth="2.4" opacity="0.7" />
        <path d="M110 104 Q114 112 120 120" strokeWidth="2.4" opacity="0.7" />
      </g>
      <ellipse cx="100" cy="145" rx="29" ry="19" fill="#c8a17a" />
      <ellipse cx="100" cy="163" rx="12" ry="6.5" fill="#f5efe6" />
      {mood === "sleepy" ? (
        <g fill="none" stroke={ink} strokeWidth="3.2" strokeLinecap="round">
          <path d="M60 110 Q75 120 92 109" />
          <path d="M140 110 Q125 120 108 109" />
        </g>
      ) : (
        <g className="kedi-eyes">
          <path d="M58 112 Q74 96 92 110 Q76 126 58 112 Z" fill="#b4c85a" stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
          <path d="M142 112 Q126 96 108 110 Q124 126 142 112 Z" fill="#b4c85a" stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
          <ellipse cx="75" cy="111" rx="3.4" ry="8.5" fill="#1b1510" />
          <ellipse cx="125" cy="111" rx="3.4" ry="8.5" fill="#1b1510" />
          <circle cx="78" cy="109" r="2" fill="#fff" />
          <circle cx="128" cy="109" r="2" fill="#fff" />
          <path d="M58 109 Q74 99 92 106" fill="none" stroke={ink} strokeWidth="3.2" strokeLinecap="round" />
          <path d="M142 109 Q126 99 108 106" fill="none" stroke={ink} strokeWidth="3.2" strokeLinecap="round" />
        </g>
      )}
      <path d="M93.5 134 H106.5 L100 141.5 Z" fill="#b0645a" stroke={ink} strokeWidth="2.2" strokeLinejoin="round" />
      <path
        d="M100 141.5 V146 M100 146 Q95 151 89.5 148 M100 146 Q105 151 110.5 148"
        fill="none"
        stroke={ink}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <g stroke="#f3ece2" strokeWidth="1.3" strokeLinecap="round" opacity="0.8">
        <path d="M72 143 L26 136" />
        <path d="M72 149 L28 154" />
        <path d="M128 143 L174 136" />
        <path d="M128 149 L172 154" />
      </g>
    </svg>
  );
}
