import {
  effectiveMoments,
  foldKey,
  formatNumberTr,
  manOfTheMatch,
  matchResult,
  otherSide,
  sortedRatings,
  teamOf,
  type Side,
  type SportsMatch,
  type SportsMoment,
} from "@/lib/sports-match";

/**
 * "Mac sonu yorum" sablonu: sahne plani (hangi sahnede hangi grafik) + sahne isaretli senaryo iskeleti.
 * Grafik dosya adlari ve senaryo sahneleri AYNI plandan gelir; boylece S09a.png tam S09 sahnesine duser.
 *
 * Senaryo panelin bicimindedir (## [S01] Baslik). Bolumun ilk sahnesi "Bolum N: ..." basligini tasir
 * (bolum karti + YouTube bolumleri bunu okur). Emre'nin yorumu icin [YORUM: ...] yer tutuculari birakilir;
 * bunlar okunmadan once doldurulmali (unfilledPlaceholders).
 */

export type SportsCardKind =
  | "score"
  | "agenda"
  | "timeline"
  | "stats"
  | "moment"
  | "lineups"
  | "board"
  | "ratings"
  | "motm"
  | "subs"
  | "standings"
  | "next"
  | "outro"
  | "section"
  /** Oyuncu fotografli kart (Wikimedia Commons, ozgur lisans) — sahne planinda yok, sports-photo-plan ekler */
  | "player"
  | "duo";

/** Fotografli kartta bir oyuncu (src: data: URL; credit: kart kosesindeki atif). */
export interface PhotoCardPlayer {
  name: string;
  side: Side;
  src: string;
  credit: string;
  /** "GOL", "MAÇIN ADAMI", "OYUNCU NOTU" ... */
  tag: string;
  /** Buyuk yazilan deger: "61'", "8,5", "#45" */
  big?: string;
  lines?: string[];
  rating?: number;
  /** Fotografin dikey odagi (object-position y, %) */
  focusY?: number;
}

export interface SportsCardSpec {
  /** Dosya adi (uzantisiz): "S01", "S09a" */
  file: string;
  kind: SportsCardKind;
  side?: Side;
  moment?: SportsMoment;
  /** section karti icin */
  label?: string;
  title?: string;
  /** player (1) / duo (2) kartlari */
  players?: PhotoCardPlayer[];
}

export interface SportsScene {
  code: string;
  /** Senaryodaki sahne basligi ("Bolum 1: Macin hikayesi" ya da "Ikinci yari") */
  title: string;
  /** Hangi bolume ait (yorum notlarini eslemek icin) */
  chapter: ChapterKey;
  cards: SportsCardSpec[];
}

export type ChapterKey = "giris" | "hikaye" | "taktik" | "kritik" | "notlar" | "degisiklik" | "tablo" | "son";

export const SPORTS_CHAPTERS: { key: ChapterKey; label: string; title: string }[] = [
  { key: "giris", label: "Giriş", title: "Giriş" },
  { key: "hikaye", label: "Bölüm 1", title: "Maçın hikâyesi" },
  { key: "taktik", label: "Bölüm 2", title: "Taktik" },
  { key: "kritik", label: "Bölüm 3", title: "Kritik anlar" },
  { key: "notlar", label: "Bölüm 4", title: "Oyuncu notları" },
  { key: "degisiklik", label: "Bölüm 5", title: "Kulübe ve değişiklikler" },
  { key: "tablo", label: "Bölüm 6", title: "Tablo ve sıradaki maç" },
  { key: "son", label: "Son söz", title: "Son söz" },
];

function chapterHeading(key: ChapterKey): string {
  const c = SPORTS_CHAPTERS.find((x) => x.key === key)!;
  if (key === "giris" || key === "son") return c.label;
  return `${c.label}: ${c.title}`;
}

function subFiles(code: string, n: number): string[] {
  if (n <= 1) return [code];
  return Array.from({ length: n }, (_, i) => `${code}${String.fromCharCode(97 + i)}`);
}

/** Kritik anlari en fazla 3 sahneye (S09-S11) kronolojik paylastirir. */
function momentGroups(moments: SportsMoment[]): SportsMoment[][] {
  if (moments.length === 0) return [];
  const groups = Math.min(3, moments.length);
  const out: SportsMoment[][] = Array.from({ length: groups }, () => []);
  const per = Math.ceil(moments.length / groups);
  moments.forEach((m, i) => out[Math.min(groups - 1, Math.floor(i / per))].push(m));
  return out.filter((g) => g.length > 0);
}

export function planSportsScenes(match: SportsMatch): SportsScene[] {
  const focus = match.focus;
  const rival = otherSide(focus);
  const scenes: SportsScene[] = [];
  const add = (code: string, title: string, chapter: ChapterKey, cards: Omit<SportsCardSpec, "file">[]) => {
    const files = subFiles(code, cards.length);
    scenes.push({ code, title, chapter, cards: cards.map((c, i) => ({ ...c, file: files[i] })) });
  };

  const verdict = match.verdict?.trim();
  add("S01", `Giriş: ${verdict || scoreLine(match)}`, "giris", [{ kind: "score" }]);
  add("S02", "Bu videoda", "giris", [{ kind: "agenda" }]);

  add("S03", chapterHeading("hikaye"), "hikaye", [{ kind: "timeline" }]);
  add("S04", "Rakamlarla maç", "hikaye", match.stats.length ? [{ kind: "stats" }] : [{ kind: "timeline" }]);
  const moments = effectiveMoments(match);
  const turning = moments.find((m) => /cevir|kirilma|kopma|degistir/.test(foldKey(m.title))) ?? moments[0];
  add("S05", "Kırılma anı", "hikaye", turning ? [{ kind: "moment", moment: turning }] : [{ kind: "score" }]);

  const hasFocusLineup = (match.lineups[focus]?.players.length ?? 0) > 0;
  const hasRivalLineup = (match.lineups[rival]?.players.length ?? 0) > 0;
  add(
    "S06",
    chapterHeading("taktik"),
    "taktik",
    hasFocusLineup || hasRivalLineup ? [{ kind: "lineups" }] : [{ kind: "section", label: "BÖLÜM 2", title: "Taktik" }]
  );
  add(
    "S07",
    `${teamOf(match, focus).name} nasıl oynadı`,
    "taktik",
    hasFocusLineup ? [{ kind: "board", side: focus }] : [{ kind: "stats" }]
  );
  add(
    "S08",
    `${teamOf(match, rival).name} nasıl oynadı`,
    "taktik",
    hasRivalLineup ? [{ kind: "board", side: rival }] : [{ kind: "stats" }]
  );

  // Kirilma ani S05'te gosterildiyse (baska an da varsa) Kritik anlar'da tekrar etmez.
  const groups = momentGroups(moments.length > 1 && turning ? moments.filter((m) => m !== turning) : moments);
  if (groups.length === 0) {
    add("S09", chapterHeading("kritik"), "kritik", [{ kind: "timeline" }]);
  } else {
    groups.forEach((g, i) =>
      add(
        `S${String(9 + i).padStart(2, "0")}`,
        i === 0 ? chapterHeading("kritik") : g.map((m) => `${m.minute}'`).join(", "),
        "kritik",
        g.map((m) => ({ kind: "moment" as const, moment: m }))
      )
    );
  }

  const focusRatings = sortedRatings(match, focus);
  const rivalRatings = sortedRatings(match, rival);
  const ratingCards: Omit<SportsCardSpec, "file">[] = [];
  if (focusRatings.length) ratingCards.push({ kind: "ratings", side: focus });
  if (rivalRatings.length) ratingCards.push({ kind: "ratings", side: rival });
  if (!ratingCards.length) ratingCards.push({ kind: "section", label: "BÖLÜM 4", title: "Oyuncu notları" });
  add("S12", chapterHeading("notlar"), "notlar", ratingCards);
  add("S13", "Maçın adamı", "notlar", manOfTheMatch(match) ? [{ kind: "motm" }] : [{ kind: "ratings", side: focus }]);

  add(
    "S14",
    chapterHeading("degisiklik"),
    "degisiklik",
    match.substitutions.length ? [{ kind: "subs" }] : hasFocusLineup ? [{ kind: "board", side: focus }] : [{ kind: "section", label: "BÖLÜM 5", title: "Kulübe ve değişiklikler" }]
  );

  const tableCards: Omit<SportsCardSpec, "file">[] = [];
  if (match.standings.length) tableCards.push({ kind: "standings" });
  if (match.next) tableCards.push({ kind: "next" });
  if (!tableCards.length) tableCards.push({ kind: "section", label: "BÖLÜM 6", title: "Tablo ve sıradaki maç" });
  add("S15", chapterHeading("tablo"), "tablo", tableCards);

  add("S16", chapterHeading("son"), "son", [{ kind: "outro" }]);
  return scenes;
}

/** Bolum kartlari (sahneye bagli degil; istege bagli ara kart olarak spor-grafikleri klasorune yazilir). */
export function sectionCards(): SportsCardSpec[] {
  return SPORTS_CHAPTERS.filter((c) => c.key !== "giris").map((c, i) => ({
    file: `bolum-${i + 1}`,
    kind: "section" as const,
    label: c.key === "son" ? "SON SÖZ" : c.label.toLocaleUpperCase("tr-TR"),
    title: c.key === "son" ? "Toparlayalım" : c.title,
  }));
}

/** Dikey (1080x1920, Shorts) varyanti olan kartlar */
export const VERTICAL_KINDS: SportsCardKind[] = ["score", "stats", "moment", "motm", "next"];

// ---------------------------------------------------------------------------
// Senaryo iskeleti

export function scoreLine(match: SportsMatch): string {
  return `${match.home.name} ${match.score.home}-${match.score.away} ${match.away.name}`;
}

/** Emre'nin notlari: "Taktik: ..." gibi satirlar ilgili bolume gider; anahtarsizlar iskeletin basina. */
export function parseCommentaryNotes(text: string): { byChapter: Partial<Record<ChapterKey, string[]>>; loose: string[] } {
  const byChapter: Partial<Record<ChapterKey, string[]>> = {};
  const loose: string[] = [];
  for (const raw of (text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([^:]{2,30}):\s*(.+)$/.exec(line);
    const key = m ? chapterKeyOf(m[1]) : null;
    if (m && key) (byChapter[key] ??= []).push(m[2].trim());
    else loose.push(line);
  }
  return { byChapter, loose };
}

function chapterKeyOf(raw: string): ChapterKey | null {
  const k = foldKey(raw);
  if (/^(giris|acilis|kanca)$/.test(k)) return "giris";
  if (/^(hikaye|macin hikayesi|mac|bolum 1|ilk yari|ikinci yari)$/.test(k)) return "hikaye";
  if (/^(taktik|bolum 2|dizilis)$/.test(k)) return "taktik";
  if (/^(kritik|kritik anlar|bolum 3|hakem|goller)$/.test(k)) return "kritik";
  if (/^(notlar|oyuncu notlari|oyuncular|bolum 4)$/.test(k)) return "notlar";
  if (/^(degisiklik|degisiklikler|kulube|teknik direktor|td|bolum 5)$/.test(k)) return "degisiklik";
  if (/^(tablo|puan|puan durumu|siradaki|bolum 6)$/.test(k)) return "tablo";
  if (/^(son|son soz|kapanis|sonuc)$/.test(k)) return "son";
  return null;
}

const PLACEHOLDER = /\[YORUM:[^\]]*\]/g;

/** Doldurulmamis [YORUM: ...] yer tutuculari (seslendirmeden once sifir olmali). */
export function unfilledPlaceholders(script: string): string[] {
  return script.match(PLACEHOLDER) ?? [];
}

function yorum(hint: string, notes?: string[]): string[] {
  if (notes && notes.length) return notes;
  return [`[YORUM: ${hint}]`];
}

function goalSentence(match: SportsMatch, i: number): string {
  const g = match.goals[i];
  let h = 0;
  let a = 0;
  for (const x of match.goals.slice(0, i + 1)) {
    if (x.team === "home") h += 1;
    else a += 1;
  }
  const team = teamOf(match, g.team).name;
  const how = g.ownGoal ? " kendi kalesine" : g.penalty ? " penaltıdan" : "";
  const assist = g.assist ? ` Asist ${g.assist}.` : "";
  return `${g.minute}. dakika: ${g.player}${how} ${team} için skoru ${h}-${a} yaptı.${assist}`;
}

function statSentence(match: SportsMatch, label: string): string | null {
  const s = match.stats.find((x) => foldKey(x.label).includes(foldKey(label)));
  if (!s) return null;
  const v = (n: number) => (s.percent ? `yüzde ${formatNumberTr(n)}` : formatNumberTr(n));
  return `${s.label}: ${match.home.name} ${v(s.home)}, ${match.away.name} ${v(s.away)}.`;
}

function resultSentence(match: SportsMatch): string {
  const r = matchResult(match);
  const where = [match.competition, match.venue].filter(Boolean).join(", ");
  const base = `Maç bitti: ${match.home.name} ${match.score.home}, ${match.away.name} ${match.score.away}.`;
  const outcome =
    r === "draw"
      ? "Puanlar paylaşıldı."
      : r === "home"
        ? `${match.home.name} sahasında kazandı.`
        : `${match.away.name} deplasmandan galibiyetle dönüyor.`;
  return [base, outcome, where ? `${where}.` : ""].filter(Boolean).join(" ");
}

export interface SkeletonOptions {
  /** Emre'nin yorum notlari (bolum anahtarli satirlar) */
  notes?: string;
  /** Kanal adi: abone cagrisinda kullanilir */
  channelName?: string;
}

export function buildMatchScript(match: SportsMatch, options: SkeletonOptions = {}): string {
  const { byChapter, loose } = parseCommentaryNotes(options.notes ?? "");
  const focus = teamOf(match, match.focus);
  const rival = teamOf(match, otherSide(match.focus));
  const scenes = planSportsScenes(match);
  const channel = options.channelName || match.brand.name;
  const out: string[] = [];

  out.push(`# ${scoreLine(match)} | Maç Sonu Yorum`);
  out.push("");
  out.push("Bu iskelet maç verisinden yazıldı. [YORUM: ...] satırlarını kendi sözlerinle değiştir; doldurulmayan yer tutucu seslendirmede okunur.");
  if (loose.length) {
    out.push("");
    out.push("Notların (okunmaz, ilgili sahneye taşı):");
    for (const l of loose) out.push(`- ${l}`);
  }
  out.push("");

  const used = new Set<ChapterKey>();
  const chapterNotes = (key: ChapterKey): string[] | undefined => {
    if (used.has(key)) return undefined;
    used.add(key);
    return byChapter[key];
  };

  for (const scene of scenes) {
    out.push(`## [${scene.code}] ${scene.title}`);
    const lines: string[] = [];
    switch (scene.code) {
      case "S01":
        lines.push(resultSentence(match));
        lines.push(...yorum("Tek cümlelik hükmün: bu maçı bir cümleyle nasıl özetlersin? İlk 15 saniye kanca.", chapterNotes("giris")));
        break;
      case "S02":
        lines.push("Bu videoda maçın hikâyesini, taktik tabloyu, kritik anları ve oyuncu notlarını konuşacağız.");
        lines.push(
          channel
            ? `${channel} kanalına yeniysen abone olmayı unutma; her büyük maçtan sonra buradayız.`
            : "Kanala yeniysen abone olmayı unutma; her büyük maçtan sonra buradayız."
        );
        break;
      case "S03": {
        const ht = match.halftime;
        if (ht) lines.push(`İlk yarı ${match.home.name} ${ht.home}, ${match.away.name} ${ht.away} bitti.`);
        const firstHalf = match.goals.map((g, i) => ({ g, i })).filter(({ g }) => Number.parseInt(g.minute, 10) <= 45);
        for (const { i } of firstHalf) lines.push(goalSentence(match, i));
        if (!ht && firstHalf.length === 0) lines.push("İlk yarıda gol sesi çıkmadı.");
        lines.push(...yorum("İlk yarıda oyunun gidişatı: kim üstündü, neden?", chapterNotes("hikaye")));
        break;
      }
      case "S04": {
        const secondHalf = match.goals.map((g, i) => ({ g, i })).filter(({ g }) => Number.parseInt(g.minute, 10) > 45);
        for (const { i } of secondHalf) lines.push(goalSentence(match, i));
        for (const label of ["sahip", "şut", "isabetli", "xg"]) {
          const s = statSentence(match, label);
          if (s && !lines.includes(s)) lines.push(s);
        }
        lines.push("[YORUM: Rakamlar oyunun gerçeğini anlatıyor mu? İkinci yarıda ne değişti?]");
        break;
      }
      case "S05": {
        const m = scene.cards[0]?.moment;
        if (m) lines.push(`${m.minute}. dakika: ${m.title}.${m.text ? ` ${m.text}.` : ""}`.replace(/\.\./g, "."));
        lines.push("[YORUM: Maç bu anda neden döndü?]");
        break;
      }
      case "S06": {
        const fl = match.lineups[match.focus];
        const rl = match.lineups[otherSide(match.focus)];
        if (fl?.formation) lines.push(`${focus.name} ${fl.formation} dizilişiyle başladı.`);
        if (rl?.formation) lines.push(`${rival.name} sahaya ${rl.formation} ile çıktı.`);
        lines.push(...yorum("İlk 11 tercihi: sürpriz var mı, doğru muydu?", chapterNotes("taktik")));
        break;
      }
      case "S07": {
        const coach = match.lineups[match.focus]?.coach;
        if (coach) lines.push(`${coach} takımı şöyle kurdu.`);
        lines.push(`[YORUM: ${focus.name} pres, oyun kurma ve kanat kullanımı.]`);
        break;
      }
      case "S08":
        lines.push(`[YORUM: ${rival.name} nasıl oynadı, nerede zorladı, nerede açık verdi?]`);
        break;
      case "S12": {
        const best = sortedRatings(match, match.focus);
        if (best.length) {
          lines.push(`Notlar 10 üzerinden, benim gözümden.`);
          for (const r of best.slice(0, 5)) lines.push(`${r.name}: ${formatNumberTr(r.rating)}.${r.comment ? ` ${r.comment}.` : ""}`.replace(/\.\./g, "."));
          const worst = best[best.length - 1];
          if (best.length > 5 && worst) lines.push(`En düşük not: ${worst.name}, ${formatNumberTr(worst.rating)}.`);
        }
        lines.push(...yorum("Sınıfta kalan kim, sürpriz performans kim?", chapterNotes("notlar")));
        break;
      }
      case "S13": {
        const motm = manOfTheMatch(match);
        if (motm) lines.push(`Maçın adamı: ${motm.name}${motm.rating ? `, ${formatNumberTr(motm.rating)}` : ""}.`);
        lines.push("[YORUM: Neden o? Tek cümle.]");
        break;
      }
      case "S14": {
        for (const s of match.substitutions.filter((x) => x.team === match.focus)) {
          lines.push(`${s.minute}. dakika: ${s.out} çıktı, ${s.in} girdi.`);
        }
        lines.push(...yorum("Teknik direktörün değişiklikleri işe yaradı mı?", chapterNotes("degisiklik")));
        break;
      }
      case "S15": {
        const row = match.standings.find((r) => foldKey(r.team) === foldKey(focus.name));
        if (row) lines.push(`${focus.name} ${row.pts} puanla ${row.pos}. sırada.`);
        if (match.next) {
          lines.push(
            `Sıradaki maç: ${match.next.home} - ${match.next.away}${match.next.date ? `, ${match.next.date}` : ""}.`
          );
        }
        lines.push(...yorum("Tur / şampiyonluk ihtimali ve sıradaki maç beklentin.", chapterNotes("tablo")));
        break;
      }
      case "S16":
        lines.push(...yorum("Tek cümlelik özet.", chapterNotes("son")));
        lines.push("Sence maçın adamı kim? Yorumlarda yaz.");
        lines.push("Video hoşuna gittiyse beğen ve abone ol; bir sonraki maçta görüşürüz.");
        break;
      default: {
        // Kritik an sahneleri (S09-S11)
        if (scene.chapter === "kritik") {
          for (const card of scene.cards) {
            const m = card.moment;
            if (!m) continue;
            lines.push(`${m.minute}. dakika: ${m.title}.${m.text ? ` ${m.text}.` : ""}`.replace(/\.\./g, "."));
          }
          if (scene.cards.every((c) => !c.moment)) {
            for (let i = 0; i < match.goals.length; i++) lines.push(goalSentence(match, i));
          }
          const reds = match.cards.filter((c) => c.type !== "yellow");
          if (scene.code === "S09" && reds.length) {
            for (const c of reds) lines.push(`${c.minute}. dakika: ${c.player} kırmızı kart gördü.`);
          }
          lines.push(...yorum("Bu anlar hakkında ne düşünüyorsun? Hakem kararları, kaçan fırsatlar.", chapterNotes("kritik")));
        }
      }
    }
    out.push(...lines);
    out.push("");
  }

  if (match.sources.length) {
    out.push("## Kaynaklar");
    for (const s of match.sources) out.push(`- ${s}`);
    out.push("");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

/** Grafik dosya adlari (uzantili), sahne sirasiyla. */
export function sceneImageFiles(match: SportsMatch): string[] {
  return planSportsScenes(match).flatMap((s) => s.cards.map((c) => `${c.file}.png`));
}
