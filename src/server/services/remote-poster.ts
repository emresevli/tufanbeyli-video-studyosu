import fs from "node:fs";
import path from "node:path";
import { decryptSecret, encryptSecret } from "@/server/lib/crypto";
import { writeFileAtomic } from "@/server/lib/atomic-file";
import {
  newRemoteSecret,
  newerRemoteTokens,
  normalizeRemoteUrl,
  plansToReschedule,
  plansToUpload,
  remoteHeaders,
  remoteItemId,
  remoteMediaName,
} from "@/lib/remote-poster";
import { notify } from "@/server/services/notifications";

/**
 * Uzak paylaşım sunucusu (25.10.2026, Emre: "PC kapalıyken de paylaşsın", hosting yulee.com.tr). Sunucu kodu: uzak-paylasim/.
 * Panel planlamaya devam eder; bağlıysa önümüzdeki 48 saatin Instagram/TikTok gönderilerini (dosya + açıklama + saat) önceden
 * sunucuya yükler ve o planlara `remote` yazar: panel onları göndermez (social-plan.ts flush), sunucunun cron işçisi gönderir.
 * Eşitleme (social-plan zamanlayıcısı, 2 dk'da bir): belirteçleri gönder → yeni planları yükle → saati değişenleri güncelle →
 * sunucudaki sonuçları al (done/failed) → sunucunun yenilediği belirteçleri yerele al. Kayıt data/uzak-paylasim.json (anahtar şifreli).
 */

const CONFIG = path.join(process.cwd(), "data", "uzak-paylasim.json");

interface RemoteConfig {
  url: string;
  secret: string;
  enabled: boolean;
  lastSyncAt?: string;
  lastError?: string | null;
  lastAccountsHash?: string;
  /** Üst üste başarısız eşitleme sayısı; bildirim yalnız 3'te bir kez (28.10: ara sıra ağ kopması her seferinde bildirim düşürüyordu). */
  failStreak?: number;
}

function readConfig(): RemoteConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG, "utf8")) as Record<string, unknown>;
    let secret = "";
    try {
      secret = typeof raw.secret === "string" && raw.secret ? decryptSecret(raw.secret) : "";
    } catch {
      secret = "";
    }
    return {
      url: typeof raw.url === "string" ? raw.url : "",
      secret,
      enabled: raw.enabled === true,
      lastSyncAt: typeof raw.lastSyncAt === "string" ? raw.lastSyncAt : undefined,
      lastError: typeof raw.lastError === "string" ? raw.lastError : null,
      lastAccountsHash: typeof raw.lastAccountsHash === "string" ? raw.lastAccountsHash : undefined,
      failStreak: typeof raw.failStreak === "number" ? raw.failStreak : 0,
    };
  } catch {
    return { url: "", secret: "", enabled: false };
  }
}

function writeConfig(c: RemoteConfig): void {
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  writeFileAtomic(CONFIG, JSON.stringify({ ...c, secret: c.secret ? encryptSecret(c.secret) : "" }, null, 2), 0o600);
}

export interface RemotePosterStatus {
  url: string;
  enabled: boolean;
  hasSecret: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  uploaded: number;
}

export function remotePosterStatus(): RemotePosterStatus {
  const c = readConfig();
  return {
    url: c.url,
    enabled: c.enabled,
    hasSecret: Boolean(c.secret),
    lastSyncAt: c.lastSyncAt ?? null,
    lastError: c.lastError ?? null,
    uploaded: 0,
  };
}

/** Yönetici kurulum ekranı için anahtar (cPanel'de UZAK_ANAHTAR'a yapıştırılır). Yoksa üretir. */
export function remotePosterSecret(regenerate = false): string {
  const c = readConfig();
  if (!c.secret || regenerate) {
    c.secret = newRemoteSecret();
    writeConfig(c);
  }
  return c.secret;
}

export function saveRemotePoster(input: { url?: string; enabled?: boolean }): RemotePosterStatus {
  const c = readConfig();
  if (input.url !== undefined) {
    const u = input.url.trim() ? normalizeRemoteUrl(input.url) : "";
    if (u === null) throw new Error("Adres https:// ile başlamalı (ör. https://paylas.yulee.com.tr)");
    c.url = u;
  }
  if (input.enabled !== undefined) {
    if (input.enabled && (!c.url || !c.secret)) throw new Error("Önce adresi kaydedin ve anahtarı cPanel'e girin");
    c.enabled = input.enabled;
  }
  writeConfig(c);
  return remotePosterStatus();
}

async function call<T = Record<string, unknown>>(c: RemoteConfig, method: string, apiPath: string, body?: unknown, raw?: Buffer): Promise<T> {
  const url = `${c.url}${apiPath}`;
  // Ağ hatasında ("fetch failed": bağlantı koptu/zaman aşımı) 5 sn arayla en çok 2 kez daha dene; imza her denemede yeniden (zaman damgalı)
  let res: Response | undefined;
  for (let deneme = 0; ; deneme++) {
    try {
      res = await fetch(url, {
        method,
        headers: {
          ...remoteHeaders(c.secret, method, apiPath),
          ...(raw ? { "Content-Type": "application/octet-stream", "Content-Length": String(raw.length) } : body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: raw ? new Uint8Array(raw) : body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(raw ? 10 * 60_000 : 30_000),
      });
      break;
    } catch (e) {
      if (deneme >= 2) throw e;
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }
  const json = (await res.json().catch(() => null)) as (T & { ok?: boolean; hata?: string }) | null;
  if (!res.ok || !json || json.ok === false) throw new Error(`Uzak sunucu ${apiPath}: ${json?.hata ?? `HTTP ${res.status}`}`);
  return json;
}

/** Bağlantı testi: imzasız sağlık + imzalı durum (anahtar doğru mu). */
export async function testRemotePoster(): Promise<string> {
  const c = readConfig();
  if (!c.url || !c.secret) throw new Error("Adres ya da anahtar yok");
  const s = await fetch(`${c.url}/saglik`, { signal: AbortSignal.timeout(15_000) })
    .then((r) => r.json() as Promise<{ uygulama?: string; surum?: string }>)
    .catch((e: Error) => {
      throw new Error(`Sunucuya ulaşılamadı (${c.url}): ${e.message}`);
    });
  if (s.uygulama !== "tufanbeyli-uzak-paylasim") throw new Error("Adreste paylaşım uygulaması yok (cPanel › Setup Node.js App açık mı?)");
  const d = await call<{ sayi?: Record<string, number>; sonCalisma?: string }>(c, "GET", "/api/durum");
  const cron = d.sonCalisma ? `son cron ${new Date(d.sonCalisma).toLocaleString("tr-TR")}` : "cron henüz hiç çalışmadı (Cron Jobs kurulu mu?)";
  return `Bağlantı tamam (sürüm ${s.surum}). Bekleyen ${d.sayi?.planned ?? 0}, gönderilen ${d.sayi?.done ?? 0}; ${cron}.`;
}

let syncing = false;

/** Eşitleme turu (zamanlayıcı ya da "Şimdi eşitle"). Bağlı değilse hiçbir şey yapmaz. */
export async function syncRemotePoster(): Promise<{ uploaded: number; finished: number; failed: number } | null> {
  const c = readConfig();
  if (!c.enabled || !c.url || !c.secret || syncing) return null;
  syncing = true;
  const out = { uploaded: 0, finished: 0, failed: 0 };
  try {
    const social = await import("@/server/services/social");
    const plan = await import("@/server/services/social-plan");

    // 1) Belirteçler (değiştiyse)
    const accounts = social.socialAccountsForRemote();
    const hash = (await import("node:crypto")).createHash("sha256").update(JSON.stringify(accounts)).digest("hex");
    let remoteAccounts: unknown = null;
    if (hash !== c.lastAccountsHash) {
      remoteAccounts = (await call<{ hesaplar: unknown }>(c, "POST", "/api/hesaplar", accounts)).hesaplar;
      c.lastAccountsHash = hash;
    }

    // 2) Yeni planlar: dosya + kayıt
    const shorts = await import("@/server/services/longform-shorts");
    for (const p of plansToUpload(plan.allSocialPlans())) {
      let file: string | undefined;
      let caption = "";
      let title = "";
      if (p.kind === "story") file = p.asset;
      else {
        const pay = await shorts.shortSocialPayload(p.projectId, p.slug);
        if (pay) ({ file, caption, title } = pay);
      }
      if (!file || !fs.existsSync(file)) continue; // panel saatinde kendisi dener ve hatayı bildirir
      const id = remoteItemId(p);
      const media = remoteMediaName(id, file);
      await call(c, "PUT", `/api/medya/${media}`, undefined, fs.readFileSync(file));
      const r = await call<{ sonuc: Array<{ id: string; ok: boolean; hata?: string }> }>(c, "POST", "/api/kuyruk", {
        kayitlar: [{ id, platform: p.platform, kind: p.kind ?? "reel", channelKey: p.channelKey, publishAt: p.publishAt, caption, title, media }],
      });
      const s = r.sonuc.find((x) => x.id === id);
      if (!s?.ok) throw new Error(`Uzak kayıt reddedildi: ${s?.hata ?? "bilinmiyor"}`);
      plan.updateSocialPlan({ ...p, remote: { id, media, publishAt: p.publishAt, uploadedAt: new Date().toISOString() } });
      out.uploaded++;
    }

    // 3) Panelde saati değişenler
    for (const p of plansToReschedule(plan.allSocialPlans())) {
      if (!p.remote) continue;
      const pay = p.kind === "story" ? { caption: "", title: "" } : await shorts.shortSocialPayload(p.projectId, p.slug);
      await call(c, "POST", "/api/kuyruk", {
        kayitlar: [{ id: p.remote.id, platform: p.platform, kind: p.kind ?? "reel", channelKey: p.channelKey, publishAt: p.publishAt, caption: pay?.caption ?? "", title: pay?.title ?? "", media: p.remote.media }],
      });
      plan.updateSocialPlan({ ...p, remote: { ...p.remote, publishAt: p.publishAt } });
    }

    // 4) Sonuçlar
    const { kayitlar } = await call<{ kayitlar: Array<{ id: string; status: string; url?: string | null; mediaId?: string | null; mode?: string | null; error?: string | null; doneAt?: string | null; caption?: string; title?: string }> }>(c, "GET", "/api/kuyruk");
    const uzak = new Map(kayitlar.map((k) => [k.id, k]));
    const yerelIdler = new Set<string>();
    for (const p of plan.allSocialPlans()) {
      if (!p.remote) continue;
      yerelIdler.add(p.remote.id);
      const k = uzak.get(p.remote.id);
      if (!k || p.status !== "planned") continue;
      if (k.status === "done") {
        plan.updateSocialPlan({ ...p, status: "done", url: k.url ?? null, error: undefined, startedAt: k.doneAt ?? undefined });
        if (p.kind === "story") (await import("@/server/services/instagram-stories")).notifyStorySeries(p);
        else await shorts.recordRemoteShortResult(p.projectId, p.slug, p.platform, k);
        out.finished++;
      } else if (k.status === "failed") {
        plan.updateSocialPlan({ ...p, status: "failed", error: `Uzak sunucu: ${k.error ?? "bilinmiyor"}` });
        notify({ platform: p.platform, level: "error", title: `${p.platform === "instagram" ? "Instagram" : "TikTok"} uzak sunucudan gönderilemedi`, detail: `${p.slug}: ${k.error ?? ""}`, projectId: p.projectId });
        out.failed++;
      }
    }
    // Panelde artık olmayan (iptal edilmiş) planlı kayıtları sunucudan sil
    const yetim = kayitlar.filter((k) => k.status === "planned" && !yerelIdler.has(k.id)).map((k) => k.id);
    if (yetim.length) await call(c, "POST", "/api/kuyruk/sil", { idler: yetim });

    // 5) Sunucunun yenilediği belirteçler
    if (!remoteAccounts) remoteAccounts = (await call<{ hesaplar: unknown }>(c, "GET", "/api/hesaplar")).hesaplar;
    const newer = newerRemoteTokens(accounts, remoteAccounts as never);
    if (social.adoptRemoteTokens(newer) > 0) c.lastAccountsHash = undefined; // bir sonraki turda tekrar karşılaştır

    c.lastSyncAt = new Date().toISOString();
    c.lastError = null;
    writeConfig({ ...readConfig(), lastSyncAt: c.lastSyncAt, lastError: null, lastAccountsHash: c.lastAccountsHash, failStreak: 0 });
    return out;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const prev = readConfig();
    const failStreak = (prev.failStreak ?? 0) + 1;
    // tek tük kopma bildirim değil (bir sonraki tur 2 dk sonra zaten dener); üst üste 3 başarısız turda (~6 dk) bir kez bildir
    if (failStreak === 3) notify({ platform: "panel", level: "error", title: "Uzak paylaşım sunucusuyla eşitlenemedi", detail: `${msg} (üst üste 3 deneme)` });
    writeConfig({ ...prev, lastError: msg, lastAccountsHash: c.lastAccountsHash, failStreak });
    throw e;
  } finally {
    syncing = false;
  }
}

/** Uzaktaki bekleyen kayıt sayısı (arayüz). */
export async function remotePosterQueue(): Promise<Array<{ id: string; platform: string; kind: string; publishAt: string; status: string; error?: string | null }>> {
  const c = readConfig();
  if (!c.url || !c.secret) return [];
  const { kayitlar } = await call<{ kayitlar: Array<{ id: string; platform: string; kind: string; publishAt: string; status: string; error?: string | null }> }>(c, "GET", "/api/kuyruk");
  return kayitlar.sort((a, b) => a.publishAt.localeCompare(b.publishAt));
}
