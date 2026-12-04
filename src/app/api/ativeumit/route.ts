import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { HttpError, handle } from "@/server/lib/api";
import { APP_ROOT, PROJECTS_ROOT, isInsideProjectsRoot, relocateStoredProjectFile } from "@/server/lib/paths";
import { ATIVEUMIT_KATEGORILER } from "@/lib/ativeumit-slot";
import { kanalListesi, planKaldir, planTakvimi, planla, readYayin, yayinKaydet, type PlanlaOge, type Yayin } from "@/server/services/ativeumit-yayin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * AtiveÜmit Shorts Alanı (04.11 Emre): bir videodan 3-30 otomatik Shorts (PC komik/güçlü anları bulur) ve/veya elle seçilen anlar.
 * İş klasörü projects/_kutuphane/ativeumit/<id>/ (istek.json, durum.json, adaylar.json, onay.json, secimler.json, sNN/…).
 * Adımlar scripts/ativeumit/ativeumit.cjs; her Shorts kutuphane-shorts.cjs hattından geçer (large-v3 altyazı, yayın şablonu).
 * Çıkanlar Yerel Kanal'da aTi ve Ümit kanalına bağlı düşer.
 *
 * v2 (05.11): içe aktarırken oyun adı + kategori + kanal. Varsayılan akış yalnız dokum + sec yapıp adaylar.json yazar
 * (durum "onay-bekliyor", render YOK); "onayla" eylemi yalnız onaylı anlar için ikinci kuyruk işini (ativeumit-<id>-r1) açar:
 * kur → hazirla/kes/elest/[goz]/bitir → meta → ozet. Yayın metni sNN/yayin.json; "planla" günde 2 yuva atar (12:00Z/18:00Z);
 * yükleyici src/server/services/ativeumit-yayin.ts (instrumentation'dan 5 dk tick). GET ?video=<id> kaynağı Range ile akıtır.
 */
const WORK_DIR = path.join(PROJECTS_ROOT, "_kutuphane", "ativeumit");
const LIBRARY_DIR = path.join(PROJECTS_ROOT, "_kutuphane", "videolar");
const QUEUE_DIR = path.join(APP_ROOT, "data", "kuyruk");
const VIDEO_EXT = new Set([".mp4", ".mov", ".webm", ".mkv", ".m4v"]);
const BETIK = "node scripts/ativeumit/ativeumit.cjs";
const run = promisify(execFile);

type Video = { name: string; path: string; size: number; modifiedAt: string };
type Moment = { bas: number; bit: number; not?: string };
type ShortItem = {
  no: number; state: "sirada" | "calisiyor" | "hazir" | "hata"; s: number; e: number; kaynak: "oto" | "elle";
  baslik?: string; neden?: string; model?: number | null; output?: string; error?: string; sablon?: string; yayin?: Yayin | null;
};
type Aday = { no: number; bas: number; bit: number; puan: number | null; neden: string; baslikOnerisi: string; elle: boolean };
type Batch = {
  id: string; video: string; adet: number; elle: number; dil: string; createdAt: string;
  state: "sirada" | "calisiyor" | "bitti" | "hata" | "iptal" | "onay-bekliyor"; step?: string; error?: string; ahead: number; shorts: ShortItem[];
  oyun: string; kategori: string; kanal: string | null; onayAkis: boolean; sure: number; adaylar: Aday[]; onaylandi: boolean;
};
type KAdim = { ad: string; komut: string; gpu: boolean; vram?: number; zamanAsimiDk: number };

const readJson = <T,>(file: string): T | null => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
};

function listVideos(): Video[] {
  if (!fs.existsSync(LIBRARY_DIR)) return [];
  return fs
    .readdirSync(LIBRARY_DIR)
    .filter((n) => VIDEO_EXT.has(path.extname(n).toLowerCase()))
    .flatMap((n) => {
      try {
        const st = fs.statSync(path.join(LIBRARY_DIR, n));
        return [{ name: n, path: path.join(LIBRARY_DIR, n), size: st.size, modifiedAt: st.mtime.toISOString() }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

function queueDir(jobName: string): string | null {
  for (const dir of ["calisan", "bekleyen", "hata", "biten", "iptal"]) if (fs.existsSync(path.join(QUEUE_DIR, dir, `${jobName}.json`))) return dir;
  return null;
}

/** Bekleyen işin önündeki iş sayısı (isci.cjs sırası, kütüphane sayfasıyla aynı). */
function aheadCount(jobName: string): number {
  type Q = { ad: string; oncelik?: number; olusturma?: string; tamam?: string[]; acil?: boolean };
  const read = (dir: string) => (fs.existsSync(path.join(QUEUE_DIR, dir)) ? fs.readdirSync(path.join(QUEUE_DIR, dir)) : [])
    .filter((f) => f.endsWith(".json")).map((f) => readJson<Q>(path.join(QUEUE_DIR, dir, f))).filter((j): j is Q => !!j?.ad);
  const waiting = read("bekleyen").sort((a, b) => (Number(!!b.acil) - Number(!!a.acil)) || (Number(!!b.tamam?.length) - Number(!!a.tamam?.length)) || ((b.oncelik ?? 5) - (a.oncelik ?? 5)) || String(a.olusturma).localeCompare(String(b.olusturma)));
  const idx = waiting.findIndex((j) => j.ad === jobName);
  return idx < 0 ? 0 : read("calisan").length + idx;
}

function listBatches(): Batch[] {
  if (!fs.existsSync(WORK_DIR)) return [];
  return fs.readdirSync(WORK_DIR).flatMap((id) => {
    const dir = path.join(WORK_DIR, id);
    const req = readJson<{ video: string; adet: number; anlar?: Moment[]; dil: string; at: string; oyun?: string; kategori?: string; kanal?: string; onayAkis?: boolean; sure?: number }>(path.join(dir, "istek.json"));
    if (!req) return [];
    const st = readJson<{ durum: string; adim?: string; hata?: string }>(path.join(dir, "durum.json"));
    const onayVar = fs.existsSync(path.join(dir, "onay.json"));
    const jobName = onayVar ? `ativeumit-${id}-r1` : `ativeumit-${id}`;
    const q = queueDir(jobName);
    const adaylar = st?.durum === "onay-bekliyor" ? (readJson<Aday[]>(path.join(dir, "adaylar.json")) ?? []) : [];
    const sel = readJson<Array<{ no: number; s: number; e: number; kaynak: "oto" | "elle"; neden?: string; baslik?: string; model?: number | null }>>(path.join(dir, "secimler.json")) ?? [];
    const shorts: ShortItem[] = sel.map((x) => {
      const sd = path.join(dir, `s${String(x.no).padStart(2, "0")}`);
      const ds = readJson<{ durum: string; hata?: string; sablon?: string }>(path.join(sd, "durum.json"));
      const out = path.join(sd, "shorts.mp4");
      const state: ShortItem["state"] = ds?.durum === "hazir" && fs.existsSync(out) ? "hazir" : ds?.durum === "hata" ? "hata" : ds && ds.durum !== "sirada" ? "calisiyor" : "sirada";
      return { ...x, state, output: state === "hazir" ? out : undefined, error: ds?.hata, sablon: ds?.sablon, yayin: readYayin(id, x.no) };
    });
    let state: Batch["state"] = "sirada";
    if (st?.durum === "onay-bekliyor") state = "onay-bekliyor";
    else if (st?.durum === "bitti") state = "bitti";
    else if (q === "hata" || st?.durum === "hata") state = "hata";
    else if (q === "iptal") state = "iptal";
    else if (q === "calisan") state = "calisiyor";
    else if (q === "biten") state = "bitti";
    return [{
      id, video: req.video, adet: req.adet, elle: req.anlar?.length ?? 0, dil: req.dil, createdAt: req.at, state,
      step: st?.adim, error: st?.hata, ahead: state === "sirada" ? aheadCount(jobName) : 0, shorts,
      oyun: req.oyun ?? "", kategori: req.kategori ?? "20", kanal: req.kanal ?? null, onayAkis: !!req.onayAkis, sure: req.sure ?? 0, adaylar, onaylandi: onayVar,
    }];
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function probeSeconds(file: string): Promise<number> {
  return run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file], { timeout: 30000 })
    .then(({ stdout }) => Number(stdout.trim()) || 0)
    .catch(() => 0);
}

function renderAdimlari(q: string, toplam: number, goz: boolean, meta: boolean): KAdim[] {
  const out: KAdim[] = [];
  for (let i = 1; i <= toplam; i++) {
    const n = String(i).padStart(2, "0");
    out.push({ ad: `hazirla-${n}`, komut: `${BETIK} adim ${q} ${i} hazirla`, gpu: false, zamanAsimiDk: 20 });
    out.push({ ad: `kes-${n}`, komut: `${BETIK} adim ${q} ${i} kes`, gpu: false, zamanAsimiDk: 20 });
    out.push({ ad: `elest-${n}`, komut: `${BETIK} adim ${q} ${i} elest`, gpu: false, zamanAsimiDk: 15 });
    if (goz) out.push({ ad: `goz-${n}`, komut: `${BETIK} adim ${q} ${i} goz`, gpu: false, zamanAsimiDk: 15 });
    out.push({ ad: `bitir-${n}`, komut: `${BETIK} adim ${q} ${i} bitir`, gpu: false, zamanAsimiDk: 5 });
    if (meta) out.push({ ad: `meta-${n}`, komut: `${BETIK} meta ${q} ${i}`, gpu: false, zamanAsimiDk: 8 });
  }
  return out;
}

async function enqueue(dir: string, fileName: string, job: Record<string, unknown>) {
  const tmp = path.join(dir, fileName);
  fs.writeFileSync(tmp, JSON.stringify(job, null, 2));
  try {
    await run(process.execPath, [path.join(APP_ROOT, "scripts", "kuyruk", "ekle.cjs"), tmp], { cwd: APP_ROOT, timeout: 30000 });
  } catch (e) {
    throw new HttpError(500, `Kuyruğa eklenemedi: ${(e as { stderr?: string }).stderr || (e as Error).message}`);
  }
}

async function createBatch(body: Record<string, unknown> & { path?: string }) {
  const oyun = typeof body.oyun === "string" ? body.oyun.trim().slice(0, 60) : "";
  if (!oyun) throw new HttpError(400, "Oyun adı gerekli");
  const kategori = typeof body.kategori === "string" && body.kategori ? body.kategori : "20";
  if (!ATIVEUMIT_KATEGORILER.some(([k]) => k === kategori)) throw new HttpError(400, "Geçersiz kategori");
  const kanal = typeof body.kanal === "string" && body.kanal ? body.kanal : undefined;
  if (kanal && !(await kanalListesi()).some((k) => k.id === kanal)) throw new HttpError(400, "Kanal bulunamadı");
  const onayAkis = body.onaysiz !== true;
  const src = relocateStoredProjectFile(body.path);
  if (!src || !isInsideProjectsRoot(fs.realpathSync(src)) || !VIDEO_EXT.has(path.extname(src).toLowerCase())) throw new HttpError(400, "Video bulunamadı");
  const adet = Number(body.adet) || 0;
  if (adet !== 0 && (adet < 3 || adet > 30)) throw new HttpError(400, "Otomatik Shorts sayısı 3-30 arası olmalı (ya da 0: yalnız elle anlar)");
  const sure = await probeSeconds(src);
  const anlar: Moment[] = Array.isArray(body.anlar)
    ? (body.anlar as Array<Record<string, unknown>>).slice(0, 30).map((a) => ({ bas: Number(a.bas), bit: Number(a.bit), not: typeof a.not === "string" ? a.not.slice(0, 60) : undefined }))
    : [];
  for (const a of anlar) {
    if (!Number.isFinite(a.bas) || !Number.isFinite(a.bit) || a.bas < 0 || a.bit <= a.bas) throw new HttpError(400, "Elle anlardan birinin aralığı geçersiz");
    if (a.bit - a.bas < 12 || a.bit - a.bas > 59) throw new HttpError(400, `Elle an ${Math.round(a.bas)}-${Math.round(a.bit)} sn: süre 12-59 sn olmalı`);
    if (sure && a.bit > sure + 1) throw new HttpError(400, "Elle an videonun süresini aşıyor");
  }
  if (!adet && !anlar.length) throw new HttpError(400, "Otomatik Shorts sayısı seç ya da en az bir an ekle");
  if (adet + anlar.length > 40) throw new HttpError(400, "Bir işte en çok 40 Shorts (otomatik + elle)");
  const dil = body.dil === "en" ? "en" : "tr";
  const base = path.basename(src, path.extname(src)).toLowerCase().normalize("NFKD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "video";
  const id = `${base}-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`;
  const dir = path.join(WORK_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  const goz = body.goz === true;
  fs.writeFileSync(path.join(dir, "istek.json"), JSON.stringify({ video: src, adet, anlar, dil, sablon: body.sablon === "yok" ? "yok" : "otomatik", goz, oyun, kategori, kanal, onayAkis, sure, at: new Date().toISOString() }, null, 2));
  fs.writeFileSync(path.join(dir, "durum.json"), JSON.stringify({ durum: "sirada", at: new Date().toISOString() }));
  const q = `"${dir.replace(/\\/g, "/")}"`, toplam = adet + anlar.length;
  const adimlar: KAdim[] = [];
  // döküm small model CPU'da ~videonun üçte biri (2 sa 20 dk yayın ≈ 48 dk); güvenli pay
  if (adet) adimlar.push({ ad: "dokum", komut: `${BETIK} dokum ${q}`, gpu: false, zamanAsimiDk: Math.ceil((sure || 3 * 3600) / 60 * 0.6) + 30 });
  adimlar.push(adet ? { ad: "sec", komut: `${BETIK} sec ${q}`, gpu: true, vram: 10, zamanAsimiDk: 40 } : { ad: "sec", komut: `${BETIK} sec ${q}`, gpu: false, zamanAsimiDk: 5 });
  // onay akışında render adımı YOK (onayla eylemi ikinci işi açar); "onaysiz" eski tek-adım akışta hepsi burada
  if (!onayAkis) {
    adimlar.push(...renderAdimlari(q, toplam, goz, true));
    adimlar.push({ ad: "ozet", komut: `${BETIK} ozet ${q}`, gpu: false, zamanAsimiDk: 5 });
  }
  try {
    await enqueue(dir, "kuyruk-isi.json", {
      ad: `ativeumit-${id}`, oncelik: 3, enCok: 2,
      aciklama: `AtiveÜmit Shorts Alanı: ${path.basename(src)} (${oyun}) → ${adet} otomatik + ${anlar.length} elle ${onayAkis ? "aday, onay bekler" : "Shorts"}; yükleme yok`,
      adimlar,
    });
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return { queued: id, toplam, onayAkis };
}

/** Onay: yalnız onaylanan anlar için ikinci kuyruk işi (kur → render adımları → meta → özet). */
async function approveBatch(body: Record<string, unknown>) {
  const id = body.id;
  if (typeof id !== "string" || !/^[\w-]+$/.test(id)) throw new HttpError(400, "Geçersiz iş");
  const dir = path.join(WORK_DIR, id);
  const req = readJson<{ video: string; sure?: number; goz?: boolean }>(path.join(dir, "istek.json"));
  const st = readJson<{ durum: string }>(path.join(dir, "durum.json"));
  if (!req) throw new HttpError(404, "İş bulunamadı");
  if (st?.durum !== "onay-bekliyor" || fs.existsSync(path.join(dir, "onay.json"))) throw new HttpError(409, "Bu iş onay beklemiyor (zaten onaylanmış olabilir)");
  const adaylar = readJson<Aday[]>(path.join(dir, "adaylar.json")) ?? [];
  const sure = req.sure || (await probeSeconds(req.video));
  const ham = Array.isArray(body.anlar) ? (body.anlar as Array<Record<string, unknown>>) : [];
  const anlar = ham.slice(0, 40).map((a) => ({ no: Number(a.no), bas: Math.round(Number(a.bas) * 100) / 100, bit: Math.round(Number(a.bit) * 100) / 100, not: typeof a.not === "string" ? a.not.trim().slice(0, 60) : "" }));
  if (!anlar.length) throw new HttpError(400, "Hiç an onaylanmadı");
  const seen = new Set<number>();
  for (const a of anlar) {
    if (!adaylar.some((x) => x.no === a.no) || seen.has(a.no)) throw new HttpError(400, `Geçersiz aday no: ${a.no}`);
    seen.add(a.no);
    if (!Number.isFinite(a.bas) || !Number.isFinite(a.bit) || a.bas < 0 || a.bit <= a.bas) throw new HttpError(400, `Aday ${a.no}: aralık geçersiz`);
    if (a.bit - a.bas < 12 || a.bit - a.bas > 59) throw new HttpError(400, `Aday ${a.no}: süre ${Math.round(a.bit - a.bas)} sn; 12-59 sn olmalı`);
    if (sure && a.bit > sure + 1) throw new HttpError(400, `Aday ${a.no}: videonun süresini aşıyor`);
  }
  const sirali = [...anlar].sort((a, b) => a.bas - b.bas);
  for (let i = 1; i < sirali.length; i++) if (sirali[i].bas < sirali[i - 1].bit) throw new HttpError(400, `Aday ${sirali[i - 1].no} ile ${sirali[i].no} çakışıyor`);
  const q = `"${dir.replace(/\\/g, "/")}"`;
  const adimlar: KAdim[] = [
    { ad: "kur", komut: `${BETIK} kur ${q}`, gpu: false, zamanAsimiDk: 5 },
    ...renderAdimlari(q, anlar.length, req.goz === true, true),
    { ad: "ozet", komut: `${BETIK} ozet ${q}`, gpu: false, zamanAsimiDk: 5 },
  ];
  const onayDosya = path.join(dir, "onay.json");
  fs.writeFileSync(onayDosya, JSON.stringify({ anlar, at: new Date().toISOString() }, null, 2));
  try {
    await enqueue(dir, "kuyruk-isi-r1.json", {
      ad: `ativeumit-${id}-r1`, oncelik: 3, enCok: 2,
      aciklama: `AtiveÜmit Shorts Alanı: ${anlar.length} onaylı an render + yayın bilgisi; yükleme yok`,
      adimlar,
    });
  } catch (e) {
    fs.rmSync(onayDosya, { force: true });
    throw e;
  }
  fs.writeFileSync(path.join(dir, "durum.json"), JSON.stringify({ durum: "sirada", adim: `${anlar.length} onaylı Shorts sırada`, at: new Date().toISOString() }));
  return { queued: `ativeumit-${id}-r1`, toplam: anlar.length };
}

/** Kaynak videoyu HTTP Range ile akıt (3-6 saatlik dosya; belleğe alınmaz). */
function streamVideo(request: Request, id: string): Response {
  if (!/^[\w-]+$/.test(id)) return new Response("Geçersiz iş", { status: 400 });
  const req = readJson<{ video: string }>(path.join(WORK_DIR, id, "istek.json"));
  const file = req ? relocateStoredProjectFile(req.video) : null;
  if (!file || !fs.existsSync(file) || !isInsideProjectsRoot(fs.realpathSync(file))) return new Response("Video bulunamadı", { status: 404 });
  const size = fs.statSync(file).size;
  const mime = ({ ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska" } as Record<string, string>)[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const m = /bytes=(\d*)-(\d*)/.exec(request.headers.get("range") ?? "");
  if (m && (m[1] || m[2])) {
    // "bytes=a-b", "bytes=a-" ve son n bayt için "bytes=-n"
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || end < start) {
      return new Response("Range geçersiz", { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    const stream = fs.createReadStream(file, { start, end });
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
      status: 206,
      headers: { "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1), "Content-Type": mime, "Cache-Control": "no-store" },
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)) as unknown as ReadableStream, {
    status: 200, headers: { "Accept-Ranges": "bytes", "Content-Length": String(size), "Content-Type": mime, "Cache-Control": "no-store" },
  });
}

/** İşi kaldır: bekliyorsa kuyruktan iptale alınır; klasör silinmez, data/_SILINECEK-<gün>/ativeumit'e taşınır. Çalışan iş kaldırılamaz. */
function removeBatch(id: unknown) {
  if (typeof id !== "string" || !/^[\w-]+$/.test(id)) throw new HttpError(400, "Geçersiz iş");
  const dir = path.join(WORK_DIR, id);
  if (!fs.existsSync(dir)) throw new HttpError(404, "İş bulunamadı");
  const names = [`ativeumit-${id}.json`, `ativeumit-${id}-r1.json`];
  if (names.some((n) => fs.existsSync(path.join(QUEUE_DIR, "calisan", n)))) throw new HttpError(409, "İş çalışıyor; bitmesini bekle");
  const bekleyenYayin = fs.readdirSync(dir).filter((f) => /^s\d+$/.test(f)).some((f) => {
    const y = readYayin(id, Number(f.slice(1)));
    return !!y && (y.durum === "planli" || y.durum === "yukleniyor" || y.durum === "kontrol");
  });
  if (bekleyenYayin) throw new HttpError(409, "Planlı/yüklenen Shorts var; önce planı kaldır ya da YouTube'da kontrol et");
  for (const name of names) {
    if (fs.existsSync(path.join(QUEUE_DIR, "bekleyen", name))) {
      fs.mkdirSync(path.join(QUEUE_DIR, "iptal"), { recursive: true });
      fs.renameSync(path.join(QUEUE_DIR, "bekleyen", name), path.join(QUEUE_DIR, "iptal", name));
    }
  }
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const dest = path.join(process.cwd(), "data", `_SILINECEK-${day}`, "ativeumit", id);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.renameSync(dir, dest);
  } catch {
    fs.cpSync(dir, dest, { recursive: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { removed: id };
}

export async function GET(request: Request) {
  const video = new URL(request.url).searchParams.get("video");
  if (video) return streamVideo(request, video);
  return handle(async () => ({
    videolar: listVideos(), isler: listBatches(), kanallar: await kanalListesi(), kategoriler: ATIVEUMIT_KATEGORILER, plan: planTakvimi(),
  }));
}

export async function POST(request: Request) {
  return handle(async () => {
    const body = (await request.json()) as Record<string, unknown> & { action?: string; eylem?: string; path?: string };
    const eylem = body.action ?? body.eylem;
    const guard = <T,>(fn: () => T, status = 400): T => {
      try {
        return fn();
      } catch (e) {
        throw new HttpError(status, (e as Error).message);
      }
    };
    if (eylem === "olustur") return createBatch(body);
    if (eylem === "kaldir") return removeBatch(body.id);
    if (eylem === "onayla") return approveBatch(body);
    if (eylem === "kaydet") return guard(() => yayinKaydet(String(body.id), Number(body.no), body as never), 409);
    if (eylem === "planla") {
      try {
        return { planlandi: await planla(String(body.id), String(body.kanal), (Array.isArray(body.ogeler) ? body.ogeler : []) as PlanlaOge[]) };
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
    }
    if (eylem === "planKaldir") return guard(() => (planKaldir(String(body.id), Number(body.no)), { kaldirildi: true }), 409);
    throw new HttpError(400, "Bilinmeyen işlem");
  });
}
