import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { HttpError, handle } from "@/server/lib/api";
import { sniffKind } from "@/server/lib/file-sniff";
import { APP_ROOT, PROJECTS_ROOT, isInsideProjectsRoot, nextAvailablePath, relocateStoredProjectFile } from "@/server/lib/paths";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 900;

/**
 * Video Kütüphanesi (04.11): içe aktarma (yükleme + VIDEO-GELEN kutusu), dışa aktarma (indirme ya da VIDEO-GIDEN klasörüne kopya).
 * Kütüphane projects/_kutuphane/videolar altında, böylece /api/media oynatır ve indirir.
 */
const LIBRARY_DIR = path.join(PROJECTS_ROOT, "_kutuphane", "videolar");
const EXPORT_DIR = process.env.VIDEO_GIDEN_DIR || path.join(process.cwd(), "data", "video-giden");
const VIDEO_EXT = new Set([".mp4", ".mov", ".webm", ".mkv", ".m4v"]);
const run = promisify(execFile);

type VideoItem = { name: string; path: string; size: number; modifiedAt: string; source: "library" | "project"; project?: string };

function item(file: string, source: VideoItem["source"], project?: string): VideoItem | null {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return null;
    return { name: path.basename(file), path: file, size: st.size, modifiedAt: st.mtime.toISOString(), source, project };
  } catch {
    return null;
  }
}

function listLibrary(): VideoItem[] {
  if (!fs.existsSync(LIBRARY_DIR)) return [];
  return fs
    .readdirSync(LIBRARY_DIR)
    .filter((n) => VIDEO_EXT.has(path.extname(n).toLowerCase()))
    .map((n) => item(path.join(LIBRARY_DIR, n), "library"))
    .filter((v): v is VideoItem => v !== null);
}

/** Stüdyoda hazırlanmış bitmiş videolar (projects/<slug>/output/final.mp4); ajanın projeleri (.ajan) listelenmez (Emre 04.11). */
function listProjectFinals(): VideoItem[] {
  return fs
    .readdirSync(PROJECTS_ROOT)
    .filter((d) => !d.startsWith("_") && !fs.existsSync(path.join(PROJECTS_ROOT, d, ".ajan")))
    .map((d) => item(path.join(PROJECTS_ROOT, d, "output", "final.mp4"), "project", d))
    .filter((v): v is VideoItem => v !== null);
}

/**
 * "Shorts yap" (04.11): kütüphane ya da stüdyo videosundan Shorts işi. İş klasörü projects/_kutuphane/shorts/<ad>/ (istek.json, durum.json,
 * shorts.mp4), kuyruk işi `kutuphane-shorts-<ad>`: hazırla (≥1080p + Whisper + seçim) → kes → eleştirmen → göz → yayın kapısı → bitir.
 * Yükleme yok: karar ana ajanda (KALITE-LISTESI 32). Kuyrukta düşük öncelik (3), çalışan işlerin arkasına girer.
 */
const SHORTS_DIR = path.join(PROJECTS_ROOT, "_kutuphane", "shorts");
const QUEUE_DIR = path.join(APP_ROOT, "data", "kuyruk");
// "yok" (Emre 04.11): kanalsız, yalnız dosya; kapanış kartı yok, rutinler yüklemez, dil istek.dil
const SHORTS_CHANNELS = { ka: { id: null, label: "Türkçe kanal" }, en: { id: null, label: "İngilizce kanal" }, yok: { id: null, label: "Yerelde tut" } } as const;
// Açık sürüm: "Shorts yap" otomasyonu kanala özel betiklere dayanır; betik pakette yoksa özellik kapalıdır.
const shortsVar = () => fs.existsSync(path.join(APP_ROOT, "scripts", "kutuphane-shorts.cjs")) && fs.existsSync(path.join(APP_ROOT, "scripts", "kuyruk", "ekle.cjs"));
type ShortsChannel = keyof typeof SHORTS_CHANNELS;
type ShortsJob = {
  id: string; video: string; kanal: ShortsChannel; kanalAd: string; createdAt: string;
  state: "sirada" | "calisiyor" | "hazir" | "hata" | "iptal"; step?: string; error?: string; bant?: string; notes?: string[]; output?: string; ahead?: string[];
};

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

function queueState(jobName: string): { dir: string; job: { tamam?: string[]; sonHata?: string; hata?: string } } | null {
  for (const dir of ["calisan", "bekleyen", "hata", "biten", "iptal"]) {
    const job = readJson<{ tamam?: string[]; sonHata?: string; hata?: string }>(path.join(QUEUE_DIR, dir, `${jobName}.json`));
    if (job) return { dir, job };
  }
  return null;
}

/** Sıradaki işin önündekiler (isci.cjs sırası: başlamış iş önce, sonra yüksek öncelik, sonra eski): "sırada" ne kadar bekler, sayfada görünsün. */
function queueAhead(jobName: string): string[] {
  type Q = { ad: string; oncelik?: number; olusturma?: string; tamam?: string[]; acil?: boolean };
  const read = (dir: string) => (fs.existsSync(path.join(QUEUE_DIR, dir)) ? fs.readdirSync(path.join(QUEUE_DIR, dir)) : [])
    .filter((f) => f.endsWith(".json")).map((f) => readJson<Q>(path.join(QUEUE_DIR, dir, f))).filter((j): j is Q => !!j?.ad);
  const running = read("calisan").map((j) => `${j.ad} (çalışıyor)`);
  const waiting = read("bekleyen").sort((a, b) => (Number(!!b.acil) - Number(!!a.acil)) || (Number(!!b.tamam?.length) - Number(!!a.tamam?.length)) || ((b.oncelik ?? 5) - (a.oncelik ?? 5)) || String(a.olusturma).localeCompare(String(b.olusturma)));
  const idx = waiting.findIndex((j) => j.ad === jobName);
  return [...running, ...waiting.slice(0, idx < 0 ? 0 : idx).map((j) => j.ad)];
}

function listShorts(): ShortsJob[] {
  if (!fs.existsSync(SHORTS_DIR)) return [];
  return fs.readdirSync(SHORTS_DIR).flatMap((id) => {
    const dir = path.join(SHORTS_DIR, id);
    const req = readJson<{ video: string; kanal: ShortsChannel; at: string }>(path.join(dir, "istek.json"));
    if (!req) return [];
    const st = readJson<{ durum: string; hata?: string; bant?: string; not?: string[] }>(path.join(dir, "durum.json"));
    const q = queueState(`kutuphane-shorts-${id}`);
    const output = path.join(dir, "shorts.mp4");
    let state: ShortsJob["state"] = "sirada";
    if (st?.durum === "hazir" && fs.existsSync(output)) state = "hazir";
    else if (q?.dir === "hata" || st?.durum === "hata") state = "hata";
    else if (q?.dir === "iptal") state = "iptal";
    else if (q?.dir === "calisan") state = "calisiyor";
    return [{
      id, video: req.video, kanal: req.kanal, kanalAd: SHORTS_CHANNELS[req.kanal]?.label ?? req.kanal, createdAt: req.at, state,
      step: q?.job.tamam?.length ? `${q.job.tamam.length}/6 adım` : undefined,
      error: state === "hata" ? st?.hata || q?.job.sonHata || q?.job.hata || "Kuyruk adımı düştü (ayrıntı kuyruk günlüğünde)" : undefined,
      bant: st?.bant, notes: st?.not, output: state === "hazir" ? output : undefined,
      ahead: state === "sirada" ? queueAhead(`kutuphane-shorts-${id}`) : undefined,
    }];
  });
}

function createShortsJob(body: { path?: string; kanal?: string; dil?: string; bas?: unknown; bit?: unknown; bant?: unknown; not?: unknown; sablon?: unknown }) {
  const src = relocateStoredProjectFile(body.path);
  if (!src || !isInsideProjectsRoot(fs.realpathSync(src)) || !VIDEO_EXT.has(path.extname(src).toLowerCase())) throw new HttpError(400, "Video bulunamadı");
  if (body.kanal !== "ka" && body.kanal !== "en" && body.kanal !== "yok") throw new HttpError(400, "Kanal seç: Türkçe, İngilizce ya da kanalsız");
  const kanal: ShortsChannel = body.kanal;
  const dil = kanal === "en" ? "en" : kanal === "ka" ? "tr" : body.dil === "en" ? "en" : "tr";
  const num = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));
  const bas = num(body.bas), bit = num(body.bit);
  if ((bas === undefined) !== (bit === undefined)) throw new HttpError(400, "Başlangıç ve bitişi birlikte gir ya da ikisini de boş bırak");
  if (bas !== undefined && bit !== undefined) {
    if (!Number.isFinite(bas) || !Number.isFinite(bit) || bas < 0 || bit <= bas) throw new HttpError(400, "Aralık geçersiz");
    if (bit - bas < 12 || bit - bas > 59) throw new HttpError(400, "Aralık 12-59 sn olmalı");
  }
  const bant = typeof body.bant === "string" ? body.bant.replace(/[\r\n"]/g, " ").trim().slice(0, 80) : "";
  const base = path.basename(src, path.extname(src)).toLowerCase().normalize("NFKD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "video";
  const id = `${base}-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`;
  const dir = path.join(SHORTS_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "istek.json"), JSON.stringify({ video: src, kanal, dil, bas, bit, bant: bant || undefined, sablon: body.sablon === "yok" ? "yok" : "otomatik", not: typeof body.not === "string" ? body.not.slice(0, 300) : undefined, at: new Date().toISOString() }, null, 2));
  fs.writeFileSync(path.join(dir, "durum.json"), JSON.stringify({ durum: "sirada", at: new Date().toISOString() }));
  const q = `"${dir.replace(/\\/g, "/")}"`, video = `"${dir.replace(/\\/g, "/")}/shorts.mp4"`;
  const job = {
    ad: `kutuphane-shorts-${id}`, ...(SHORTS_CHANNELS[kanal].id ? { kanal: SHORTS_CHANNELS[kanal].id } : {}), oncelik: 3, enCok: 2,
    aciklama: `Video Kütüphanesi → Shorts (${path.basename(src)}); ${kanal === "yok" ? "kanalsız, yalnız dosya" : "yükleme yok, karar ana ajanda"}`,
    adimlar: [
      { ad: "hazirla", komut: `node scripts/kutuphane-shorts.cjs hazirla ${q}`, gpu: false, zamanAsimiDk: 90 },
      { ad: "kes", komut: `node scripts/kutuphane-shorts.cjs kes ${q}`, gpu: false, zamanAsimiDk: 20 },
      { ad: "elest", komut: `node scripts/hareket/elestirmen.cjs ${video} --whisper-yok`, gpu: false, zamanAsimiDk: 15 },
      { ad: "goz", komut: `node scripts/kuyruk/goz.cjs ${video}`, gpu: false, zamanAsimiDk: 15 },
      { ad: "kapi", komut: `node scripts/hareket/kalite-kapisi.cjs --yayin ${video}`, gpu: false, zamanAsimiDk: 10 },
      { ad: "bitir", komut: `node scripts/kutuphane-shorts.cjs bitir ${q}`, gpu: false, zamanAsimiDk: 5 },
    ],
  };
  const tmp = path.join(dir, "kuyruk-isi.json");
  fs.writeFileSync(tmp, JSON.stringify(job, null, 2));
  return { id, tmp };
}

type InboxResult = { gelen: string; tasinan: string[]; hata: string[] };
// 04.11 hız: gelen kutusu taraması ayrı node süreci açıyor; en çok 2 dk'da bir taranır, arada son sonuç döner
let lastInbox: { at: number; value: InboxResult } | null = null;
async function scanInbox(): Promise<InboxResult> {
  if (lastInbox && Date.now() - lastInbox.at < 120_000) return { ...lastInbox.value, tasinan: [] };
  const value = await scanInboxNow();
  lastInbox = { at: Date.now(), value };
  return value;
}

async function scanInboxNow(): Promise<InboxResult> {
  const { stdout } = await run(process.execPath, [path.join(APP_ROOT, "scripts", "video-gelen.cjs")], { cwd: APP_ROOT, timeout: 120000 });
  return JSON.parse(stdout.trim().split("\n").pop() || "{}");
}

export async function GET() {
  return handle(async () => {
    const inbox = await scanInbox().catch((e: Error) => ({ gelen: "", tasinan: [] as string[], hata: [e.message] }));
    const byDate = (a: VideoItem, b: VideoItem) => b.modifiedAt.localeCompare(a.modifiedAt);
    return {
      inbox,
      exportDir: EXPORT_DIR,
      library: listLibrary().sort(byDate),
      projects: listProjectFinals().sort(byDate),
      shorts: listShorts().sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      shortsVar: shortsVar(),
    };
  });
}

/**
 * JSON gövde {action:"disa-aktar", path} → videoyu VIDEO-GIDEN klasörüne kopyalar.
 * Diğer gövde = ham video baytları, ?ad=<dosya adı> → kütüphaneye içe aktarır (akışla yazılır, bellek dolmaz).
 */
export async function POST(request: Request) {
  return handle(async () => {
    if ((request.headers.get("content-type") || "").includes("application/json")) {
      const body = (await request.json()) as { action?: string; path?: string; kanal?: string; bas?: unknown; bit?: unknown; bant?: unknown; not?: unknown; sablon?: unknown };
      if (body.action === "shorts") {
        if (!shortsVar()) throw new HttpError(501, "Kütüphaneden otomatik Shorts bu sürümde yok. Shorts'u video projesinin Shorts adımından üretebilirsiniz.");
        const { id, tmp } = createShortsJob(body);
        try {
          await run(process.execPath, [path.join(APP_ROOT, "scripts", "kuyruk", "ekle.cjs"), tmp], { cwd: APP_ROOT, timeout: 30000 });
        } catch (e) {
          fs.rmSync(path.join(SHORTS_DIR, id), { recursive: true, force: true });
          throw new HttpError(500, `Kuyruğa eklenemedi: ${(e as { stderr?: string }).stderr || (e as Error).message}`);
        }
        return { queued: id };
      }
      if (body.action !== "disa-aktar") throw new HttpError(400, "Bilinmeyen işlem");
      const src = relocateStoredProjectFile(body.path);
      if (!src || !isInsideProjectsRoot(fs.realpathSync(src)) || !VIDEO_EXT.has(path.extname(src).toLowerCase())) {
        throw new HttpError(400, "Video bulunamadı");
      }
      fs.mkdirSync(EXPORT_DIR, { recursive: true });
      const project = path.relative(PROJECTS_ROOT, src).split(path.sep)[0];
      const name = project === "_kutuphane" ? path.basename(src) : `${project}${path.extname(src)}`;
      const dest = nextAvailablePath(path.join(EXPORT_DIR, name));
      await fs.promises.copyFile(src, dest);
      return { exported: dest };
    }

    const url = new URL(request.url);
    const raw = path.basename(url.searchParams.get("ad") || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
    const ext = path.extname(raw).toLowerCase();
    if (!raw || !VIDEO_EXT.has(ext)) throw new HttpError(400, "Yalnız video dosyası (mp4, mov, webm, mkv, m4v)");
    if (!request.body) throw new HttpError(400, "Dosya gerekli");
    fs.mkdirSync(LIBRARY_DIR, { recursive: true });
    const dest = nextAvailablePath(path.join(LIBRARY_DIR, raw));
    const part = `${dest}.yukleniyor`;
    try {
      await pipeline(Readable.fromWeb(request.body as import("node:stream/web").ReadableStream), fs.createWriteStream(part));
      const head = Buffer.alloc(16);
      const fd = fs.openSync(part, "r");
      fs.readSync(fd, head, 0, 16, 0);
      fs.closeSync(fd);
      if (sniffKind(head) !== "video") throw new HttpError(400, "Dosya geçerli bir video değil");
      fs.renameSync(part, dest);
    } finally {
      fs.rmSync(part, { force: true });
    }
    return item(dest, "library");
  });
}
