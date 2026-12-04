import fs from "node:fs";
import path from "node:path";
import { recordEvent } from "@/server/lib/logger";
import { writeFileAtomic } from "@/server/lib/atomic-file";
import { nextInstagramSlot } from "@/lib/instagram-slots";
import { nextStorySlot } from "@/lib/instagram-stories";
import { notify } from "@/server/services/notifications";
import type { SocialPlatform } from "@/lib/social-links";

/**
 * Instagram Reels / TikTok planı (Emre, 23.10.2026: "Instagram'a günde 3 post, ayrı bir planlama sistemi", "TikTok'a da aynı").
 * İki API de planlı yayın almıyor: panel her Short'a hesabın (platform + panel kanalı) sıradaki boş saatini verir (günde 3:
 * 08:30 / 13:00 / 19:30 İstanbul, `instagram-slots.ts`), o saat gelince kendisi gönderir. Dakikada bir bakar; panel kapalıysa
 * açılınca gecikenleri sırayla gönderir. TikTok denetimsiz uygulamada taslak gider (saatinde gelen kutusuna düşer).
 * Kayıt data/sosyal-plani.json (eski data/instagram-plani.json ilk okumada taşınır). Hata: 10 dk sonra yeniden, en çok 3 deneme.
 */

// TUFANBEYLI_SOSYAL_PLAN: testler gerçek kayda dokunmasın
const planFile = () => process.env.TUFANBEYLI_SOSYAL_PLAN || path.join(process.cwd(), "data", "sosyal-plani.json");
const oldInstagramFile = () => path.join(path.dirname(planFile()), "instagram-plani.json");
const MAX_TRIES = 3;
// Emre 28.10.2026: "TikTok'a bir şey yollama, TikTok onay verene kadar". data/tiktok-durdur.json varken TikTok planlanmaz ve gönderilmez.
const TIKTOK_DURDU = "Emre 28.10: TikTok onay verene kadar gönderilmez (data/tiktok-durdur.json)";
const tiktokDurdu = () => fs.existsSync(path.join(path.dirname(planFile()), "tiktok-durdur.json"));
// Emre 29.10.2026: kapanan Instagram hesapları. data/instagram-durdur.json {"kanallar":[...]} içindeki kanala Instagram planlanmaz/gönderilmez.
const igDurdu = (kanal: string) => {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(path.dirname(planFile()), "instagram-durdur.json"), "utf8")) as { kanallar?: string[] };
    return (j.kanallar ?? []).includes(kanal);
  } catch {
    return false;
  }
};

export interface SocialPlan {
  platform: SocialPlatform;
  projectId: string;
  slug: string;
  /** Panel kanalı (Instagram/TikTok hesabı); günde 3 sınırı bu hesap başına */
  channelKey: string;
  publishAt: string;
  status: "planned" | "running" | "done" | "failed";
  tries: number;
  error?: string;
  url?: string | null;
  /** "story": Instagram hikâyesi (24.10.2026, instagram-stories.ts; kendi saat düzeni günde 4 seri × 5); yoksa Reels/TikTok videosu */
  kind?: "reel" | "story";
  /** Hikâye: hazır dosya (output/stories/NN-ad.jpg|mp4) */
  asset?: string;
  /** Son gönderim denemesinin başladığı an (yarıda kalanı Instagram'a sormak için) */
  startedAt?: string;
  /** Uzak paylaşım sunucusuna yüklendi (25.10.2026, remote-poster.ts): gönderimi sunucu yapar, panel göndermez */
  remote?: { id: string; media: string; publishAt: string; uploadedAt: string } | null;
}

function read(): SocialPlan[] {
  try {
    return JSON.parse(fs.readFileSync(planFile(), "utf8")) as SocialPlan[];
  } catch {
    // 23.10.2026 öncesi yalnız Instagram planı vardı
    try {
      const old = JSON.parse(fs.readFileSync(oldInstagramFile(), "utf8")) as Array<Omit<SocialPlan, "platform" | "channelKey">>;
      return old.map((p) => ({ ...p, platform: "instagram" as const, channelKey: "" }));
    } catch {
      return [];
    }
  }
}

function write(list: SocialPlan[]): void {
  writeFileAtomic(planFile(), JSON.stringify(list, null, 1));
}

const same = (a: Pick<SocialPlan, "platform" | "projectId" | "slug">, b: Pick<SocialPlan, "platform" | "projectId" | "slug">) =>
  a.platform === b.platform && a.projectId === b.projectId && a.slug === b.slug;

/** Bütün planlar (uzak paylaşım eşitlemesi için). */
export function allSocialPlans(): SocialPlan[] {
  return read();
}

/** Tek planı tazeleyerek günceller (uzak paylaşım eşitlemesi için). */
export function updateSocialPlan(p: SocialPlan): void {
  guncelle(p);
}

export function socialPlansFor(projectId: string): SocialPlan[] {
  return read().filter((p) => p.projectId === projectId);
}

/**
 * Short'u planlar. publishAt verilmezse hesabın sıradaki boş saati (günde 3). Planlıysa ve reslot yoksa saatine dokunmaz;
 * gönderilmiş ya da gönderilmekte olana hiç dokunmaz.
 */
export function planSocialShort(input: {
  platform: SocialPlatform;
  projectId: string;
  slug: string;
  channelKey: string;
  publishAt?: string;
  reslot?: boolean;
  now?: number;
  kind?: "reel" | "story";
  asset?: string;
}): SocialPlan {
  const kind = input.kind ?? "reel";
  if (input.platform === "tiktok" && tiktokDurdu())
    return { platform: "tiktok", projectId: input.projectId, slug: input.slug, channelKey: input.channelKey, publishAt: new Date().toISOString(), status: "failed", tries: 0, error: TIKTOK_DURDU };
  if (input.platform === "instagram" && igDurdu(input.channelKey))
    return { platform: "instagram", projectId: input.projectId, slug: input.slug, channelKey: input.channelKey, publishAt: new Date().toISOString(), status: "failed", tries: 0, error: "Instagram hesabı kapandı (data/instagram-durdur.json)" };
  const list = read();
  const i = list.findIndex((p) => same(p, input));
  if (i >= 0 && (list[i].status === "done" || list[i].status === "running")) return list[i];
  if (i >= 0 && list[i].status === "planned" && !input.reslot && !input.publishAt) return list[i];
  const taken = list
    .filter((p, k) => k !== i && p.platform === input.platform && (p.kind ?? "reel") === kind && (p.channelKey || "") === input.channelKey && p.status !== "failed")
    .map((p) => p.publishAt);
  const from = input.now ?? Date.now();
  const publishAt = input.publishAt ?? (kind === "story" ? nextStorySlot(taken, from) : nextInstagramSlot(taken, from));
  const plan: SocialPlan = {
    platform: input.platform,
    projectId: input.projectId,
    slug: input.slug,
    channelKey: input.channelKey,
    publishAt,
    status: "planned",
    tries: 0,
    ...(kind === "story" ? { kind, asset: input.asset } : {}),
  };
  if (i >= 0) list[i] = plan;
  else list.push(plan);
  write(list);
  return plan;
}

/** Projenin gönderilmemiş hikâye planlarını siler (hikâyeleri baştan kurmak için). */
export function cancelProjectStories(projectId: string): void {
  write(read().filter((p) => !(p.projectId === projectId && p.kind === "story" && p.status !== "done" && p.status !== "running")));
}

export function cancelSocialPlan(platform: SocialPlatform, projectId: string, slug: string): void {
  write(read().filter((p) => !(same(p, { platform, projectId, slug }) && p.status !== "done")));
}

let flushing = false;

/** Zamanı gelen planları sırayla gönderir (aynı anda tek yükleme). */
/** Üstel geri deneme (optimizasyon 7): 1. hatadan sonra 10 dk, 2.'den sonra 30 dk (3. hata = vazgeç). */
export function retryDelayMin(tries: number): number {
  return tries <= 1 ? 10 : 30 * 3 ** (tries - 2);
}
const GECIKME_ESIGI_MS = 15 * 60_000;
const UYANIK_PENCERE_MS = 90 * 60_000;
const ad = (p: Pick<SocialPlan, "platform" | "kind">) => (p.platform === "instagram" ? (p.kind === "story" ? "Instagram hikâyesi" : "Instagram") : "TikTok");

/** Kaydı tazeleyip tek planı günceller (araya giren yazmaları ezmeden). */
function guncelle(p: SocialPlan): void {
  const fresh = read();
  const k = fresh.findIndex((x) => same(x, p));
  if (k >= 0) fresh[k] = p;
  write(fresh);
}

/**
 * Yarıda kalanlar (optimizasyon 2): panel gönderim sırasında çöktü/kapandıysa durum "running" kalır. Körlemesine yeniden göndermek çift
 * paylaşım yaratabilir: Instagram'a "o andan beri yayın var mı" diye sorulur; varsa gönderilmiş sayılır, yoksa yeniden plana girer.
 * Sorulamazsa (bağlantı yok) yeniden denenir. TikTok taslağı için soru yok (en kötü ikinci taslak).
 */
async function yaridaKalanlar(): Promise<void> {
  const takili = read().filter((p) => p.status === "running");
  if (!takili.length) return;
  const { instagramPublishedSince } = await import("@/server/services/social-guard");
  for (const p of takili) {
    const since = Date.parse(p.startedAt ?? p.publishAt) - 60_000;
    const var_ = p.platform === "instagram" ? await instagramPublishedSince(p.channelKey, p.kind ?? "reel", since) : null;
    if (var_) {
      guncelle({ ...p, status: "done", error: undefined });
      notify({ platform: p.platform, level: "info", title: `${ad(p)} yarıda kalmıştı, aslında yayınlanmış — tekrar paylaşılmadı`, detail: p.slug, projectId: p.projectId });
    } else guncelle({ ...p, status: "planned" });
  }
}

export async function flushSocialPlans(now = Date.now()): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (;;) {
      const list = read();
      const due = list
        .filter((p) => p.status === "planned" && !p.remote && Date.parse(p.publishAt) <= now && !(p.platform === "tiktok" && tiktokDurdu()) && !(p.platform === "instagram" && igDurdu(p.channelKey)))
        .sort((a, b) => Date.parse(a.publishAt) - Date.parse(b.publishAt))[0];
      if (!due) break;
      // Instagram 24 saatlik API sınırı (optimizasyon 5): hak bitmek üzereyse 1 saat ertele (deneme sayılmaz)
      if (due.platform === "instagram") {
        const kalan = await (await import("@/server/services/social-guard")).instagramQuotaLeft(due.channelKey).catch(() => null);
        if (kalan !== null && kalan <= 1) {
          guncelle({ ...due, publishAt: new Date(now + 60 * 60_000).toISOString() });
          notify({ platform: "instagram", level: "info", title: "Instagram günlük paylaşım sınırına yaklaşıldı — 1 saat ertelendi", detail: due.slug, projectId: due.projectId });
          continue;
        }
      }
      const gecikme = now - Date.parse(due.publishAt);
      Object.assign(due, { status: "running", tries: due.tries + 1, startedAt: new Date().toISOString() });
      guncelle(due);
      try {
        const r =
          due.kind === "story"
            ? await (await import("@/server/services/instagram-stories")).publishStoryPlan(due)
            : await (await import("@/server/services/longform-shorts")).publishShortToSocial(due.projectId, due.slug, due.platform);
        Object.assign(due, { status: "done", url: r.url ?? null, error: undefined });
        sent++;
        // Kaçan saat (optimizasyon 4): panel kapalı/uykudaydıysa geç gönderildiğini bildir (seri hikâyelerde yalnız ilki)
        if (gecikme > GECIKME_ESIGI_MS && (due.kind !== "story" || /story-\d*[16]-/.test(due.slug)))
          notify({ platform: due.platform, level: "info", title: `${ad(due)} ${Math.round(gecikme / 60_000)} dk gecikmeyle gönderildi`, detail: `${due.slug} · planlı saatte panel kapalı ya da bilgisayar uykudaydı`, projectId: due.projectId });
      } catch (err) {
        due.error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        if (due.tries >= MAX_TRIES) {
          due.status = "failed";
          await recordEvent({ projectId: due.projectId, step: "publish", level: "error", message: `${ad(due)} planı gönderilemedi (${due.slug}): ${due.error}` });
          notify({ platform: due.platform, level: "error", title: `${ad(due)} gönderilemedi (3 deneme)`, detail: `${due.slug}: ${due.error}`, projectId: due.projectId });
        } else {
          due.status = "planned";
          due.publishAt = new Date(now + retryDelayMin(due.tries) * 60_000).toISOString();
        }
      }
      guncelle(due);
    }
  } finally {
    flushing = false;
  }
  return sent;
}

let timer: NodeJS.Timeout | null = null;
let sonUzak = 0;

/** Uyku engeli (optimizasyon 3): önümüzdeki 90 dk'da planlı ya da şu an gönderilen varsa sistem uyumaz. */
async function uyanikKal(now = Date.now()): Promise<void> {
  const gerek = read().some((p) => p.status === "running" || (p.status === "planned" && !p.remote && Date.parse(p.publishAt) - now < UYANIK_PENCERE_MS));
  (await import("@/server/services/keep-awake")).setKeepAwake(gerek);
}

/** Sunucu açılışında bir kez (instrumentation.ts): yarıda kalanları çözer, dakikada bir gönderir, 6 saatte bir bağlantıları dener. */
export function startSocialScheduler(): void {
  if (timer) return;
  // 04.11 hız: plan dosyası değişmediyse ve son turda bekleyen iş yoksa dosyayı (119 KB) her dakika okuma
  let bosMtime: number | null = null;
  const tik = async () => {
    let mtime = -1;
    try {
      mtime = fs.statSync(planFile()).mtimeMs;
    } catch {}
    if (bosMtime === null || mtime !== bosMtime) {
      await uyanikKal().catch(() => {});
      await flushSocialPlans().catch(() => {});
      const bos = !read().some((p) => p.status === "planned" || p.status === "running");
      try {
        bosMtime = bos ? fs.statSync(planFile()).mtimeMs : null;
      } catch {
        bosMtime = null;
      }
    }
    // Uzak paylaşım sunucusu bağlıysa 2 dk'da bir eşitle (yükle, sonuçları al, belirteçleri eşitle)
    if (Date.now() - sonUzak > 2 * 60_000) {
      sonUzak = Date.now();
      await import("@/server/services/remote-poster").then((m) => m.syncRemotePoster()).catch(() => {});
    }
  };
  timer = setInterval(() => void tik(), 60_000);
  timer.unref?.();
  setTimeout(() => void yaridaKalanlar().then(tik).catch(() => {}), 45_000).unref?.();
  const saglik = () => void import("@/server/services/social-guard").then((m) => m.checkSocialHealth()).catch(() => {});
  setTimeout(saglik, 5 * 60_000).unref?.();
  setInterval(saglik, 6 * 3600_000).unref?.();
}
