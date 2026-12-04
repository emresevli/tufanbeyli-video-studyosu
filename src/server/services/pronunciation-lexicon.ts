import fs from "node:fs";
import path from "node:path";
import { addToLexicon, type LexiconEntry } from "@/lib/pronunciation-lexicon";

/**
 * data/telaffuz/<dil>.txt okuma/ekleme (bkz. lib/pronunciation-lexicon.ts). Yeni kurulumda data/ boş gelir: dosya yoksa
 * paketle gelen varsayilan-veri/telaffuz/<dil>.txt bir kez kopyalanır (24.10.2026), sonra kullanıcının kopyası büyür.
 */
function lexiconFile(language: string): string | null {
  const lang = (language || "").toLowerCase().slice(0, 2);
  if (!/^[a-z]{2}$/.test(lang)) return null;
  const file = path.join(process.cwd(), "data", "telaffuz", `${lang}.txt`);
  if (!fs.existsSync(file)) {
    const seed = path.join(process.cwd(), "varsayilan-veri", "telaffuz", `${lang}.txt`);
    try {
      if (fs.existsSync(seed)) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.copyFileSync(seed, file);
      }
    } catch {
      /* salt okunur kurulum: sözlüksüz devam */
    }
  }
  return file;
}

export function readLanguageLexicon(language: string): string {
  const file = lexiconFile(language);
  if (!file) return "";
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** Yeni okunuslari sozluge ekler (var olan kelimeye dokunmaz). Eklenenleri doner. */
export function appendLanguageLexicon(language: string, entries: LexiconEntry[], note: string): LexiconEntry[] {
  const file = lexiconFile(language);
  if (!file || !entries.length) return [];
  const { text, added } = addToLexicon(readLanguageLexicon(language), entries, `${new Date().toISOString().slice(0, 10)} · ${note}`);
  if (added.length) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, "utf8");
  }
  return added;
}
