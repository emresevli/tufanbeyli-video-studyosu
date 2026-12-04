import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "@/server/lib/atomic-file";
import { APP_ROOT, PROJECTS_ROOT } from "@/server/lib/paths";
import { parseChannelStore } from "@/lib/channels";
import { ATIVEUMIT_KATEGORILER, yuvaAta } from "@/lib/ativeumit-slot";

/**
 * AtiveÜmit Shorts yayın hattı (Emre 05.11): render biten Shorts'ların başlık/açıklama/etiketi (sNN/yayin.json), günde 2 yuvalı plan
 * (data/ativeumit-plan.json {kanalId: [publishAt…]}) ve 5 dk'da bir çalışan yükleyici. YALNIZ AtiveÜmit dosyalarına bakar;
 * KA/EN akışına dokunmaz. YouTube'a özel yükleme + publishAt (planlı herkese açık); bütün baytlar gittikten sonra gelen ağ hatasında
 * YENİDEN YÜKLEME YOK (durum "kontrol"), çünkü video YouTube'a çoğu zaman yüklenmiştir.
 */
export const WORK_DIR = path.join(PROJECTS_ROOT, "_kutuphane", "ativeumit");
const PLAN_FILE = () => process.env.TUFANBEYLI_ATIVEUMIT_PLAN || path.join(APP_ROOT, "data", "ativeumit-plan.json");
const KANAL_FILE = () => path.join(APP_ROOT, "data", "kanallar.json");
const GERI_DENEME_MS = 30 * 60_000;
const YUKLEME_ONCESI_MS = 24 * 3600_000;
const YENIDEN_YUVA_MS = 5 * 60_000;

export type YayinDurum = "taslak" | "planli" | "yukleniyor" | "yuklendi" | "kontrol";
export interface Yayin {
  baslik: string;
  aciklama: string;
  etiketler: string[];
  kategori: string;
  durum: YayinDurum;
  kaynak?: string;
  kanal?: string;
  publishAt?: string;
  videoId?: string;
  url?: string;
  at?: string;
  sonHata?: string;
  sonrakiDeneme?: string;
  deneme?: number;
}
export interface PlanKaydi { id: string; no: number; kanal: string; publishAt: string; baslik: string; durum: YayinDurum; url?: string; sonHata?: string }

const readJson = <T,>(file: string): T | null => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
};
const nn = (no: number) => `s${String(no).padStart(2, "0")}`;
const safeId = (id: unknown): id is string => typeof id === "string" && /^[\w-]+$/.test(id);

export function readPlan(): Record<string, string[]> {
  const p = readJson<Record<string, string[]>>(PLAN_FILE());
  return p && typeof p === "object" ? p : {};
}
function writePlan(p: Record<string, string[]>) {
  writeFileAtomic(PLAN_FILE(), JSON.stringify(p, null, 2));
}
export function readYayin(id: string, no: number): Yayin | null {
  return readJson<Yayin>(path.join(WORK_DIR, id, nn(no), "yayin.json"));
}
function writeYayin(id: string, no: number, y: Yayin) {
  writeFileAtomic(path.join(WORK_DIR, id, nn(no), "yayin.json"), JSON.stringify(y, null, 2));
}

/** Panelde tanımlı kanallar + YouTube bağlantısı (bağlı olmayan seçilemez). */
export async function kanalListesi(): Promise<Array<{ id: string; name: string; connected: boolean; youtube: string | null }>> {
  const store = parseChannelStore(readJson(KANAL_FILE()));
  const { youtubeStatus } = await import("@/server/services/youtube");
  return store.channels.map((c) => {
    const st = youtubeStatus(undefined, c.id);
    return { id: c.id, name: c.name, connected: st.connected, youtube: st.channelTitle };
  });
}

/** Bütün işlerdeki planlı/yüklenmiş/kontrol bekleyen Shorts'lar (takvim). */
export function planTakvimi(): PlanKaydi[] {
  if (!fs.existsSync(WORK_DIR)) return [];
  const out: PlanKaydi[] = [];
  for (const id of fs.readdirSync(WORK_DIR)) {
    const dir = path.join(WORK_DIR, id);
    let kids: string[] = [];
    try {
      kids = fs.readdirSync(dir).filter((f) => /^s\d+$/.test(f));
    } catch {
      continue;
    }
    for (const k of kids) {
      const y = readJson<Yayin>(path.join(dir, k, "yayin.json"));
      if (y && y.publishAt && y.kanal && y.durum !== "taslak") {
        out.push({ id, no: Number(k.slice(1)), kanal: y.kanal, publishAt: y.publishAt, baslik: y.baslik, durum: y.durum, url: y.url, sonHata: y.sonHata });
      }
    }
  }
  return out.sort((a, b) => a.publishAt.localeCompare(b.publishAt));
}

const temizEtiket = (v: unknown): string[] => {
  const ham = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  const out: string[] = [];
  let top = 0;
  for (const x of ham) {
    const t = String(x).replace(/[<>#,]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!t || out.some((e) => e.toLowerCase() === t.toLowerCase())) continue;
    if (top + t.length + 1 > 450 || out.length >= 15) break;
    out.push(t);
    top += t.length + 1;
  }
  return out;
};

/** Yayın metnini kaydet (taslak düzenleme); planlı/yüklenmiş kayıt değiştirilmez. */
export function yayinKaydet(id: string, no: number, patch: Partial<Pick<Yayin, "baslik" | "aciklama" | "etiketler" | "kategori">>) {
  const y = readYayin(id, no);
  if (!y) throw new Error("Yayın kaydı yok (meta adımı bitmemiş)");
  if (y.durum !== "taslak") throw new Error("Bu Shorts planlanmış/yüklenmiş; metni değiştirilemez");
  if (patch.baslik !== undefined) y.baslik = String(patch.baslik).trim().slice(0, 100);
  if (patch.aciklama !== undefined) y.aciklama = String(patch.aciklama).slice(0, 5000);
  if (patch.etiketler !== undefined) y.etiketler = temizEtiket(patch.etiketler);
  if (patch.kategori !== undefined && ATIVEUMIT_KATEGORILER.some(([k]) => k === patch.kategori)) y.kategori = patch.kategori;
  writeYayin(id, no, y);
  return y;
}

export interface PlanlaOge { no: number; baslik: string; aciklama: string; etiketler: string[] | string; kategori: string }
export async function planla(id: string, kanal: string, ogeler: PlanlaOge[], simdi = Date.now()) {
  if (!safeId(id) || !fs.existsSync(path.join(WORK_DIR, id, "istek.json"))) throw new Error("İş bulunamadı");
  const k = (await kanalListesi()).find((x) => x.id === kanal);
  if (!k) throw new Error("Kanal bulunamadı");
  if (!k.connected) throw new Error(`${k.name}: YouTube'a bağlı değil (Kanallar sayfasından bağla)`);
  if (!ogeler.length) throw new Error("Planlanacak Shorts seçilmedi");
  const sirali = [...ogeler].sort((a, b) => a.no - b.no);
  const hazir = sirali.map((o) => {
    const no = Number(o.no);
    const sd = path.join(WORK_DIR, id, nn(no));
    const ds = readJson<{ durum?: string }>(path.join(sd, "durum.json"));
    if (!Number.isInteger(no) || ds?.durum !== "hazir" || !fs.existsSync(path.join(sd, "shorts.mp4"))) throw new Error(`Shorts ${no} hazır değil`);
    const y = readYayin(id, no);
    if (y && y.durum !== "taslak") throw new Error(`Shorts ${no} zaten ${y.durum === "planli" ? "planlı" : "yüklenmiş"}`);
    const baslik = String(o.baslik || "").trim().slice(0, 100);
    if (!baslik) throw new Error(`Shorts ${no}: başlık boş`);
    const kategori = ATIVEUMIT_KATEGORILER.some(([c]) => c === o.kategori) ? o.kategori : "20";
    const etiketler = temizEtiket(o.etiketler);
    return { no, y: { ...(y ?? {}), baslik, aciklama: String(o.aciklama || "").slice(0, 5000), etiketler, kategori } as Yayin };
  });
  const plan = readPlan();
  const yuvalar = yuvaAta(plan[kanal] ?? [], hazir.length, simdi);
  hazir.forEach((h, i) => {
    writeYayin(id, h.no, { ...h.y, durum: "planli", kanal, publishAt: yuvalar[i], at: new Date(simdi).toISOString(), deneme: 0, sonHata: undefined, sonrakiDeneme: undefined });
  });
  plan[kanal] = [...(plan[kanal] ?? []), ...yuvalar].sort();
  writePlan(plan);
  return hazir.map((h, i) => ({ no: h.no, publishAt: yuvalar[i] }));
}

export function planKaldir(id: string, no: number) {
  if (!safeId(id)) throw new Error("Geçersiz iş");
  const y = readYayin(id, no);
  if (!y || !y.publishAt) throw new Error("Planlı kayıt yok");
  if (y.durum !== "planli") throw new Error(y.durum === "taslak" ? "Zaten planlı değil" : `Durum '${y.durum}': YouTube tarafında değiştirilmeli`);
  const plan = readPlan();
  if (y.kanal && plan[y.kanal]) {
    const t = new Date(y.publishAt).getTime();
    plan[y.kanal] = plan[y.kanal].filter((p) => new Date(p).getTime() !== t);
    writePlan(plan);
  }
  const { kanal: _k, publishAt: _p, sonHata: _h, sonrakiDeneme: _s, deneme: _d, ...kalan } = y;
  void _k; void _p; void _h; void _s; void _d;
  writeYayin(id, no, { ...kalan, durum: "taslak" });
}

// ---------------- yükleyici ----------------
let running = false;
let timer: NodeJS.Timeout | null = null;

function planliOgeler(): Array<{ id: string; no: number; y: Yayin }> {
  const out: Array<{ id: string; no: number; y: Yayin }> = [];
  if (!fs.existsSync(WORK_DIR)) return out;
  for (const id of fs.readdirSync(WORK_DIR)) {
    let kids: string[] = [];
    try {
      kids = fs.readdirSync(path.join(WORK_DIR, id)).filter((f) => /^s\d+$/.test(f));
    } catch {
      continue;
    }
    for (const k of kids) {
      const y = readYayin(id, Number(k.slice(1)));
      if (y) out.push({ id, no: Number(k.slice(1)), y });
    }
  }
  return out;
}

/** publishAt geçmiş/çok yakınsa aynı kanalın sonraki boş yuvasına kaydır. */
function yenidenYuva(o: { id: string; no: number; y: Yayin }, simdi: number): Yayin {
  const plan = readPlan();
  const eski = new Date(o.y.publishAt!).getTime();
  const digerleri = (plan[o.y.kanal!] ?? []).filter((p) => new Date(p).getTime() !== eski);
  const [yeni] = yuvaAta(digerleri, 1, simdi);
  plan[o.y.kanal!] = [...digerleri, yeni].sort();
  writePlan(plan);
  return { ...o.y, publishAt: yeni, sonHata: undefined, sonrakiDeneme: undefined };
}

/** Test edilebilir tek tur; yüklenen/denenen öğe sayısını döner. */
export async function yukleTik(simdi = Date.now(), yukle?: typeof import("@/server/services/youtube").uploadYoutubeVideo): Promise<number> {
  if (running) return 0;
  running = true;
  let denenen = 0;
  try {
    const sirali = planliOgeler().filter((o) => o.y.durum === "planli" && o.y.publishAt && o.y.kanal).sort((a, b) => a.y.publishAt!.localeCompare(b.y.publishAt!));
    for (let o of sirali) {
      if (new Date(o.y.publishAt!).getTime() <= simdi + YENIDEN_YUVA_MS) {
        const y = yenidenYuva(o, simdi);
        writeYayin(o.id, o.no, y);
        o = { ...o, y };
      }
      if (new Date(o.y.publishAt!).getTime() - simdi > YUKLEME_ONCESI_MS) continue;
      if (o.y.sonrakiDeneme && new Date(o.y.sonrakiDeneme).getTime() > simdi) continue;
      const file = path.join(WORK_DIR, o.id, nn(o.no), "shorts.mp4");
      denenen++;
      const hata = await yukleBir(o.id, o.no, o.y, file, simdi, yukle);
      if (hata) break; // kimlik/ağ sorunu: aynı turda diğerlerini zorlama
      break; // aynı anda en çok 1 yükleme: kalanlar sonraki turda (5 dk sonra)
    }
  } finally {
    running = false;
  }
  return denenen;
}

async function yukleBir(id: string, no: number, y: Yayin, file: string, simdi: number, yukle?: typeof import("@/server/services/youtube").uploadYoutubeVideo): Promise<boolean> {
  const yt = await import("@/server/services/youtube");
  const up = yukle ?? yt.uploadYoutubeVideo;
  writeYayin(id, no, { ...y, durum: "yukleniyor", sonHata: undefined, at: new Date(simdi).toISOString() });
  let sent = 0;
  let total = -1;
  try {
    const st = yt.youtubeStatus(undefined, y.kanal);
    if (!st.connected || !st.accountKey) throw Object.assign(new Error("Kanal YouTube'a bağlı değil"), { gonderilmedi: true });
    const r = await up({
      accountKey: st.accountKey, filePath: file, title: y.baslik, description: y.aciklama, tags: y.etiketler,
      privacy: "private", publishAt: y.publishAt, categoryId: y.kategori || "20", language: "tr", syntheticMedia: false,
      onProgress: (s, t) => { sent = s; total = t; },
    });
    writeYayin(id, no, { ...y, durum: "yuklendi", videoId: r.videoId, url: r.url, at: new Date().toISOString(), sonHata: undefined, sonrakiDeneme: undefined });
    return false;
  } catch (e) {
    const msg = (e as Error).message || String(e);
    const hamBittiAgHatasi = total > 0 && sent >= total && /fetch failed|terminated|ECONNRESET|socket/i.test(msg);
    if (hamBittiAgHatasi) {
      // çift yükleme riski: yeniden deneme YOK, Emre YouTube'da kontrol eder
      writeYayin(id, no, { ...y, durum: "kontrol", sonHata: `Bütün baytlar gitti ama bağlantı koptu (${msg}); YouTube'da kontrol et`, at: new Date().toISOString() });
    } else {
      writeYayin(id, no, { ...y, durum: "planli", sonHata: msg.slice(0, 300), deneme: (y.deneme ?? 0) + 1, sonrakiDeneme: new Date(Date.now() + GERI_DENEME_MS).toISOString() });
    }
    return true;
  }
}

export function startAtiveumitUploader(): void {
  if (timer) return;
  // panel yükleme sırasında kapandıysa "yukleniyor" kalanlar çift yükleme riski taşır → kontrol
  try {
    for (const o of planliOgeler()) {
      if (o.y.durum === "yukleniyor") writeYayin(o.id, o.no, { ...o.y, durum: "kontrol", sonHata: "Yükleme sırasında panel kapandı; YouTube'da kontrol et" });
    }
  } catch {
    /* sessiz */
  }
  timer = setInterval(() => void yukleTik().catch(() => {}), 5 * 60_000);
  timer.unref?.();
  setTimeout(() => void yukleTik().catch(() => {}), 60_000).unref?.();
}
