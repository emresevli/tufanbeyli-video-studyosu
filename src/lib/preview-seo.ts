/**
 * Mac ONU videosu icin arama odakli yayin paketi ve Shorts duzeni (Emre, 22.10.2026: "ne olursa olsun SEO semantik olsun").
 * Derbi oncesi aramalar: "<A> <B> kim kazanır", "derbi ne zaman", "hangi kanalda", "muhtemel 11", "<A> <B> maçı".
 * Videoda bunlarin hepsi gercekten anlatildigi icin baslik/aciklamada kullanilir (yaniltici vaat yok; "canlı izle"/"özet" YOK).
 */

import type { MatchPreview } from "@/lib/preview-cards";
import { clampTags, type LongformPublishPackage } from "@/lib/longform-publish";
import { asciiTr, hashtagOf } from "@/lib/sports-seo";
import type { ShortsSeo } from "@/lib/shorts-seo";

const lower = (s: string) => s.toLocaleLowerCase("tr-TR");

export function previewName(p: MatchPreview): string {
  return `${p.home.name} – ${p.away.name}`;
}

export function previewLead(p: MatchPreview): string {
  const when = [p.round ? `${p.competition} ${p.round}` : p.competition, [p.date, p.day, p.time].filter(Boolean).join(" "), p.venue].filter(Boolean).join(", ");
  const facts = [p.referee ? `Hakem: ${p.referee}` : "", p.broadcast ? `Yayın: ${p.broadcast}` : ""].filter(Boolean).join(" · ");
  return [
    `${previewName(p)} derbisi maç önü analizi (${when}).`,
    ...(facts ? [`${facts}.`] : []),
    "Bu videoda: puan durumu, form, son derbiler, eksikler ve muhtemel 11'ler, taktik savaşı, kilit düellolar ve kim kazanır.",
  ].join("\n");
}

export function previewHashtags(p: MatchPreview): string[] {
  return [hashtagOf(`${p.home.name} ${p.away.name}`), "#Derbi", hashtagOf(p.competition), "#MaçÖnü"].filter((h, i, a) => h.length > 1 && a.indexOf(h) === i);
}

export function previewTags(p: MatchPreview, baseTags: string): string[] {
  const H = lower(p.home.name);
  const A = lower(p.away.name);
  const hs = lower(p.home.short || p.home.name);
  const as = lower(p.away.short || p.away.name);
  const comp = lower(p.competition);
  const people = [...new Set([...p.duels.flatMap((d) => [d.home.name, d.away.name]), ...p.scorers.home.slice(0, 2).map((s) => s.name), ...p.scorers.away.slice(0, 2).map((s) => s.name)].map(lower))];
  // Aramalarda en sik bicimler (Emre'nin kanal verisi, 23.10.2026: "galatasaray lille", "lille galatasaray"): iki sira + "maçı" + kisaltma + tarih
  const day = (() => {
    const m = /^(\d{1,2})\.(\d{1,2})/.exec(p.date);
    const months = ["ocak", "şubat", "mart", "nisan", "mayıs", "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık"];
    return m ? `${Number(m[1])} ${months[Number(m[2]) - 1] ?? ""}`.trim() : "";
  })();
  return clampTags([
    `${H} ${A}`,
    `${H} ${A} maçı`,
    `${H} ${A} derbisi`,
    `${hs} ${as}`,
    `${hs} ${as} derbi`,
    ...(day ? [`${H} ${A} ${day}`] : []),
    `${H} ${A} kim kazanır`,
    `${H} ${A} maçı ne zaman`,
    `${H} ${A} hangi kanalda`,
    `${H} ${A} muhtemel 11`,
    `${hs} ${as} muhtemel 11`,
    `${A} ${H}`,
    "derbi ne zaman",
    "derbi analiz",
    p.round ? `${comp} ${lower(p.round)}` : comp,
    ...people.slice(0, 6),
    asciiTr(`${H} ${A} derbi`),
    asciiTr(`${H} ${A} muhtemel 11`),
    ...baseTags.split(",").map((t) => t.trim()).filter((t) => t && !/maç sonu/.test(t)),
  ]);
}

/** Genel taslaktan mac onu paketi (yazarin paragraflari, bolumler, kaynaklar ve foto atfi kalir). */
export function buildPreviewSeoPackage(base: LongformPublishPackage, p: MatchPreview, opts: { scriptTitle: string; channelName: string; baseTags: string }): LongformPublishPackage {
  const name = previewName(p);
  const fit = (t: string) => (t.length <= 100 ? t : "");
  const titles = [
    fit(`${name} Derbisi Kim Kazanır? | Muhtemel 11'ler, Eksikler ve Taktik Analiz`),
    fit(`${name} Derbisi Ne Zaman, Hangi Kanalda? Maç Önü Analiz | ${opts.channelName}`),
    opts.scriptTitle.length <= 100 ? opts.scriptTitle : "",
  ].filter((t, i, a) => t && a.indexOf(t) === i);
  const blocks = base.description.split("\n\n");
  if (blocks.length && /^#\S/.test(blocks[blocks.length - 1].trim())) blocks.pop();
  const description = [previewLead(p), ...blocks, previewHashtags(p).join(" ")].filter((x) => x && x.trim()).join("\n\n").slice(0, 4900);
  const pinnedComment = `${p.verdict.question} Skor tahmininizi yorumlara yazın; maç bitince maç sonu yorumuyla buradayız, abone olmayı unutmayın!`;
  return { ...base, titles, title: titles[0], description, tags: previewTags(p, opts.baseTags), pinnedComment };
}

export function previewShortsSeo(p: MatchPreview, baseTags: string): ShortsSeo {
  const name = previewName(p);
  const fit = (t: string) => (t.length <= 92 ? t : `${t.slice(0, 91).trimEnd()}…`);
  return {
    // Arama takim adlariyla geliyor (kanal verisi, 23.10.2026): adlar basta, bant sonda ("…Derbisi | Kim kazanır?"; "?:" yan yana gelmez)
    titleFor: (band, current) => {
      const b = (band || current.replace(/\s*#shorts\b/gi, "").replace(new RegExp(`\\s*[:|–-]?\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} Derbisi\\s*`, "i"), "")).replace(/[.:]+$/, "").trim();
      return fit(b ? `${name} Derbisi | ${b}` : `${name} Derbisi`);
    },
    lead: `${name} derbisi · ${[p.date, p.time].filter(Boolean).join(" ")}${p.venue ? ` · ${p.venue}` : ""}`,
    hashtags: [...previewHashtags(p).slice(0, 3), "#Shorts"].join(" "),
    tags: clampTags([...previewTags(p, baseTags).slice(0, 12), "shorts", "derbi shorts"], 400),
  };
}
