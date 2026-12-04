/**
 * Turkce telaffuz denetimi, saf kisim (Emre, 23.10.2026: "türkçe kelimelerin bütün telaffuzlarını düzelt").
 * Whisper'in duydugu metin ile senaryodaki cumle karsilastirilir: rakamlar yaziya cevrilir ("39" → "otuz dokuz"), noktalama/buyuk harf
 * atilir, kelimeler hizalanir (Levenshtein). Sonuc: hata orani (wer) + yanlis duyulan kelimeler. Sunucu kismi pronunciation-check.ts.
 */

const ONES = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const TENS = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];

/** 0–9999 Turkce okunus ("2024" → "iki bin yirmi dört"). */
export function numberToTurkish(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n > 9999) return String(n);
  if (n === 0) return "sıfır";
  const parts: string[] = [];
  const th = Math.floor(n / 1000);
  const h = Math.floor((n % 1000) / 100);
  const t = Math.floor((n % 100) / 10);
  const o = n % 10;
  if (th) parts.push(th === 1 ? "bin" : `${ONES[th]} bin`);
  if (h) parts.push(h === 1 ? "yüz" : `${ONES[h]} yüz`);
  if (t) parts.push(TENS[t]);
  if (o) parts.push(ONES[o]);
  return parts.join(" ");
}

/** Karsilastirma anahtari: kucuk harf (tr), rakam → yazi, noktalama ve kesme isareti eki atilir, sapkalar duz harf. */
export function normalizeForCompare(text: string): string[] {
  return (text || "")
    .replace(/(\d+)[.,](\d+)/g, "$1 $2")
    .replace(/\d+/g, (d) => ` ${numberToTurkish(Number(d))} `)
    .toLocaleLowerCase("tr-TR")
    .replace(/[âà]/g, "a")
    .replace(/[îì]/g, "i")
    .replace(/[ûù]/g, "u")
    .replace(/['’][\p{L}]+/gu, "")
    .replace(/[^\p{L}\s-]/gu, " ")
    .replace(/-/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Iki kelimenin harf benzerligi (0–1). */
export function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return 0;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[m][n] / Math.max(m, n);
}

export interface HeardComparison {
  /** Kelime hata orani (0 = birebir) */
  wer: number;
  /** Yanlis duyulan / atlanan kelimeler (beklenen → duyulan) */
  mismatches: Array<{ expected: string; heard: string }>;
}

/** Turkce harfler duz harfe: Whisper'in yazim farki ("golcu"/"golcü") telaffuz hatasi sayilmaz. */
export function foldTr(w: string): string {
  return w.replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u");
}

/**
 * Kelime hizalama (yer degistirme, ekleme, silme). Duz harfe cevrilince ayni olan kelime dogru sayilir; baska her harf farki
 * ("Hazartesi" ↔ "Pazartesi", "çarkışıyor" ↔ "çarpışıyor") hatadir. Bitisik/ayrik yazim farki ("Trabzon Spor") once birlestirilir.
 */
export function compareHeard(expected: string, heard: string): HeardComparison {
  const e = normalizeForCompare(expected).map(foldTr);
  const raw = normalizeForCompare(heard).map(foldTr);
  const h: string[] = [];
  for (let k = 0; k < raw.length; k++) {
    if (k + 1 < raw.length && e.includes(raw[k] + raw[k + 1])) {
      h.push(raw[k] + raw[k + 1]);
      k++;
    } else h.push(raw[k]);
  }
  const m = e.length;
  const n = h.length;
  const cost = (i: number, j: number) => (e[i] === h[j] ? 0 : 1);
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost(i - 1, j - 1));
  const mismatches: HeardComparison["mismatches"] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + cost(i - 1, j - 1)) {
      if (cost(i - 1, j - 1)) mismatches.unshift({ expected: e[i - 1], heard: h[j - 1] });
      i--;
      j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      mismatches.unshift({ expected: e[i - 1], heard: "" });
      i--;
    } else {
      mismatches.unshift({ expected: "", heard: h[j - 1] });
      j--;
    }
  }
  return { wer: m ? d[m][n] / m : 0, mismatches };
}

/**
 * Uzayan ilk ünlü (23.10.2026, "Daaavinson"): Whisper uzamış ünlüyü "ğ" ile yazar ("Dağvinson", "Dağ bin son"). Duyulan bir ya da
 * bitişik iki-üç kelime ğ içeriyor, ğ atılınca beklenen bir kelimeye ≥ 0,85 benziyor ve beklenen kelimede ğ yoksa o kelime uzamıştır.
 * Harf karşılaştırması bunu yakalamaz (ğ → g katlanır, isimler hoşgörülü sayılır); beklenen kelimeleri döner.
 */
export function stretchedWords(expected: string, heard: string): string[] {
  const e = normalizeForCompare(expected);
  const h = normalizeForCompare(heard);
  const out = new Set<string>();
  for (let k = 0; k < h.length; k++)
    for (let len = 1; len <= 3 && k + len <= h.length; len++) {
      const span = h.slice(k, k + len).join("");
      if (!span.includes("ğ")) continue;
      const bare = foldTr(span.replace(/ğ/g, ""));
      const hit = e.find((w) => !w.includes("ğ") && w.length >= 4 && wordSimilarity(foldTr(w), bare) >= 0.85);
      if (hit) out.add(hit);
    }
  return [...out];
}

/** Cumle yeniden okutulmali mi? Bir kelime bile bozuksa ve hata orani %8'i asiyorsa. */
export function needsRetake(c: HeardComparison): boolean {
  return c.mismatches.some((x) => x.expected && x.expected.length >= 3) && c.wer > 0.08;
}
