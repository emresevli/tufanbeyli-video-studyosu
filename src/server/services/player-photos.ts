import fs from "node:fs";
import path from "node:path";
import { APP_ROOT, safeProjectPath } from "@/server/lib/paths";
import {
  PHOTO_MIN_WIDTH,
  buildPhotoAttribution,
  clubPhotoSlug,
  photoYear,
  titleNamesPlayer,
  foldName,
  freeLicense,
  looksLikeFootballer,
  looksLikeTennisPlayer,
  missExpired,
  nameMatches,
  playerPhotoSlug,
  stripHtml,
  type PhotoCredit,
  type PlayerPhotoCache,
  type PlayerPhotoMeta,
  type PlayerPhotoMiss,
} from "@/lib/player-photos";

/**
 * Oyuncu fotografi: Wikidata (P18) → Wikimedia Commons, yalniz ozgur lisans.
 * Onbellek: data/oyuncu-fotolari/<slug>.jpg + <slug>.json (bulunamadiysa {none:true}, 14 gun sonra yeniden).
 * Istekler sirali ve araliklidir (Wikimedia API kurallari: tanimlayici User-Agent, nazik hiz).
 */

export const PLAYER_PHOTO_DIR = path.join(APP_ROOT, "data", "oyuncu-fotolari");

const USER_AGENT =
  "TufanbeyliVideoStudyosu/1.0 (yerel masaustu paneli; mac sonu videolarinda ozgur lisansli oyuncu fotografi ve atif; node-fetch)";
const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
/** Commons'un standart kucuk resim basamaklarindan biri (keyfi genislikler kisitlaniyor). */
const THUMB_WIDTH = 1280;
const GAP_MS = 1200;
const TIMEOUT_MS = 15_000;

export interface PlayerPhotoHints {
  /** Takim adi (ayni adli birden cok futbolcu varsa P54 ile secmek icin; ayrica guncel kulup fotografi aramasi) */
  team?: string;
  /** Guncel kulup fotografi icin en eski cekim yili (varsayilan: bu yil - 1); 0 = kulup aramasi yok */
  minYear?: number;
  /** Wikidata aramasında hangi sporcu (varsayılan futbol; Court Lore "tennis") */
  sport?: "football" | "tennis";
}

export interface FoundPlayerPhoto extends PlayerPhotoMeta {
  /** Diskteki tam yol */
  path: string;
}

// ---------------------------------------------------------------------------
// Ag: sirali, aralikli, zaman asimli

let chain: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;

class TransientError extends Error {}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Tum Wikimedia istekleri tek kuyruktan gecer (paralel cagrilar da siraya girer). */
function queued<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task, task);
  chain = run.catch(() => undefined);
  return run;
}

async function politeFetch(url: string, kind: "json" | "binary"): Promise<Response> {
  return queued(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = lastRequestAt + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      lastRequestAt = Date.now();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": USER_AGENT, "Api-User-Agent": USER_AGENT, Accept: kind === "json" ? "application/json" : "image/*" },
          signal: ctrl.signal,
        });
        if (res.status === 429 || res.status === 503) {
          const ra = Number(res.headers.get("retry-after"));
          await res.arrayBuffer().catch(() => undefined);
          await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(60, ra) * 1000 : 5000 * (attempt + 1));
          continue;
        }
        return res;
      } catch (err) {
        if (attempt === 2) throw new TransientError(err instanceof Error ? err.message : String(err));
        await sleep(2000 * (attempt + 1));
      } finally {
        clearTimeout(timer);
      }
    }
    throw new TransientError("Wikimedia çok fazla istek dedi (429)");
  });
}

async function getJson<T>(base: string, params: Record<string, string>): Promise<T> {
  const url = `${base}?${new URLSearchParams({ format: "json", formatversion: "2", ...params }).toString()}`;
  const res = await politeFetch(url, "json");
  const text = await res.text();
  if (!res.ok) throw new TransientError(`HTTP ${res.status}`);
  try {
    return JSON.parse(text) as T;
  } catch {
    // "You are making too many requests" gibi duz metin
    throw new TransientError(text.slice(0, 120));
  }
}

// ---------------------------------------------------------------------------
// Wikidata

interface SearchHit {
  id: string;
  label?: string;
  description?: string;
  match?: { type: string; language: string; text: string };
}

interface EntityClaims {
  id: string;
  labels?: Record<string, { value: string }>;
  claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: unknown } }; rank?: string }>>;
}

async function searchFootballers(name: string, sport: PlayerPhotoHints["sport"] = "football"): Promise<SearchHit[]> {
  const fits = sport === "tennis" ? looksLikeTennisPlayer : looksLikeFootballer;
  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  for (const lang of ["tr", "en"]) {
    const r = await getJson<{ search?: SearchHit[] }>(WIKIDATA_API, {
      action: "wbsearchentities",
      search: name,
      language: lang,
      uselang: lang,
      type: "item",
      limit: "10",
    });
    for (const h of r.search ?? []) {
      if (seen.has(h.id)) continue;
      const shown = h.match?.text || h.label || "";
      if (!fits(h.description) ||!(nameMatches(name, shown) || nameMatches(name, h.label || ""))) continue;
      seen.add(h.id);
      hits.push(h);
    }
    if (hits.length) break;
  }
  return hits;
}

async function entities(ids: string[]): Promise<EntityClaims[]> {
  if (!ids.length) return [];
  const r = await getJson<{ entities?: Record<string, EntityClaims> }>(WIKIDATA_API, {
    action: "wbgetentities",
    ids: ids.slice(0, 50).join("|"),
    props: "claims|labels",
    languages: "tr|en",
  });
  return Object.values(r.entities ?? {});
}

function claimValues(e: EntityClaims, prop: string): unknown[] {
  const list = e.claims?.[prop] ?? [];
  const preferred = list.filter((c) => c.rank === "preferred");
  return (preferred.length ? preferred : list.filter((c) => c.rank !== "deprecated"))
    .map((c) => c.mainsnak?.datavalue?.value)
    .filter((v) => v !== undefined);
}

function itemIds(e: EntityClaims, prop: string): string[] {
  return (e.claims?.[prop] ?? [])
    .map((c) => (c.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id)
    .filter((id): id is string => !!id);
}

/** Ayni adli birden cok futbolcu: takim ipucu (P54) tutan ilk aday; tek kelimelik adda takim sart. */
async function chooseEntity(name: string, hits: SearchHit[], hints: PlayerPhotoHints): Promise<EntityClaims | null> {
  const ents = await entities(hits.map((h) => h.id));
  const ordered = hits.map((h) => ents.find((e) => e.id === h.id)).filter((e): e is EntityClaims => !!e);
  const singleWord = foldName(name).split(" ").length < 2;
  const team = hints.team ? foldName(hints.team) : "";
  if (!team || (ordered.length === 1 && !singleWord)) return ordered[0] ?? null;

  const teamIds = [...new Set(ordered.flatMap((e) => itemIds(e, "P54")))];
  const teamEnts = await entities(teamIds);
  const teamLabels = new Map(
    teamEnts.map((t) => [t.id, Object.values(t.labels ?? {}).map((l) => foldName(l.value))] as const)
  );
  const playsFor = (e: EntityClaims) =>
    itemIds(e, "P54").some((id) => (teamLabels.get(id) ?? []).some((l) => l.includes(team) || (l.length > 3 && team.includes(l))));
  const withTeam = ordered.find(playsFor);
  if (withTeam) return withTeam;
  return singleWord ? null : ordered[0] ?? null;
}

// ---------------------------------------------------------------------------
// Commons

interface ImageInfo {
  url?: string;
  thumburl?: string;
  thumbwidth?: number;
  thumbheight?: number;
  width?: number;
  height?: number;
  descriptionurl?: string;
  mime?: string;
  extmetadata?: Record<string, { value?: string }>;
}

async function commonsInfo(file: string): Promise<ImageInfo | null> {
  const r = await getJson<{ query?: { pages?: Array<{ imageinfo?: ImageInfo[]; missing?: boolean }> } }>(COMMONS_API, {
    action: "query",
    titles: `File:${file}`,
    prop: "imageinfo",
    iiprop: "url|extmetadata|size|mime",
    iiurlwidth: String(THUMB_WIDTH),
  });
  const page = r.query?.pages?.[0];
  return page?.imageinfo?.[0] ?? null;
}

// ---------------------------------------------------------------------------
// Onbellek

function cachePaths(name: string) {
  const slug = playerPhotoSlug(name);
  return { slug, json: path.join(PLAYER_PHOTO_DIR, `${slug}.json`) };
}

function readCache(name: string): PlayerPhotoCache | null {
  try {
    return JSON.parse(fs.readFileSync(cachePaths(name).json, "utf8")) as PlayerPhotoCache;
  } catch {
    return null;
  }
}

function writeCache(name: string, data: PlayerPhotoCache): void {
  fs.mkdirSync(PLAYER_PHOTO_DIR, { recursive: true });
  fs.writeFileSync(cachePaths(name).json, JSON.stringify(data, null, 2), "utf8");
}

function miss(name: string, reason: string): null {
  const data: PlayerPhotoMiss = { name, none: true, reason, fetchedAt: new Date().toISOString() };
  writeCache(name, data);
  return null;
}

function withPath(meta: PlayerPhotoMeta): FoundPlayerPhoto | null {
  const p = path.join(PLAYER_PHOTO_DIR, meta.localFile);
  return fs.existsSync(p) ? { ...meta, path: p } : null;
}

/** Yalniz onbellege bakar (ag yok). */
export function cachedPlayerPhoto(name: string): FoundPlayerPhoto | null | undefined {
  const c = readCache(name);
  if (!c) return undefined;
  if ("none" in c) return missExpired(c) ? undefined : null;
  return withPath(c) ?? undefined;
}

/**
 * Oyuncunun ozgur lisansli fotografini bulur (onbellek → Wikidata → Commons). Bulunamazsa null.
 * Gecici ag hatasinda null doner ama "bulunamadi" diye onbellege yazmaz.
 */
export async function findPlayerPhoto(name: string, hints: PlayerPhotoHints = {}): Promise<FoundPlayerPhoto | null> {
  const clean = (name || "").trim();
  if (clean.length < 2) return null;
  // Once guncel kulup fotografi (guncel forma), yoksa Wikidata'nin varsayilan fotografi
  if (hints.team && hints.minYear !== 0) {
    const club = await findClubPhoto(clean, hints.team, hints.minYear).catch(() => null);
    if (club) return club;
  }
  // Tenisçiler ayrı önbellek anahtarıyla (aynı adlı futbolcuyla karışmasın): "tennis Rafael Nadal"
  const key = hints.sport === "tennis" ? `tennis ${clean}` : clean;
  const cached = cachedPlayerPhoto(key);
  if (cached !== undefined) return cached;
  try {
    return await lookup(clean, hints, key);
  } catch (err) {
    if (err instanceof TransientError) return null;
    throw err;
  }
}

async function lookup(name: string, hints: PlayerPhotoHints, key = name): Promise<FoundPlayerPhoto | null> {
  const hits = await searchFootballers(name, hints.sport);
  if (!hits.length) return miss(key, hints.sport === "tennis" ? "Wikidata'da tenisçi bulunamadı" : "Wikidata'da futbolcu bulunamadı");
  const entity = await chooseEntity(name, hits, hints);
  if (!entity) return miss(key, "Takımla eşleşen futbolcu yok");
  const label = entity.labels?.tr?.value || entity.labels?.en?.value || name;
  const files = claimValues(entity, "P18").filter((v): v is string => typeof v === "string");
  if (!files.length) return miss(key, `${entity.id}: fotoğraf (P18) yok`);

  let lastReason = "";
  for (const file of files.slice(0, 3)) {
    const info = await commonsInfo(file);
    if (!info?.url) {
      lastReason = `${file}: Commons bilgisi yok`;
      continue;
    }
    const meta = info.extmetadata ?? {};
    const license = freeLicense(meta.LicenseShortName?.value, meta.License?.value);
    if (!license) {
      lastReason = `${file}: lisans özgür değil (${meta.LicenseShortName?.value ?? "?"})`;
      continue;
    }
    const imageUrl = info.thumburl || info.url;
    const width = info.thumbwidth || info.width || 0;
    const height = info.thumbheight || info.height || 0;
    if (width < PHOTO_MIN_WIDTH) {
      lastReason = `${file}: çok küçük (${width}px)`;
      continue;
    }
    const res = await politeFetch(imageUrl, "binary");
    if (!res.ok) throw new TransientError(`Görsel indirilemedi: HTTP ${res.status}`);
    const type = res.headers.get("content-type") || info.mime || "";
    const ext = /png/i.test(type) ? "png" : /webp/i.test(type) ? "webp" : /jpe?g/i.test(type) ? "jpg" : "";
    if (!ext) {
      lastReason = `${file}: desteklenmeyen tür (${type})`;
      continue;
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    const slug = playerPhotoSlug(key);
    fs.mkdirSync(PLAYER_PHOTO_DIR, { recursive: true });
    const localFile = `${slug}.${ext}`;
    fs.writeFileSync(path.join(PLAYER_PHOTO_DIR, localFile), buffer);
    const author = stripHtml(meta.Artist?.value) || stripHtml(meta.Credit?.value) || "Bilinmeyen yazar";
    const record: PlayerPhotoMeta = {
      name,
      qid: entity.id,
      label,
      file,
      sourceUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, "_"))}`,
      imageUrl,
      license,
      ...(meta.LicenseUrl?.value ? { licenseUrl: meta.LicenseUrl.value } : {}),
      author,
      localFile,
      width,
      height,
      fetchedAt: new Date().toISOString(),
    };
    writeCache(key, record);
    return { ...record, path: path.join(PLAYER_PHOTO_DIR, localFile) };
  }
  return miss(key, lastReason || "Uygun dosya yok");
}

/**
 * Birden cok oyuncu: sirali arar, toplam sure butcesi asilirsa kalanlar atlanir (onbellege yazilmaz,
 * bir sonraki uretimde denenir). Doner: foldName(ad) → foto.
 */
export async function findPlayerPhotos(
  players: Array<{ name: string; team?: string }>,
  options: { budgetMs?: number } = {}
): Promise<Map<string, FoundPlayerPhoto>> {
  const out = new Map<string, FoundPlayerPhoto>();
  const deadline = Date.now() + (options.budgetMs ?? 150_000);
  for (const p of players) {
    const key = foldName(p.name);
    if (out.has(key)) continue;
    const club = p.team ? cachedClubPhoto(p.name, p.team) : null;
    if (club) {
      out.set(key, club);
      continue;
    }
    const cached = cachedPlayerPhoto(p.name);
    // Kulup aramasi yapildi (ya da takim yok) ve eski foto varsa onu kullan; kulup aranmadiysa bir kez ara
    if (cached && club === null) {
      out.set(key, cached);
      continue;
    }
    if (Date.now() > deadline || (cached === null && club === null)) {
      if (cached) out.set(key, cached);
      continue;
    }
    const found = await findPlayerPhoto(p.name, { team: p.team });
    if (found) out.set(key, found);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Guncel kulup fotografi: Commons'ta "<ad>" <takim> aramasi, ozgur lisans, en yeni cekim yili

function clubCacheFile(name: string, team: string): string {
  return path.join(PLAYER_PHOTO_DIR, `${clubPhotoSlug(name, team)}.json`);
}

/** Yalniz onbellek: bulunduysa foto, "yok" kaydi tazeyse null, hic aranmadiysa undefined. */
export function cachedClubPhoto(name: string, team: string): FoundPlayerPhoto | null | undefined {
  try {
    const c = JSON.parse(fs.readFileSync(clubCacheFile(name, team), "utf8")) as PlayerPhotoCache;
    if ("none" in c) return missExpired(c) ? undefined : null;
    return withPath(c) ?? undefined;
  } catch {
    return undefined;
  }
}

export async function findClubPhoto(name: string, team: string, minYear?: number): Promise<FoundPlayerPhoto | null> {
  const cached = cachedClubPhoto(name, team);
  if (cached !== undefined) return cached;
  const since = minYear ?? new Date().getFullYear() - 1;
  const file = clubCacheFile(name, team);
  const missClub = (reason: string): null => {
    const data: PlayerPhotoMiss = { name, none: true, reason, fetchedAt: new Date().toISOString() };
    fs.mkdirSync(PLAYER_PHOTO_DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
    return null;
  };
  try {
    const search = await getJson<{ query?: { search?: Array<{ title: string }> } }>(COMMONS_API, {
      action: "query",
      list: "search",
      srsearch: `"${name}" ${team}`,
      srnamespace: "6",
      srlimit: "12",
    });
    // Tek kisilik kare: dosya adinda baska biri (" - ", " and ", " ve ", ",") geciyorsa elenir (tribun/grup karesi)
    const titles = (search.query?.search ?? [])
      .map((h) => h.title)
      .filter((t) => /\.(jpe?g|png|webp)$/i.test(t) && titleNamesPlayer(t, name) && !/\s[-–]\s|\s(and|ve|with|vs)\s|,/i.test(t.replace(/^File:/i, "")));
    if (!titles.length) return missClub(`Commons'ta "${name} ${team}" dosyası yok`);
    const info = await getJson<{ query?: { pages?: Array<{ title: string; imageinfo?: ImageInfo[] }> } }>(COMMONS_API, {
      action: "query",
      titles: titles.slice(0, 12).join("|"),
      prop: "imageinfo",
      iiprop: "url|extmetadata|size|mime",
      iiurlwidth: String(THUMB_WIDTH),
    });
    const candidates = (info.query?.pages ?? [])
      .map((p) => {
        const ii = p.imageinfo?.[0];
        const meta = ii?.extmetadata ?? {};
        return {
          title: p.title,
          ii,
          license: freeLicense(meta.LicenseShortName?.value, meta.License?.value),
          year: photoYear(meta.DateTimeOriginal?.value, meta.DateTime?.value, p.title),
          width: ii?.thumbwidth || ii?.width || 0,
          portrait: (ii?.thumbheight || ii?.height || 0) > (ii?.thumbwidth || ii?.width || 0) * 1.1,
        };
      })
      // Yalniz dik kare: yatay olanlar cogu zaman tribun/tunel/grup cekimi (oyuncu kucuk kaliyor)
      .filter((c) => c.ii?.url && c.license && c.portrait && c.year !== null && c.year >= since && c.width >= PHOTO_MIN_WIDTH)
      .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.width - a.width);
    const best = candidates[0];
    if (!best?.ii?.url || !best.license) return missClub(`${since} ve sonrası özgür lisanslı kulüp fotoğrafı yok`);
    const imageUrl = best.ii.thumburl || best.ii.url;
    const res = await politeFetch(imageUrl, "binary");
    if (!res.ok) throw new TransientError(`Görsel indirilemedi: HTTP ${res.status}`);
    const type = res.headers.get("content-type") || best.ii.mime || "";
    const ext = /png/i.test(type) ? "png" : /webp/i.test(type) ? "webp" : /jpe?g/i.test(type) ? "jpg" : "";
    if (!ext) return missClub(`desteklenmeyen tür (${type})`);
    const localFile = `${clubPhotoSlug(name, team)}.${ext}`;
    fs.mkdirSync(PLAYER_PHOTO_DIR, { recursive: true });
    fs.writeFileSync(path.join(PLAYER_PHOTO_DIR, localFile), Buffer.from(await res.arrayBuffer()));
    const meta = best.ii.extmetadata ?? {};
    const fileName = best.title.replace(/^File:/i, "");
    const record: PlayerPhotoMeta = {
      name,
      qid: "",
      label: name,
      file: fileName,
      sourceUrl: best.ii.descriptionurl || `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(fileName.replace(/ /g, "_"))}`,
      imageUrl,
      license: best.license,
      ...(meta.LicenseUrl?.value ? { licenseUrl: meta.LicenseUrl.value } : {}),
      author: stripHtml(meta.Artist?.value) || stripHtml(meta.Credit?.value) || "Bilinmeyen yazar",
      localFile,
      width: best.width,
      height: best.ii.thumbheight || best.ii.height || 0,
      fetchedAt: new Date().toISOString(),
    };
    fs.writeFileSync(file, JSON.stringify(record, null, 2), "utf8");
    return { ...record, path: path.join(PLAYER_PHOTO_DIR, localFile) };
  } catch (err) {
    if (err instanceof TransientError) return null;
    throw err;
  }
}

export function photoDataUrl(photo: Pick<FoundPlayerPhoto, "path" | "localFile">): string {
  const ext = path.extname(photo.localFile).slice(1).toLowerCase();
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  return `data:${mime};base64,${fs.readFileSync(photo.path).toString("base64")}`;
}

// ---------------------------------------------------------------------------
// Proje atif dosyasi: longform/foto-kaynaklari.json

export interface ProjectPhotoSources {
  createdAt: string;
  photos: Array<PhotoCredit & { file: string; licenseUrl?: string; cards: string[] }>;
}

export function photoSourcesFile(projectSlug: string): string {
  return safeProjectPath(projectSlug, "longform", "foto-kaynaklari.json");
}

export function readPhotoSources(projectSlug: string): ProjectPhotoSources | null {
  try {
    const data = JSON.parse(fs.readFileSync(photoSourcesFile(projectSlug), "utf8")) as ProjectPhotoSources;
    return Array.isArray(data.photos) ? data : null;
  } catch {
    return null;
  }
}

/**
 * Aciklamaya eklenecek atif blogu; projede foto-kaynaklari.json yoksa ya da bossa "".
 * Yayin paketi ve Shorts aciklamalari bunu kullanir.
 */
export function photoAttributionText(projectSlug: string, language: "tr" | "en" = "tr"): string {
  const data = readPhotoSources(projectSlug);
  if (!data?.photos.length) return "";
  return buildPhotoAttribution(data.photos, language);
}
