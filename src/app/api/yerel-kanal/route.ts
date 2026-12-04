import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { HttpError, handle } from "@/server/lib/api";
import { sniffKind } from "@/server/lib/file-sniff";
import { PROJECTS_ROOT, isInsideProjectsRoot, nextAvailablePath, relocateStoredProjectFile } from "@/server/lib/paths";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 900;

/**
 * Yerel Kanal (Emre 04.11: "yerel kanal denemeleri için panelde ayrı bölüm, yerelde istediğim şeyi yükleyip ayarlayabileceğim").
 * Hiçbir yere yüklenmeyen deneme kanalı: video/Shorts + başlık, açıklama, etiket, kapak; YouTube benzeri önizleme.
 * Kayıt projects/_kutuphane/yerel-kanal/ (kanal.json + ogeler/<id>/meta.json, yüklenen dosyalar aynı klasörde) → /api/media oynatır.
 * "Yerelde tut" Shorts işleri (scripts/kutuphane-shorts.cjs bitir) buraya kendiliğinden öğe ekler.
 * Silme kalıcı değil: öğe klasörü data\_SILINECEK-<tarih>\yerel-kanal'a taşınır.
 */
const ROOT = path.join(PROJECTS_ROOT, "_kutuphane", "yerel-kanal");
const ITEMS = path.join(ROOT, "ogeler");
const CHANNEL_FILE = path.join(ROOT, "kanal.json");
const VIDEO_EXT = new Set([".mp4", ".mov", ".webm", ".mkv", ".m4v"]);
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);

type Item = {
  id: string; tur: "video" | "shorts"; dosya: string; baslik: string; aciklama: string; etiketler: string[];
  kapak?: string; kaynak?: string; kanalId?: string; olusturma: string; guncelleme: string;
};
type Channel = { ad: string; aciklama: string; avatar?: string; banner?: string };

const readJson = <T,>(f: string): T | null => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8")) as T;
  } catch {
    return null;
  }
};
const writeJson = (f: string, v: unknown) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(v, null, 2));
};
const channel = (): Channel => readJson<Channel>(CHANNEL_FILE) ?? { ad: "Yerel Deneme Kanalı", aciklama: "" };
const itemFile = (id: string) => {
  if (!/^[\w-]+$/.test(id)) throw new HttpError(400, "Geçersiz öğe");
  return path.join(ITEMS, id, "meta.json");
};
const loadItem = (id: string) => {
  const it = readJson<Item>(itemFile(id));
  if (!it) throw new HttpError(404, "Öğe bulunamadı");
  return it;
};
const newId = (name: string) =>
  `${name.toLowerCase().normalize("NFKD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "oge"}-${Date.now().toString(36)}`;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").slice(0, max) : "");

/** Dikey video → Shorts (ffprobe yok: istemci tür gönderir; yoksa video sayılır). */
function listItems(): Item[] {
  if (!fs.existsSync(ITEMS)) return [];
  return fs.readdirSync(ITEMS)
    .map((d) => readJson<Item>(path.join(ITEMS, d, "meta.json")))
    .filter((x): x is Item => !!x && fs.existsSync(x.dosya))
    .sort((a, b) => b.olusturma.localeCompare(a.olusturma));
}

async function saveBody(request: Request, dest: string, kind: "video" | "image") {
  if (!request.body) throw new HttpError(400, "Dosya gerekli");
  const part = `${dest}.yukleniyor`;
  try {
    await pipeline(Readable.fromWeb(request.body as import("node:stream/web").ReadableStream), fs.createWriteStream(part));
    const head = Buffer.alloc(16);
    const fd = fs.openSync(part, "r");
    fs.readSync(fd, head, 0, 16, 0);
    fs.closeSync(fd);
    if (sniffKind(head) !== kind) throw new HttpError(400, kind === "video" ? "Dosya geçerli bir video değil" : "Kapak geçerli bir görsel değil (jpg, png, webp)");
    fs.renameSync(part, dest);
  } finally {
    fs.rmSync(part, { force: true });
  }
}

/** ?kanal=<kanal id> → yalnız o kanala bağlı öğeler (kanal sayfasındaki "Yerel videolar" sekmesi). */
export async function GET(request: Request) {
  return handle(async () => {
    const only = new URL(request.url).searchParams.get("kanal");
    const ogeler = listItems();
    return { kanal: channel(), ogeler: only ? ogeler.filter((x) => x.kanalId === only) : ogeler };
  });
}

/**
 * Ham gövde: ?ad=<dosya>&tur=video|shorts → yeni öğe (video yükleme); ?kapak=<id>&ad=<dosya> → öğe kapağı;
 * ?kanalGorsel=avatar|banner&ad=<dosya> → kanal görseli.
 * JSON: {action:"ekle", path, tur} (kütüphanedeki videoyu ekler, kopyalamaz) · {action:"guncelle", id, baslik, aciklama, etiketler, tur, kanalId}
 *       · {action:"kanal", ad, aciklama} · {action:"kaldir", id}
 */
export async function POST(request: Request) {
  return handle(async () => {
    const url = new URL(request.url);
    if (!(request.headers.get("content-type") || "").includes("application/json")) {
      const raw = path.basename(url.searchParams.get("ad") || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
      const ext = path.extname(raw).toLowerCase();
      const kapakId = url.searchParams.get("kapak");
      const kanalGorsel = url.searchParams.get("kanalGorsel");
      if (kapakId || kanalGorsel) {
        if (!IMAGE_EXT.has(ext)) throw new HttpError(400, "Görsel jpg, png ya da webp olmalı");
        if (kapakId) {
          const it = loadItem(kapakId);
          const dest = path.join(ITEMS, kapakId, `kapak-${Date.now().toString(36)}${ext}`);
          await saveBody(request, dest, "image");
          if (it.kapak && it.kapak.startsWith(path.join(ITEMS, kapakId))) fs.rmSync(it.kapak, { force: true });
          const next = { ...it, kapak: dest, guncelleme: new Date().toISOString() };
          writeJson(itemFile(kapakId), next);
          return next;
        }
        if (kanalGorsel !== "avatar" && kanalGorsel !== "banner") throw new HttpError(400, "Kanal görseli avatar ya da banner olmalı");
        fs.mkdirSync(ROOT, { recursive: true });
        const dest = path.join(ROOT, `${kanalGorsel}-${Date.now().toString(36)}${ext}`);
        await saveBody(request, dest, "image");
        const ch = channel();
        if (ch[kanalGorsel]) fs.rmSync(ch[kanalGorsel]!, { force: true });
        const next = { ...ch, [kanalGorsel]: dest };
        writeJson(CHANNEL_FILE, next);
        return next;
      }
      if (!raw || !VIDEO_EXT.has(ext)) throw new HttpError(400, "Yalnız video dosyası (mp4, mov, webm, mkv, m4v)");
      const id = newId(path.basename(raw, ext));
      const dir = path.join(ITEMS, id);
      fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, `video${ext}`);
      try {
        await saveBody(request, dest, "video");
      } catch (e) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw e;
      }
      const now = new Date().toISOString();
      const item: Item = { id, tur: url.searchParams.get("tur") === "shorts" ? "shorts" : "video", dosya: dest, baslik: path.basename(raw, ext), aciklama: "", etiketler: [], olusturma: now, guncelleme: now };
      writeJson(itemFile(id), item);
      return item;
    }

    const body = (await request.json()) as Record<string, unknown>;
    switch (body.action) {
      case "ekle": {
        const src = relocateStoredProjectFile(typeof body.path === "string" ? body.path : null);
        if (!src || !isInsideProjectsRoot(fs.realpathSync(src)) || !VIDEO_EXT.has(path.extname(src).toLowerCase())) throw new HttpError(400, "Video bulunamadı");
        const existing = listItems().find((x) => x.dosya === src);
        if (existing) return existing;
        const id = newId(path.basename(src, path.extname(src)));
        const now = new Date().toISOString();
        const item: Item = { id, tur: body.tur === "shorts" ? "shorts" : "video", dosya: src, baslik: path.basename(src, path.extname(src)), aciklama: "", etiketler: [], kaynak: "kutuphane", olusturma: now, guncelleme: now };
        writeJson(itemFile(id), item);
        return item;
      }
      case "guncelle": {
        const it = loadItem(String(body.id));
        const etiketler = Array.isArray(body.etiketler) ? body.etiketler.map((x) => clean(x, 60).trim()).filter(Boolean).slice(0, 30) : it.etiketler;
        const next: Item = {
          ...it,
          baslik: body.baslik === undefined ? it.baslik : clean(body.baslik, 100),
          aciklama: body.aciklama === undefined ? it.aciklama : clean(body.aciklama, 5000),
          etiketler,
          tur: body.tur === "shorts" || body.tur === "video" ? body.tur : it.tur,
          // Emre 04.11: "istediğim zaman istediğim kanala bağlayabileyim, o kanalın sekmesine gitsin" ("" = bağı kaldır); yükleme YOK
          kanalId: body.kanalId === undefined ? it.kanalId : typeof body.kanalId === "string" && /^kanal-[w-]+$/.test(body.kanalId) ? body.kanalId : undefined,
          guncelleme: new Date().toISOString(),
        };
        writeJson(itemFile(it.id), next);
        return next;
      }
      case "kanal": {
        const next = { ...channel(), ad: clean(body.ad, 100) || "Yerel Deneme Kanalı", aciklama: clean(body.aciklama, 1000) };
        writeJson(CHANNEL_FILE, next);
        return next;
      }
      case "kaldir": {
        const it = loadItem(String(body.id));
        const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
        const trash = nextAvailablePath(path.join("D:/", "EMRE", `_SILINECEK-${day}`, "yerel-kanal", it.id));
        fs.mkdirSync(path.dirname(trash), { recursive: true });
        try {
          fs.renameSync(path.join(ITEMS, it.id), trash);
        } catch {
          fs.cpSync(path.join(ITEMS, it.id), trash, { recursive: true });
          fs.rmSync(path.join(ITEMS, it.id), { recursive: true, force: true });
        }
        return { kaldirildi: it.id, tasindi: trash };
      }
      default:
        throw new HttpError(400, "Bilinmeyen işlem");
    }
  });
}
