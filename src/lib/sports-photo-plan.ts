import {
  foldKey,
  formatNumberTr,
  manOfTheMatch,
  minuteValue,
  otherSide,
  sortedRatings,
  teamOf,
  type Side,
  type SportsGoal,
  type SportsMatch,
} from "@/lib/sports-match";
import { foldName } from "@/lib/player-photos";
import type { PhotoCardPlayer, SportsCardSpec, SportsScene } from "@/lib/sports-script";

/**
 * Mac ici oyuncu fotograflari: hangi sahneye hangi fotografli kart eklenecek.
 *
 * Mevcut sahne dosyalari degismez; fotografli kartlar ayni sahnenin SONRAKI harfleridir:
 *   S13.png (macin adami)        → S13b.png (foto)
 *   S12a.png, S12b.png (notlar)  → S12c.png, S12d.png ...
 * Montaj (planSceneBeats) bir sahnedeki gorselleri ad sirasiyla anlatima yayar; boylece fotograflar
 * sahne boyunca doner. Fotografi olmayan oyuncu icin kart eklenmez.
 */

export interface PlayerPhotoRef {
  /** data: URL */
  src: string;
  /** Kart atif satiri */
  credit: string;
  focusY?: number;
}

export type PhotoLookup = (name: string) => PlayerPhotoRef | null;

export interface PhotoCardPlan {
  scene: string;
  spec: SportsCardSpec;
  /** Karttaki oyuncu adlari (atif dosyasi icin) */
  players: string[];
}

/** Fotografi aranacak oyuncular, oncelik sirasiyla (ag cagrisi sayisini sinirlamak icin kesilir). */
export function photoCandidates(match: SportsMatch, limit = 16): Array<{ name: string; side: Side; team: string }> {
  const out: Array<{ name: string; side: Side; team: string }> = [];
  const seen = new Set<string>();
  const add = (name: string | undefined, side: Side | undefined) => {
    const n = (name || "").trim();
    if (!n || !side) return;
    const k = foldName(n);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ name: n, side, team: teamOf(match, side).name });
  };
  const focus = match.focus;
  const rival = otherSide(focus);
  const motm = manOfTheMatch(match);
  if (motm) add(motm.name, motm.team ?? sideOfPlayer(match, motm.name) ?? focus);
  for (const g of match.goals) if (!g.ownGoal) add(g.player, g.team);
  for (const g of match.goals) if (!g.ownGoal) add(g.assist, g.team);
  for (const r of sortedRatings(match, focus).slice(0, 6)) add(r.name, focus);
  for (const r of sortedRatings(match, rival).slice(0, 2)) add(r.name, rival);
  for (const s of match.substitutions.filter((x) => x.team === focus)) add(s.in, focus);
  for (const c of match.cards) if (c.type !== "yellow") add(c.player, c.team);
  return out.slice(0, limit);
}

/** Oyuncunun takimi: kadro, goller, notlar, degisiklikler. */
export function sideOfPlayer(match: SportsMatch, name: string): Side | null {
  const k = foldName(name);
  for (const side of ["home", "away"] as Side[]) {
    if (match.lineups[side]?.players.some((p) => foldName(p.name) === k)) return side;
  }
  const g = match.goals.find((x) => foldName(x.player) === k || foldName(x.assist || "") === k);
  if (g) return g.team;
  const r = match.ratings.find((x) => foldName(x.name) === k && x.team);
  if (r?.team) return r.team;
  const s = match.substitutions.find((x) => foldName(x.in) === k || foldName(x.out) === k);
  return s?.team ?? null;
}

/** "S13" (tek kart) → S13b, S13c ...; "S12a, S12b" → S12c ... */
export function extraSceneFiles(scene: Pick<SportsScene, "code" | "cards">, count: number): string[] {
  const used = scene.cards.length;
  const start = used <= 1 ? 1 : used;
  const out: string[] = [];
  for (let i = 0; i < count && start + i < 26; i++) out.push(`${scene.code}${String.fromCharCode(97 + start + i)}`);
  return out;
}

function runningScore(match: SportsMatch, goal: SportsGoal): string {
  let h = 0;
  let a = 0;
  for (const g of match.goals) {
    if (g.team === "home") h += 1;
    else a += 1;
    if (g === goal) break;
  }
  return `${h}-${a}`;
}

function positionLabel(match: SportsMatch, side: Side, name: string): string | null {
  const lineup = match.lineups[side];
  const p = lineup?.players.find((x) => foldName(x.name) === foldName(name));
  if (!p || !lineup) return null;
  const last = Math.max(...lineup.players.map((x) => x.line));
  if (p.line === 0) return "Kaleci";
  if (p.line === 1) return "Defans";
  if (p.line === last) return "Forvet";
  return "Orta saha";
}

function shirt(match: SportsMatch, side: Side, name: string): number | undefined {
  return match.lineups[side]?.players.find((x) => foldName(x.name) === foldName(name))?.number;
}

/** Kritik an ↔ gol: ayni dakika, yoksa an metninde golcunun soyadi. */
function goalOfMoment(match: SportsMatch, m: { minute: string; title: string; text: string }): SportsGoal | null {
  const min = minuteValue(m.minute);
  const sameMinute = match.goals.find((g) => minuteValue(g.minute) === min);
  if (sameMinute) return sameMinute;
  const text = foldKey(`${m.title} ${m.text}`);
  return (
    match.goals.find((g) => {
      const last = foldKey(g.player).split(" ").pop() || "";
      return last.length > 2 && text.includes(last);
    }) ?? null
  );
}

export function planPhotoCards(match: SportsMatch, scenes: SportsScene[], photoOf: PhotoLookup): PhotoCardPlan[] {
  const focus = match.focus;
  const rival = otherSide(focus);
  const byScene = new Map<string, Array<{ players: PhotoCardPlayer[]; title?: string }>>();
  const featured = new Map<string, number>();
  const push = (scene: string, players: PhotoCardPlayer[], title?: string) => {
    if (!players.length) return;
    const list = byScene.get(scene) ?? [];
    list.push({ players, title });
    byScene.set(scene, list);
    for (const p of players) featured.set(foldName(p.name), (featured.get(foldName(p.name)) ?? 0) + 1);
  };
  const player = (name: string, side: Side, extra: Omit<PhotoCardPlayer, "name" | "side" | "src" | "credit">): PhotoCardPlayer | null => {
    const ref = photoOf(name);
    if (!ref) return null;
    return { name, side, src: ref.src, credit: ref.credit, focusY: ref.focusY, ...extra };
  };
  const sceneOf = (code: string) => scenes.find((s) => s.code === code);

  // 1) Goller: gol anlatilan kritik an sahnesinde; ana denk gelmeyenler ilk / ikinci yari sahnesinde (S03 / S04).
  const covered = new Set<SportsGoal>();
  for (const scene of scenes) {
    if (scene.chapter !== "kritik" && scene.code !== "S05") continue;
    for (const card of scene.cards) {
      if (card.kind !== "moment" || !card.moment) continue;
      const goal = goalOfMoment(match, card.moment);
      if (!goal || covered.has(goal)) continue;
      covered.add(goal);
      if (goal.ownGoal) continue;
      push(scene.code, goalCard(match, goal, player), `${goal.minute}' · GOL`);
    }
  }
  const leftovers = match.goals.filter((g) => !covered.has(g) && !g.ownGoal);
  for (const half of [
    { code: "S03", goals: leftovers.filter((g) => minuteValue(g.minute) <= 45) },
    { code: "S04", goals: leftovers.filter((g) => minuteValue(g.minute) > 45) },
  ]) {
    if (!sceneOf(half.code)) continue;
    // Ayni oyuncunun golleri tek kartta: "7' · 39'"
    const byPlayer = new Map<string, SportsGoal[]>();
    for (const g of half.goals) byPlayer.set(foldName(g.player), [...(byPlayer.get(foldName(g.player)) ?? []), g]);
    for (const goals of byPlayer.values()) {
      if (goals.length === 1) {
        push(half.code, goalCard(match, goals[0], player), `${goals[0].minute}' · GOL`);
        continue;
      }
      const g = goals[0];
      const p = player(g.player, g.team, {
        tag: `${goals.length} GOL`,
        big: goals.map((x) => `${x.minute}'`).join(" · "),
        lines: [`${teamOf(match, g.team).name} formasıyla`, ...goals.filter((x) => x.assist).map((x) => `${x.minute}' asist: ${x.assist}`)].slice(0, 3),
      });
      if (p) push(half.code, [p]);
    }
  }

  // 2) Macin adami (S13 macin adami kartiysa)
  const motm = manOfTheMatch(match);
  const s13 = sceneOf("S13");
  if (motm && s13?.cards.some((c) => c.kind === "motm")) {
    const side = motm.team ?? sideOfPlayer(match, motm.name) ?? focus;
    const p = player(motm.name, side, {
      tag: "MAÇIN ADAMI",
      big: motm.rating ? formatNumberTr(motm.rating) : undefined,
      rating: motm.rating || undefined,
      lines: [motm.comment, teamOf(match, side).name].filter((x): x is string => !!x),
    });
    if (p) push("S13", [p]);
  }

  // 3) Oyuncu notlari (S12): odak takimin en iyi 3'u (macin adami S13'te), rakibin en iyisi
  if (sceneOf("S12")?.cards.some((c) => c.kind === "ratings")) {
    const motmKey = motm ? foldName(motm.name) : "";
    let n = 0;
    for (const r of sortedRatings(match, focus)) {
      if (n >= 3) break;
      if (foldName(r.name) === motmKey && sortedRatings(match, focus).length > 3) continue;
      const p = player(r.name, focus, { tag: "OYUNCU NOTU", big: formatNumberTr(r.rating), rating: r.rating, lines: r.comment ? [r.comment] : [] });
      if (!p) continue;
      push("S12", [p]);
      n++;
    }
    for (const r of sortedRatings(match, rival)) {
      if (r.team !== rival) continue;
      const p = player(r.name, rival, { tag: "RAKİPTE EN İYİ", big: formatNumberTr(r.rating), rating: r.rating, lines: r.comment ? [r.comment] : [] });
      if (p) {
        push("S12", [p]);
        break;
      }
    }
  }

  // 4) Taktik (S07 odak, S08 rakip): henuz kartta gorunmeyen kilit oyuncular
  const keyPlayers = (side: Side, max: number, allowRepeat: boolean) => {
    const ranked = [
      ...sortedRatings(match, side).map((r) => r.name),
      ...match.goals.filter((g) => g.team === side && !g.ownGoal).map((g) => g.player),
      ...(match.lineups[side]?.players ?? []).map((p) => p.name),
    ];
    const seen = new Set<string>();
    const fresh: string[] = [];
    const repeat: string[] = [];
    for (const name of ranked) {
      const k = foldName(name);
      if (seen.has(k) || sideOfPlayer(match, name) !== side) continue;
      seen.add(k);
      if (!photoOf(name)) continue;
      (featured.has(k) ? repeat : fresh).push(name);
    }
    return [...fresh, ...(allowRepeat ? repeat : [])].slice(0, max);
  };
  for (const [code, side, max] of [
    ["S07", focus, 2],
    ["S08", rival, 1],
  ] as const) {
    const scene = sceneOf(code);
    if (!scene?.cards.some((c) => c.kind === "board")) continue;
    for (const name of keyPlayers(side, max, code === "S08")) {
      const rating = match.ratings.find((r) => foldName(r.name) === foldName(name));
      const num = shirt(match, side, name);
      const p = player(name, side, {
        tag: "KİLİT OYUNCU",
        big: num !== undefined ? `#${num}` : undefined,
        lines: [positionLabel(match, side, name), rating?.comment].filter((x): x is string => !!x),
      });
      if (p) push(code, [p]);
    }
  }

  // 5) Degisiklikler (S14): oyuna giren odak oyunculari (en fazla 3)
  if (sceneOf("S14")?.cards.some((c) => c.kind === "subs")) {
    let n = 0;
    for (const s of match.substitutions.filter((x) => x.team === focus)) {
      if (n >= 3) break;
      const p = player(s.in, focus, { tag: "OYUNA GİRDİ", big: `${s.minute}'`, lines: [`${s.out} yerine`] });
      if (!p) continue;
      push("S14", [p]);
      n++;
    }
  }

  // Dosya adlari: sahnenin mevcut kartlarindan sonraki harfler
  const out: PhotoCardPlan[] = [];
  for (const scene of scenes) {
    const list = byScene.get(scene.code);
    if (!list?.length) continue;
    const files = extraSceneFiles(scene, list.length);
    list.slice(0, files.length).forEach((item, i) => {
      out.push({
        scene: scene.code,
        players: item.players.map((p) => p.name),
        spec: {
          file: files[i],
          kind: item.players.length > 1 ? "duo" : "player",
          side: item.players[0].side,
          title: item.title,
          players: item.players,
        },
      });
    });
  }
  return out;
}

/** Gol karti: golcu (+ fotografi varsa asist yapan, ikili kart). Golcunun fotografi yoksa asist yapan tek. */
function goalCard(
  match: SportsMatch,
  goal: SportsGoal,
  player: (name: string, side: Side, extra: Omit<PhotoCardPlayer, "name" | "side" | "src" | "credit">) => PhotoCardPlayer | null
): PhotoCardPlayer[] {
  const score = runningScore(match, goal);
  const scorer = player(goal.player, goal.team, {
    tag: goal.penalty ? "PENALTI GOLÜ" : "GOL",
    big: `${goal.minute}'`,
    lines: [
      `Skor ${score}`,
      goal.assist ? `Asist: ${goal.assist}` : "",
      goal.note ? goal.note.charAt(0).toLocaleUpperCase("tr-TR") + goal.note.slice(1) : "",
    ].filter(Boolean),
  });
  const assister = goal.assist
    ? player(goal.assist, goal.team, { tag: "ASİST", big: `${goal.minute}'`, lines: [`${goal.player} golünde`] })
    : null;
  if (scorer && assister) return [scorer, assister];
  if (scorer) return [scorer];
  return assister ? [assister] : [];
}
