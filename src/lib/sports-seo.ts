/**
 * Mac sonu videosu icin arama odakli (SEO) yayin paketi (Emre, 22.10.2026: "insanlar maclardan sonra ne ariyorsa
 * karsilarina cikalim"). Genel taslagi (longform-publish.ts) mac verisiyle yeniden kurar:
 *   - Baslik aranan kalipla baslar: "Lille 2-4 Galatasaray Maç Sonu | <yazarin kancasi>". Arama sonucunda ilk ~60 karakter gorunur.
 *   - Aciklamanin ilk iki satiri (aramada gorunen kisim) mac adi, skor, turnuva, tarih ve golleri dogal cumleyle verir.
 *   - Etiketler: takim cifti (iki sira, kisaltma, Turkce harfsiz), golculer, macin adami, teknik direktor, turnuva.
 *   - Hashtag'ler (ilk ucu basligin ustunde gorunur): #LilleGalatasaray #Galatasaray #ŞampiyonlarLigi #MaçSonu.
 * YouTube'un yaniltici meta veri ve anahtar kelime doldurma kurali yuzunden: baslikta "özet"/"goller" vaadi yok (videoda mac
 * goruntusu yok); aciklamada "özeti" kelimesi durust bir cumleyle ve "maç görüntüsü içermez" notuyla gecer; kelime listesi yok.
 */

import type { SportsMatch } from "@/lib/sports-match";
import { clampTags, scriptTitle, type LongformPublishPackage } from "@/lib/longform-publish";

const lower = (s: string) => s.toLocaleLowerCase("tr-TR");

/** "Şampiyonlar Ligi" → "sampiyonlar ligi" (Turkce klavyesiz yazanlar icin). */
export function asciiTr(s: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };
  return s.replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => map[c]).normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** "Şampiyonlar Ligi" → "#ŞampiyonlarLigi" */
export function hashtagOf(text: string): string {
  const words = (text.match(/[\p{L}\p{N}]+/gu) || []).map((w) => w.charAt(0).toLocaleUpperCase("tr-TR") + w.slice(1));
  return words.length ? `#${words.join("")}` : "";
}

export interface MatchTitleParts {
  home: string;
  away: string;
  /** Yazarin basligindaki kanca ("Fransa'da DÖRT gol!"); yoksa bos */
  hook: string;
}

/**
 * Senaryo basligi "Fransa'da DÖRT gol! Lille 2-4 Galatasaray | Maç sonu" → takim adlari yazarin Turkce yazimiyla
 * (ESPN "Slavia Prague" der, izleyici "Slavia Prag" arar) + kanca. Skor kalibi yoksa mac verisindeki adlar.
 */
export function splitMatchTitle(title: string, match: SportsMatch): MatchTitleParts {
  const score = `${match.score.home}-${match.score.away}`;
  const at = title.indexOf(score);
  let home = match.home.name;
  let away = match.away.name;
  let rest = title;
  if (at >= 0) {
    const before = title.slice(0, at);
    const after = title.slice(at + score.length);
    const homeAt = lower(before).lastIndexOf(lower(match.home.name));
    const homeStart = homeAt >= 0 ? homeAt : Math.max(0, before.search(/\S+\s*$/));
    home = before.slice(homeStart).trim() || home;
    const awayMatch = /^\s*([^|:!?]+?)\s*(?=[|:!?]|$)/.exec(after);
    away = awayMatch?.[1].trim() || away;
    rest = `${before.slice(0, homeStart)} ${after.slice(awayMatch ? awayMatch[0].length : 0)}`;
  }
  const hook = rest
    .split("|")
    .map((s) => s.trim())
    .filter((s) => s && !/^ma[çc]\s*sonu\b/i.test(s) && !/^kırılma anı$/i.test(s))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return { home, away, hook };
}

function goalLabel(g: SportsMatch["goals"][number]): string {
  const note = g.ownGoal ? " (kendi kalesine)" : g.penalty ? " (pen.)" : "";
  return `${g.minute}' ${g.player}${note}`;
}

/** Arama sonucunda gorunen ilk satirlar: mac adi + skor + turnuva + tarih + goller. */
export function matchSearchLead(match: SportsMatch, parts: MatchTitleParts): string {
  const name = `${parts.home} ${match.score.home}-${match.score.away} ${parts.away}`;
  const where = [match.competition, match.date, match.venue].filter(Boolean).join(", ");
  const lines = [`${name} maç sonu yorumu: maçın özeti, golleri ve analizi${where ? ` (${where})` : ""}.`];
  if (match.goals.length) lines.push(`Goller: ${match.goals.map(goalLabel).join(", ")}.`);
  if (match.manOfTheMatch) lines.push(`Maçın adamı: ${match.manOfTheMatch}.`);
  return lines.join("\n");
}

export function matchHashtags(match: SportsMatch, parts: MatchTitleParts): string[] {
  const focus = match.focus === "home" ? parts.home : match.focus === "away" ? parts.away : "";
  const tags = [hashtagOf(`${parts.home} ${parts.away}`), focus ? hashtagOf(focus) : "", hashtagOf(match.competition), "#MaçSonu"];
  return tags.filter((t, i, a) => t.length > 1 && a.findIndex((x) => lower(x) === lower(t)) === i).slice(0, 5);
}

export function matchTags(match: SportsMatch, parts: MatchTitleParts, baseTags: string): string[] {
  const H = lower(parts.home);
  const A = lower(parts.away);
  const s = `${match.score.home}-${match.score.away}`;
  const shorts = [match.home.short, match.away.short].map((x) => lower(x || ""));
  const focus = match.focus === "home" ? H : match.focus === "away" ? A : "";
  const comp = lower(match.competition || "");
  const scorers = [...new Set(match.goals.filter((g) => !g.ownGoal).map((g) => lower(g.player)))];
  const coaches = [match.lineups.home?.coach, match.lineups.away?.coach].filter((c): c is string => !!c).map(lower);
  const raw = [
    `${H} ${A}`,
    `${H} ${s} ${A}`,
    `${H} ${A} maç sonu`,
    `${H} ${A} maçı`,
    `${A} ${H}`,
    shorts[0] || shorts[1] ? `${shorts[0] || H} ${shorts[1] || A}` : "",
    focus ? `${focus} maçı` : "",
    focus ? `${focus} maç sonu yorum` : "",
    focus && comp ? `${focus} ${comp}` : "",
    comp,
    ...scorers.slice(0, 5),
    match.manOfTheMatch ? lower(match.manOfTheMatch) : "",
    ...coaches,
    asciiTr(`${H} ${A} mac sonu`),
    focus ? asciiTr(`${focus} maci`) : "",
    // Avrupa maçında kanalın sabit "süper lig" etiketi yanlış eşleşme getirir
    ...baseTags.split(",").map((t) => t.trim()).filter((t) => !(comp && lower(t) === "süper lig" && comp !== "süper lig")),
  ];
  return clampTags(raw.filter(Boolean).map((t) => t.replace(/\s+/g, " ").trim()));
}

/**
 * Genel taslaktan mac sonu paketi: baslik, aciklama basi/sonu, etiketler ve hashtag'ler mac verisinden.
 * Yazarin aciklama paragraflari, bolumler, kaynaklar, muzik ve foto atfi aynen kalir.
 */
export function buildMatchSeoPackage(base: LongformPublishPackage, match: SportsMatch, opts: { script: string; channelName: string; baseTags: string }): LongformPublishPackage {
  const original = scriptTitle(opts.script) || base.title;
  const parts = splitMatchTitle(original, match);
  const name = `${parts.home} ${match.score.home}-${match.score.away} ${parts.away}`;
  const fit = (t: string) => (t.length <= 100 ? t : "");
  const titles = [
    parts.hook ? fit(`${name} Maç Sonu | ${parts.hook}`) : "",
    fit(`${name} Maç Sonu Yorum${match.competition ? ` | ${match.competition}` : ""}`),
    original.length <= 100 ? original : "",
    fit(`${name} | Maç sonu yorumu ve analiz | ${opts.channelName}`),
  ].filter((t, i, a) => t && a.indexOf(t) === i);

  const blocks = base.description.split("\n\n");
  if (blocks.length && /^#\S/.test(blocks[blocks.length - 1].trim())) blocks.pop();
  const description = [
    matchSearchLead(match, parts),
    ...blocks,
    matchHashtags(match, parts).join(" "),
  ]
    .filter((p) => p && p.trim())
    .join("\n\n")
    .slice(0, 4900);

  // Ilk (sabitlenecek) yorum: yorum yazdiran soru + maca ozel secenekler + abone cagrisi ("siz" dili)
  // Kanal "siz" diliyle konusur; senaryodaki "Sence …?" sorusu yorumda "Sizce"ye cevrilir
  const question = (base.pinnedComment.trim() || "Bu maçın kırılma anı sizce neydi?").replace(/(?<!\p{L})Sence(?!\p{L})/gu, "Sizce").replace(/(?<!\p{L})sence(?!\p{L})/gu, "sizce");
  const pinnedComment = `${question} Maç sonu yorumunuzu ve ${name} maçındaki favori oyuncunuzu yorumlara yazın; üç büyüklerin her maçından sonra buradayız, abone olmayı unutmayın!`;
  return { ...base, titles, title: titles[0], description, tags: matchTags(match, parts, opts.baseTags), pinnedComment };
}
