/**
 * Tarih belgeseli icin arama odakli (SEO) yayin paketi (Emre, 22.10.2026; mac sonu SEO'sunun belgesel karsiligi).
 * Insanlar "King Midas", "Croesus history", "who was Croesus", "the true story of Midas", "<ad> documentary" arar:
 *   - Baslik aranan adla baslar: "Croesus of Lydia: The Richest Man in the Ancient World | History Documentary".
 *   - Aciklamanin ilk satiri (aramada gorunen) konuyu, turu ve senaryonun one cikan yer/kisi adlarini dogal cumleyle verir.
 *   - Etiketler: ad, "king <ad>" (senaryoda geciyorsa), "<ad> history/documentary", "who was <ad>", yer adlari + "history".
 *   - Hashtag'ler: kanal sabiti (#AncientHistory) + #<Ad> + #HistoryDocumentary.
 * Kelime listesi / anahtar kelime doldurma yok (YouTube spam kurali); yazarin paragraflari, bolumler, kaynaklar aynen kalir.
 */

import { clampTags, scriptKeywords, scriptTitle, type LongformPublishPackage, type PublishStyle } from "@/lib/longform-publish";

export interface DocumentarySubject {
  /** "Croesus of Lydia" (basligin iki noktadan sonraki kismi ya da basligin kendisi) */
  subject: string;
  /** "The Richest Man in the Ancient World" (diger kisim; yoksa bos) */
  headline: string;
  /** Aranan ad: "Croesus" ya da senaryoda sik geciyorsa "King Midas" */
  name: string;
}

export function documentarySubject(title: string, script: string): DocumentarySubject {
  const colon = /^(.+?):\s*(.+)$/.exec(title.trim());
  const subject = (colon?.[2] || title).trim();
  const headline = colon ? colon[1].trim() : "";
  const bare = (/^(?:King|Queen|Emperor|Kral|Kraliçe)?\s*(.+?)(?:\s+(?:of|the)\s+.+)?$/i.exec(subject)?.[1] || subject).trim();
  const kingly = new RegExp(`\\b(King|Queen|Emperor|Kral|Kraliçe)\\s+${bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g");
  const hits = (script.match(kingly) || []).map((m) => m.split(/\s+/)[0]);
  const name = hits.length >= 2 ? `${hits[0]} ${bare}` : bare;
  return { subject, headline, name };
}

/**
 * Konu bir kisi/yer adi mi? "Croesus of Lydia", "King Midas" evet; "Alexander's Year in Anatolia" hayir (24.10.2026: Alexander
 * paketinde "who was Alexander's Year in Anatolia" ve "#AlexandersYearinAnatoli" cikmisti). Kosul: kesme isareti yok, en cok 4 kelime,
 * ad senaryoda en az 2 kez geciyor.
 */
export function isNamedSubject(subject: string, bare: string, script: string): boolean {
  if (/['’]/.test(subject) || subject.split(/\s+/).length > 4 || bare.split(/\s+/).length > 3) return false;
  const re = new RegExp(`\\b${bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g");
  return (script.match(re) || []).length >= 2;
}

export function buildDocumentarySeoPackage(base: LongformPublishPackage, opts: { script: string; channelName: string; style: PublishStyle }): LongformPublishPackage {
  const tr = opts.style.language === "tr";
  const lower = (s: string) => (tr ? s.toLocaleLowerCase("tr-TR") : s.toLowerCase());
  const original = scriptTitle(opts.script) || base.title;
  const { subject, headline, name } = documentarySubject(original, opts.script);
  if (!isNamedSubject(subject, name.replace(/^(King|Queen|Emperor|Kral|Kraliçe)\s+/i, ""), opts.script)) {
    // Kisi adi olmayan konu: yazarin (merak uyandiran) basligi kalir; aciklama yazarin kancasiyla baslar (2026 onerisi:
    // baslik vaadi tutmali, aciklamanin ilk satiri hikayenin kendisi); etiket/hashtag senaryonun one cikan adlarindan.
    const keys = scriptKeywords(opts.script, 8).filter((k) => !/(ians|eeks|ites|lar|ler)$/i.test(k));
    const main = keys[0] || "";
    const blocks = base.description.split("\n\n");
    const lastIsHashtags = blocks.length && /^#\S/.test(blocks[blocks.length - 1].trim());
    const oldTags = lastIsHashtags ? blocks.pop()!.trim().split(/\s+/) : [];
    const hashtags = [...oldTags.slice(0, 1), main ? `#${main.replace(/[^\p{L}\p{N}]/gu, "")}` : "", tr ? "#TarihBelgeseli" : "#HistoryDocumentary"]
      .filter((h, i, a) => h.length > 1 && a.findIndex((x) => lower(x) === lower(h)) === i)
      .slice(0, 4);
    const description = [...blocks, hashtags.join(" ")].filter((p) => p && p.trim()).join("\n\n").slice(0, 4900);
    const tags = clampTags([lower(original), ...keys.slice(0, 4).map(lower), ...keys.slice(0, 3).map((k) => `${lower(k)} ${tr ? "tarihi" : "history"}`), ...base.tags]);
    const titles = [original, ...base.titles].filter((t, i, a) => t && t.length <= 100 && a.indexOf(t) === i);
    return { ...base, titles, title: titles[0], description, tags };
  }
  const bare = name.replace(/^(King|Queen|Emperor|Kral|Kraliçe)\s+/i, "");
  const kind = tr ? "Tarih Belgeseli" : "History Documentary";
  const fit = (t: string) => (t.length <= 100 ? t : "");
  const titles = [
    headline ? fit(`${subject}: ${headline} | ${kind}`) : fit(`${subject} | ${kind}`),
    headline ? fit(tr ? `${name}'ın gerçek hikâyesi: ${headline}` : `The True Story of ${name}: ${headline}`) : "",
    original.length <= 100 ? original : "",
    base.titles[1] || "",
  ].filter((t, i, a) => t && a.indexOf(t) === i);

  // Senaryonun one cikan diger adlari (yer/kisi): "Sardis, Solon, Lydia"
  const others = scriptKeywords(opts.script, 10)
    .filter((k) => !lower(subject).includes(lower(k)) && lower(k) !== lower(bare))
    // Halk adlari ("Greeks", "Lydians") yer/kisi gibi okunmaz
    .filter((k) => !/(ians|eeks|ites|lar|ler)$/i.test(k))
    .slice(0, 4);
  const list = others.length > 1 ? `${others.slice(0, -1).join(", ")}${tr ? " ve " : " and "}${others[others.length - 1]}` : others[0] || "";
  const lead = tr
    ? `${subject}: ${name} kimdi, efsane ile tarih nerede ayrılıyor? Sakin anlatımlı bir antik tarih belgeseli${list ? `: ${list}` : ""}.`
    : `${subject}: who was ${name}, and where does the legend end and the history begin? A calm ancient history documentary${list ? ` featuring ${list}` : ""}.`;

  const blocks = base.description.split("\n\n");
  const lastIsHashtags = blocks.length && /^#\S/.test(blocks[blocks.length - 1].trim());
  const oldTags = lastIsHashtags ? blocks.pop()!.trim().split(/\s+/) : [];
  const hashtags = [...oldTags.slice(0, 1), `#${bare.replace(/[^\p{L}\p{N}]/gu, "")}`, tr ? "#TarihBelgeseli" : "#HistoryDocumentary", ...oldTags.slice(1)]
    .filter((h, i, a) => h.length > 1 && a.findIndex((x) => lower(x) === lower(h)) === i)
    .slice(0, 5);
  const description = [lead, ...blocks, hashtags.join(" ")].filter((p) => p && p.trim()).join("\n\n").slice(0, 4900);

  const n = lower(name);
  const b = lower(bare);
  const tags = clampTags([
    n,
    b,
    lower(subject),
    tr ? `${b} kimdir` : `who was ${b}`,
    tr ? `${b} tarihi` : `${b} history`,
    tr ? `${b} belgeseli` : `${b} documentary`,
    tr ? `${b} gerçek hikayesi` : `the true story of ${b}`,
    ...others.slice(0, 3).map((o) => (tr ? `${lower(o)} tarihi` : `${lower(o)} history`)),
    ...base.tags,
  ]);
  return { ...base, titles, title: titles[0], description, tags };
}
