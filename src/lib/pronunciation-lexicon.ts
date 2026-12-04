/**
 * Ortak telaffuz sozlugu (Emre, 22.10.2026: "özel isimleri berbat okuyor; tüm özel isimleri telaffuz listesine sürekli ekle").
 * data/telaffuz/<dil>.txt: "kelime = okunuş" satirlari, "#" yorum. Her anlatinin seslendirmesine uygulanir (yalniz sese gider).
 * Kaynaklar: yazar ajanin mac-ek.json "telaffuz" alani, projelerde elle girilen telaffuz listeleri. Var olan kelimenin okunusu ezilmez.
 */

export interface LexiconEntry {
  word: string;
  say: string;
}

export function parseLexicon(text: string): LexiconEntry[] {
  const out: LexiconEntry[] = [];
  for (const line of (text || "").split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw || raw.startsWith("#")) continue;
    const m = raw.match(/^(.+?)\s*(?:=|->|→)\s*(.+)$/);
    if (m && m[1].trim() && m[2].trim()) out.push({ word: m[1].trim(), say: m[2].trim() });
  }
  return out;
}

const key = (w: string) => w.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();

/**
 * Sozluge yeni girdileri ekler: zaten olan kelime (buyuk/kucuk harf farksiz) atlanir, okunusu yazimiyla ayni olan atlanir.
 * Eklenenler sona "# <not>" basligiyla gelir. Degisiklik yoksa metin aynen doner.
 */
export function addToLexicon(text: string, entries: LexiconEntry[], note: string): { text: string; added: LexiconEntry[] } {
  const have = new Set(parseLexicon(text).map((e) => key(e.word)));
  const added: LexiconEntry[] = [];
  for (const e of entries) {
    const word = (e.word || "").trim();
    const say = (e.say || "").trim();
    if (!word || !say || word.length > 60 || say.length > 80 || /[=\r\n#]/.test(word + say)) continue;
    if (key(word) === key(say) || have.has(key(word))) continue;
    have.add(key(word));
    added.push({ word, say });
  }
  if (!added.length) return { text, added };
  const base = (text || "").replace(/\s+$/, "");
  const block = [`# ${note}`, ...added.map((e) => `${e.word} = ${e.say}`)].join("\n");
  return { text: `${base ? `${base}\n\n` : ""}${block}\n`, added };
}

/** "Lille'in" → "Lille"; "Victor Osimhen" → ["Victor", "Osimhen"] */
export function nameTokens(name: string): string[] {
  return (name || "")
    .split(/\s+/)
    .map((w) => w.replace(/['’].*$/, "").replace(/[^\p{L}\-]/gu, ""))
    .filter((w) => w.length >= 2 && /^\p{Lu}/u.test(w));
}

/**
 * Turkce okunusu yazimindan farkli olabilecek (yabanci gorunumlu) kelime: Turkcede olmayan harf (q w x, aksanli harfler),
 * Turkcede olmayan harf obekleri (sh ch th ph ck ou ee oo ae ie sz cz rz) ya da sonda sessiz "e" kalibi (Lille, Greene).
 */
export function looksForeign(word: string): boolean {
  const w = word.toLocaleLowerCase("tr-TR");
  if (/[qwxäåàáâãéèêëíìîïñóòôõøúùûýÿćčđłńřśšźżžß]/.test(w)) return true;
  if (/(sh|ch|th|ph|ck|ou|ee|oo|ae|ie|sz|cz|rz|gh|dj|tz|ll$|nn$|ss$|sson$|ijn$|aa)/.test(w)) return true;
  if (/[^aeıioöuü]{1}e$/.test(w) && /(ll|tt|nn|rr)e$/.test(w)) return true;
  return false;
}

/**
 * Sozlukte olmayan yabanci isim icin kural tabanli Turkce okunus (yedek; yazarin "telaffuz"u her zaman once gelir).
 * Futbol isimlerinde en sik dogru cikan kurallar: aksan → duz harf, sch/sh → ş, ch/cz/tch → ç, sz → ş, ph → f, th → t, ck/q → k,
 * w → v, x → ks, ee → i, oo/ou → u, cift sessiz → tek, sondaki "lle" → "l", sessizden sonra "y" → "i". Belirsiz (j, Almanca ch)
 * kalabilir: sonuc sozluge "otomatik, kontrol et" notuyla yazilir.
 */
export function autoRespellTr(word: string): string {
  const fold: Record<string, string> = {
    á: "a", à: "a", â: "a", ã: "a", ä: "e", å: "o", é: "e", è: "e", ê: "e", ë: "e", í: "i", ì: "i", î: "i", ï: "i",
    ó: "o", ò: "o", ô: "o", õ: "o", ø: "ö", ú: "u", ù: "u", û: "u", ý: "i", ÿ: "i", ñ: "ny", ć: "ç", č: "ç", đ: "c",
    ł: "l", ń: "n", ř: "rj", ś: "ş", š: "ş", ź: "z", ż: "j", ž: "j", ß: "s",
  };
  const upper = /^\p{Lu}/u.test(word);
  let w = word.toLocaleLowerCase("tr-TR").replace(/[áàâãäåéèêëíìîïóòôõøúùûýÿñćčđłńřśšźżžß]/g, (c) => fold[c] ?? c);
  w = w
    .replace(/tsch/g, "ç")
    .replace(/sch/g, "ş")
    .replace(/sz/g, "ş")
    .replace(/cz|tch|ch/g, "ç")
    .replace(/sh/g, "ş")
    .replace(/rz/g, "j")
    .replace(/ph/g, "f")
    .replace(/th/g, "t")
    .replace(/ck|qu|q/g, "k")
    .replace(/gh/g, "g")
    .replace(/dj/g, "c")
    .replace(/w/g, "v")
    .replace(/x/g, "ks")
    .replace(/ee/g, "i")
    .replace(/oo|ou/g, "u")
    .replace(/lle$/g, "l")
    .replace(/([bcçdfghjklmnprsştvyz])\1/g, "$1")
    .replace(/(?<=[bcçdfgğhjklmnprsştvz])y(?=[bcçdfgğhjklmnprsştvz]|$)/g, "i");
  return upper ? w.charAt(0).toLocaleUpperCase("tr-TR") + w.slice(1) : w;
}

/** Metindeki buyuk harfle baslayan, yabanci gorunumlu ve sozlukte olmayan kelimeler → otomatik okunus girdileri. */
export function autoLexiconEntries(sentences: string[], lexiconText: string): LexiconEntry[] {
  const have = new Set(parseLexicon(lexiconText).map((e) => key(e.word)));
  const out = new Map<string, LexiconEntry>();
  for (const s of sentences) {
    for (const raw of s.match(/\p{Lu}[\p{L}]+(?:-\p{Lu}[\p{L}]+)?/gu) || []) {
      if (have.has(key(raw)) || out.has(key(raw)) || !looksForeign(raw)) continue;
      const say = autoRespellTr(raw);
      if (key(say) !== key(raw)) out.set(key(raw), { word: raw, say });
    }
  }
  return [...out.values()];
}

/** Sozlukte karsiligi olmayan yabanci gorunumlu isim parcalari (uyari icin). */
export function missingForeignNames(names: string[], lexiconText: string): string[] {
  const have = new Set(parseLexicon(lexiconText).map((e) => key(e.word)));
  const out = new Set<string>();
  for (const n of names) {
    if (have.has(key(n))) continue;
    for (const t of nameTokens(n)) if (looksForeign(t) && !have.has(key(t))) out.add(t);
  }
  return [...out];
}
