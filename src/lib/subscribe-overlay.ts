/**
 * "Abone ol" karti: final videoda belirli anlarda (subscribeReminderTimes) soldan kayarak gelir, yumusakca kaybolur.
 * Saf: yalniz ffmpeg filter_complex parcasini uretir (assembleLongform kullanir, test: tests/subscribe-overlay.test.ts).
 * Girdi gorseli `-loop 1 -framerate <fps> -i abone.png` ile verilir (zaman cizelgesi ana videoyla ayni, 0'dan baslar).
 */
export interface SubscribeOverlayInput {
  /** Ana video etiketi, ornek "[vwm]" */
  base: string;
  /** Cikis etiketi, ornek "[vout]" */
  out: string;
  /** ffmpeg girdi sirasi (abone.png) */
  inputIndex: number;
  /** Baslangic anlari (sn) */
  times: number[];
  /** Ekranda kalma suresi (sn) */
  seconds: number;
  frameWidth: number;
  frameHeight: number;
  /** "bottom": sol alt (varsayilan) · "top": sol ust (gomulu altyazi varken altyaziyla cakismasin) */
  position?: "bottom" | "top";
}

const SLIDE = 0.45;

export function buildSubscribeOverlayFilter(i: SubscribeOverlayInput): string {
  const times = i.times.filter((t) => Number.isFinite(t) && t >= 0);
  if (times.length === 0) return `${i.base}null${i.out}`;
  const width = Math.round(i.frameWidth * 0.3);
  const margin = Math.round(i.frameHeight * 0.045);
  const y = i.position === "top" ? `${margin}` : `H-h-${margin}`;
  const labels = times.map((_, k) => `[sb${k}]`);
  const parts: string[] = [
    `[${i.inputIndex}:v]format=rgba,scale=${width}:-1${times.length > 1 ? `,split=${times.length}${labels.join("")}` : labels[0]}`,
  ];
  let prev = i.base;
  times.forEach((t, k) => {
    const st = t.toFixed(3);
    const end = (t + i.seconds).toFixed(3);
    const outStart = (t + i.seconds - SLIDE).toFixed(3);
    parts.push(`${labels[k]}fade=t=in:st=${st}:d=${SLIDE}:alpha=1,fade=t=out:st=${outStart}:d=${SLIDE}:alpha=1[sf${k}]`);
    // Soldan kayarak girer: ilk SLIDE saniyede x, ekran disindan (-w) kenar boslugu (margin) konumuna gelir
    const x = `if(lt(t-${st},${SLIDE}),${margin}-(1-(t-${st})/${SLIDE})*(w+${margin}),${margin})`;
    const next = k === times.length - 1 ? i.out : `[so${k}]`;
    parts.push(`${prev}[sf${k}]overlay=x='${x}':y=${y}:enable='between(t,${st},${end})'${next}`);
    prev = next;
  });
  return parts.join(";");
}
