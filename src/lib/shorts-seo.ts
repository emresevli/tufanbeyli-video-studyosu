/**
 * Shorts metinleri icin arama odakli (SEO) duzen (Emre, 22.10.2026: "hepsini düzenle, süreklilik sağla").
 * shorts.md'deki her blokta Baslik ve Etiketler yeniden yazilir, Aciklama'nin basina arama satiri, sonuna hashtag satiri eklenir.
 * Bant, Cumleler ve Muzik alanlarina dokunmaz: render degismez, yalniz metin. Ikinci kez uygulanirsa ayni sonucu verir.
 *   Mac:      "Fişi çeken gol: Lille 2-4 Galatasaray #shorts" · "Lille 2-4 Galatasaray maç sonu · Şampiyonlar Ligi"
 *   Belgesel: "<cumle basligi> | King Croesus #shorts"       · "Croesus of Lydia | History Documentary"
 */

import type { SportsMatch } from "@/lib/sports-match";
import { matchHashtags, matchTags, splitMatchTitle } from "@/lib/sports-seo";
import { documentarySubject } from "@/lib/documentary-seo";
import { clampTags } from "@/lib/longform-publish";

export interface ShortsSeo {
  /** band: "Fişi çeken gol"; current: mevcut baslik (#shorts'suz) */
  titleFor(band: string, current: string): string;
  lead: string;
  hashtags: string;
  tags: string[];
  /** "Videonun tamamı kanalda: …" / "Full story: …" satirinin yeni hali (yayin paketinin guncel basligiyla); bos = dokunma */
  fullLine?: string;
}

const fit = (t: string) => (t.length <= 92 ? t : `${t.slice(0, 91).trimEnd()}…`);
const stripShorts = (t: string) => t.replace(/\s*#shorts\b/gi, "").trim();

export function sportsShortsSeo(match: SportsMatch, script: string, title: string, baseTags: string): ShortsSeo {
  const parts = splitMatchTitle(title, match);
  const name = `${parts.home} ${match.score.home}-${match.score.away} ${parts.away}`;
  return {
    titleFor: (band, current) => fit(`${(band || stripShorts(current)).replace(/[.!:]+$/, "")}: ${name}`),
    lead: `${name} maç sonu${match.competition ? ` · ${match.competition}` : ""}`,
    hashtags: [...matchHashtags(match, parts).slice(0, 3), "#Shorts"].join(" "),
    tags: clampTags([...matchTags(match, parts, baseTags).slice(0, 12), "shorts", "maç sonu shorts"], 400),
  };
}

export function documentaryShortsSeo(script: string, title: string, language: "en" | "tr", publishTags: string[]): ShortsSeo {
  const tr = language === "tr";
  const { subject, name } = documentarySubject(title, script);
  const bare = name.replace(/^(King|Queen|Emperor|Kral|Kraliçe)\s+/i, "");
  return {
    titleFor: (band, current) => {
      const base = stripShorts(current) || band;
      return base.toLowerCase().includes(bare.toLowerCase()) ? fit(base) : fit(`${base.replace(/[.:]+$/, "")} | ${name}`);
    },
    lead: `${subject} | ${tr ? "Tarih Belgeseli" : "History Documentary"}`,
    hashtags: [`#${bare.replace(/[^\p{L}\p{N}]/gu, "")}`, tr ? "#Tarih" : "#AncientHistory", tr ? "#TarihBelgeseli" : "#History", "#Shorts"].join(" "),
    tags: clampTags([...publishTags.slice(0, 12), tr ? "tarih shorts" : "history shorts", "shorts"], 400),
  };
}

/** shorts.md metnine SEO duzenini uygular (bloklar "### slug" ile ayrilir; Aciklama son alan). */
export function applyShortsSeo(spec: string, seo: ShortsSeo): string {
  const blocks = spec.split(/(?=^###\s)/m);
  return blocks
    .map((block) => {
      if (!/^###\s/.test(block)) return block;
      const lines = block.replace(/\s+$/, "").split(/\r?\n/);
      const band = lines.map((l) => /^(?:bant|band)\s*:\s*(.*)$/i.exec(l)?.[1]).find((v) => v !== undefined) ?? "";
      const descAt = lines.findIndex((l) => /^(açıklama|aciklama|description)\s*:/i.test(l));
      for (let i = 0; i < lines.length; i++) {
        if (descAt >= 0 && i > descAt) break;
        const t = /^(başlık|baslik|title)\s*:\s*(.*)$/i.exec(lines[i]);
        if (t) lines[i] = `${t[1]}: ${seo.titleFor(band.trim(), t[2])} #shorts`;
        if (/^(etiketler|tags)\s*:/i.test(lines[i])) lines[i] = `Etiketler: ${seo.tags.join(", ")}`;
      }
      if (descAt < 0) return `${lines.join("\n")}\n\n`;
      const head = lines.slice(0, descAt + 1);
      const inline = /^(?:açıklama|aciklama|description)\s*:\s*(.*)$/i.exec(lines[descAt])?.[1].trim();
      if (inline) head[descAt] = lines[descAt].replace(/:\s*.*$/, ":");
      let body = [...(inline ? [inline] : []), ...lines.slice(descAt + 1)];
      // Eski SEO satirlarini sok (tekrar uygulamada ust uste binmesin)
      while (body.length && (body[0].trim() === "" || body[0].trim() === seo.lead)) body.shift();
      while (body.length && (body[body.length - 1].trim() === "" || /^#\S+(\s+#\S+)*$/.test(body[body.length - 1].trim()))) body.pop();
      if (seo.fullLine) body = body.map((l) => (/^(Videonun tamamı kanalda|Full story)\s*:/i.test(l.trim()) ? seo.fullLine! : l));
      body = [seo.lead, "", ...body, "", seo.hashtags];
      return `${[...head, ...body].join("\n")}\n\n`;
    })
    .join("")
    .replace(/\n{3,}(?=###)/g, "\n\n");
}
