import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "@/server/lib/atomic-file";
import { INSTAGRAM_API_VERSION, INSTAGRAM_GRAPH } from "@/lib/social-links";
import { socialAccessToken, socialStatus } from "@/server/services/social";
import { youtubeAccountInfo, youtubeAccountKeys, youtubeRequest } from "@/server/services/youtube";

/**
 * Yorum gelen kutusu (26.10.2026). Saatte bir calisan Claude rutini listeyi alir, cevabi kendisi yazar, bu servisle gonderir.
 * Bu dosya CEVAP YAZMAZ. Kayit data/yorum-gelen-kutusu.json (TUFANBEYLI_YORUM_DOSYA ile degisir).
 * - Cevaplandi/atlandi/emre olanlar bir daha listelenmez; listelenip islenmeyenler sonraki listede yine gelir.
 * - Ayni yoruma ikinci cevap gonderilmez (gonderim oncesi "gonderiliyor" isareti yazilir, yarim kalirsa da tekrar gonderilmez).
 * - YouTube list 1 birim, insert 50 birim; gunluk (24 saat) cevap siniri varsayilan 150.
 * - Sinir: order=time yalniz ust yorumun saatine gore siralar; 14 gunden eski ust yorumlardaki yeni alt cevaplar gorulmez.
 */

export type CommentPlatform = "youtube" | "instagram";
export type CommentStatus = "atlandi" | "emre" | "cevaplandi";

export const FIRST_RUN_DAYS = 14;
export const DEFAULT_DAILY_LIMIT = 150;
export const YT_MAX_LEN = 10_000;
export const IG_MAX_LEN = 2_200;
const YT_API = "https://www.googleapis.com/youtube/v3";
const IG_API = `${INSTAGRAM_GRAPH}/${INSTAGRAM_API_VERSION}`;
const MAX_PAGES = 5;
const IG_MEDIA = 25;

export interface InboxItem {
  id: string;
  platform: CommentPlatform;
  channelKey: string;
  kanalAdi: string;
  dil: string;
  videoId?: string;
  mediaId?: string;
  videoBaslik: string;
  permalink: string;
  yazar: string;
  metin: string;
  zaman: string;
  ustYorum?: string;
}

interface StoredEntry {
  platform: CommentPlatform;
  channelKey: string;
  yazar?: string;
  metin?: string;
  permalink?: string;
  parentId?: string;
  zaman?: string;
  durum?: CommentStatus | "gonderiliyor";
  not?: string;
  islemZamani?: string;
  reply?: { id?: string; text: string; at: string };
  hata?: string;
}

interface InboxState {
  entries: Record<string, StoredEntry>;
  settings: { dailyLimit: number };
  firstRun: Record<string, string>;
}

export interface FetchResult {
  yorumlar: InboxItem[];
  hatalar: Array<{ platform: CommentPlatform; channelKey: string; mesaj: string }>;
  kota: { son24SaatCevap: number; gunlukSinir: number; kalan: number };
}

function storeFile(): string {
  return process.env.TUFANBEYLI_YORUM_DOSYA || path.join(process.cwd(), "data", "yorum-gelen-kutusu.json");
}

function readState(): InboxState {
  try {
    const raw = JSON.parse(fs.readFileSync(storeFile(), "utf8")) as Partial<InboxState>;
    const limit = Number(raw.settings?.dailyLimit);
    return {
      entries: raw.entries && typeof raw.entries === "object" ? raw.entries : {},
      settings: { dailyLimit: Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_DAILY_LIMIT },
      firstRun: raw.firstRun && typeof raw.firstRun === "object" ? raw.firstRun : {},
    };
  } catch {
    return { entries: {}, settings: { dailyLimit: DEFAULT_DAILY_LIMIT }, firstRun: {} };
  }
}

function writeState(s: InboxState): void {
  fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
  writeFileAtomic(storeFile(), JSON.stringify(s, null, 2));
}

function isFinal(e: StoredEntry | undefined): boolean {
  return Boolean(e && (e.durum === "cevaplandi" || e.durum === "atlandi" || e.durum === "emre" || e.durum === "gonderiliyor"));
}

function quota(s: InboxState, now: number): FetchResult["kota"] {
  const used = Object.values(s.entries).filter((e) => e.reply?.at && now - Date.parse(e.reply.at) < 24 * 3600_000).length;
  return { son24SaatCevap: used, gunlukSinir: s.settings.dailyLimit, kalan: Math.max(0, s.settings.dailyLimit - used) };
}

function short(text: string, n: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

async function channelMeta(channelKey: string, fallbackName: string): Promise<{ name: string; lang: string }> {
  let name = fallbackName;
  let lang = "en";
  try {
    const { loadChannelStore } = await import("@/server/services/channels");
    const store = await loadChannelStore();
    name = store.channels.find((c) => c.id === channelKey)?.name || name;
  } catch {
    /* ad yoksa hesap adi */
  }
  try {
    const { readChannelProfile } = await import("@/server/services/channel-setup");
    lang = readChannelProfile(channelKey).language || lang;
  } catch {
    /* varsayilan */
  }
  return { name, lang };
}

// ---------------------------------------------------------------- YouTube

interface YtComment {
  id: string;
  snippet: {
    authorDisplayName?: string;
    authorChannelId?: { value?: string };
    textOriginal?: string;
    textDisplay?: string;
    publishedAt?: string;
    videoId?: string;
  };
}
interface YtThread {
  id: string;
  snippet: { videoId?: string; totalReplyCount?: number; topLevelComment: YtComment };
  replies?: { comments?: YtComment[] };
}

function ytText(c: YtComment): string {
  return (c.snippet.textOriginal ?? c.snippet.textDisplay ?? "").replace(/<[^>]+>/g, "").trim();
}

interface Pending<T> {
  comment: T;
  parentId?: string;
  ustYorum?: string;
}

/** Kanalin son yorumundan sonra gelen, kanala ait olmayan yorumlar; kanalin hic yorumu yoksa yalniz ust yorum. */
export function pendingFromThread(thread: YtThread, replies: YtComment[], ownChannelId: string): Array<Pending<YtComment>> {
  const top = thread.snippet.topLevelComment;
  const rest = [...replies].sort((a, b) => Date.parse(a.snippet.publishedAt ?? "") - Date.parse(b.snippet.publishedAt ?? ""));
  const seq = [top, ...rest];
  const own = (c: YtComment) => c.snippet.authorChannelId?.value === ownChannelId;
  let lastOwn = -1;
  seq.forEach((c, i) => {
    if (own(c)) lastOwn = i;
  });
  if (lastOwn < 0) return own(top) ? [] : [{ comment: top }];
  const out: Array<Pending<YtComment>> = [];
  for (let i = lastOwn + 1; i < seq.length; i++) {
    if (own(seq[i])) continue;
    out.push({ comment: seq[i], parentId: top.id, ustYorum: ytText(seq[lastOwn]) });
  }
  return out;
}

async function fetchYoutube(channelKey: string, cutoff: number, max: number, state: InboxState, out: InboxItem[]): Promise<void> {
  const info = youtubeAccountInfo(channelKey);
  if (!info.connected || !info.channelId) throw new Error("YouTube kanal kimliği alınamadı; kanalı yeniden bağlayın.");
  if (info.canManage === false) throw new Error("Bu YouTube bağlantısının yorum izni (youtube.force-ssl) yok; 'Yeniden bağla' gerekli.");
  const meta = await channelMeta(channelKey, info.channelTitle || channelKey);
  const found: Array<{ item: InboxItem; entry: StoredEntry }> = [];
  let pageToken = "";
  for (let page = 0; page < MAX_PAGES && found.length < max; page++) {
    const url =
      `${YT_API}/commentThreads?part=snippet,replies&allThreadsRelatedToChannelId=${encodeURIComponent(info.channelId)}` +
      `&order=time&maxResults=100&textFormat=plainText${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const res = await youtubeRequest<{ items?: YtThread[]; nextPageToken?: string }>(channelKey, url);
    let reachedOld = false;
    for (const t of res.items ?? []) {
      const top = t.snippet.topLevelComment;
      if (Date.parse(top.snippet.publishedAt ?? "") < cutoff) {
        reachedOld = true;
        continue;
      }
      let replies = t.replies?.comments ?? [];
      if ((t.snippet.totalReplyCount ?? 0) > replies.length) {
        const more = await youtubeRequest<{ items?: YtComment[] }>(
          channelKey,
          `${YT_API}/comments?part=snippet&parentId=${encodeURIComponent(top.id)}&maxResults=100&textFormat=plainText`
        ).catch(() => null);
        if (more?.items?.length) replies = more.items;
      }
      for (const p of pendingFromThread(t, replies, info.channelId)) {
        const c = p.comment;
        if (isFinal(state.entries[c.id])) continue;
        if (Date.parse(c.snippet.publishedAt ?? "") < cutoff) continue;
        const videoId = t.snippet.videoId || c.snippet.videoId || "";
        const metin = ytText(c);
        if (!metin) continue;
        const item: InboxItem = {
          id: c.id,
          platform: "youtube",
          channelKey,
          kanalAdi: meta.name,
          dil: meta.lang,
          videoId,
          videoBaslik: "",
          permalink: videoId ? `https://www.youtube.com/watch?v=${videoId}&lc=${c.id}` : "",
          yazar: c.snippet.authorDisplayName ?? "",
          metin,
          zaman: c.snippet.publishedAt ?? "",
          ...(p.ustYorum ? { ustYorum: short(p.ustYorum, 400) } : {}),
        };
        found.push({
          item,
          entry: { platform: "youtube", channelKey, yazar: item.yazar, metin: short(metin, 300), permalink: item.permalink, parentId: p.parentId, zaman: item.zaman },
        });
      }
    }
    if (reachedOld || !res.nextPageToken) break;
    pageToken = res.nextPageToken;
  }
  const picked = found.slice(0, max);
  const ids = [...new Set(picked.map((f) => f.item.videoId).filter(Boolean))] as string[];
  const titles = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 50) {
    const v = await youtubeRequest<{ items?: Array<{ id: string; snippet?: { title?: string } }> }>(
      channelKey,
      `${YT_API}/videos?part=snippet&id=${ids.slice(i, i + 50).join(",")}`
    ).catch(() => null);
    for (const x of v?.items ?? []) titles.set(x.id, x.snippet?.title ?? "");
  }
  for (const f of picked) {
    f.item.videoBaslik = short(titles.get(f.item.videoId ?? "") ?? "", 120);
    state.entries[f.item.id] = { ...state.entries[f.item.id], ...f.entry };
    out.push(f.item);
  }
}

// ---------------------------------------------------------------- Instagram

export function explainInstagramCommentError(body: Record<string, unknown> | null, status: number): string {
  const e = (body?.error ?? {}) as { message?: string; code?: number };
  const msg = String(e.message ?? "");
  if (e.code === 190) return "Instagram belirteci geçersiz ya da süresi dolmuş; Instagram · TikTok sayfasından yeniden bağlayın.";
  if (e.code === 10 || e.code === 200 || /permission|manage_comments|not authorized/i.test(msg)) {
    return "Instagram yorum izni yok: Meta uygulamasına instagram_business_manage_comments izni eklenip belirteç yeniden üretilmeli (Instagram · TikTok sayfasından yeniden bağlayın).";
  }
  if (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613) return "Instagram istek sınırına ulaşıldı; sonra yeniden denenecek.";
  if (msg) return `Instagram: ${msg.slice(0, 240)}`;
  return `Instagram yanıtı ${status}`;
}

async function igCall(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !body || body.error) throw new Error(explainInstagramCommentError(body, res.status));
  return body;
}

interface IgComment {
  id: string;
  text?: string;
  username?: string;
  timestamp?: string;
  replies?: { data?: IgComment[] };
}

export function pendingFromIgComment(c: IgComment, own: string): Array<Pending<IgComment>> {
  const ownName = own.toLowerCase();
  const isOwn = (x: IgComment) => (x.username ?? "").toLowerCase() === ownName;
  const replies = [...(c.replies?.data ?? [])].sort((a, b) => Date.parse(a.timestamp ?? "") - Date.parse(b.timestamp ?? ""));
  const seq = [c, ...replies];
  let lastOwn = -1;
  seq.forEach((x, i) => {
    if (isOwn(x)) lastOwn = i;
  });
  if (lastOwn < 0) return isOwn(c) ? [] : [{ comment: c }];
  const out: Array<Pending<IgComment>> = [];
  for (let i = lastOwn + 1; i < seq.length; i++) {
    if (isOwn(seq[i])) continue;
    out.push({ comment: seq[i], parentId: c.id, ustYorum: seq[lastOwn].text ?? "" });
  }
  return out;
}

async function fetchInstagram(channelKey: string, cutoff: number, max: number, state: InboxState, out: InboxItem[]): Promise<void> {
  const t = await socialAccessToken("instagram", channelKey);
  if (!t) throw new Error("Instagram bağlı değil");
  const meta = await channelMeta(channelKey, t.username || channelKey);
  const tok = encodeURIComponent(t.token);
  const media = (await igCall(`${IG_API}/${t.accountId}/media?fields=id,caption,permalink,timestamp&limit=${IG_MEDIA}&access_token=${tok}`)) as {
    data?: Array<{ id: string; caption?: string; permalink?: string; timestamp?: string }>;
  };
  let count = 0;
  for (const m of media.data ?? []) {
    if (count >= max) break;
    const r = (await igCall(
      `${IG_API}/${m.id}/comments?fields=id,text,username,timestamp,replies{id,username,text,timestamp}&limit=50&access_token=${tok}`
    )) as { data?: IgComment[] };
    for (const c of r.data ?? []) {
      for (const p of pendingFromIgComment(c, t.username)) {
        if (count >= max) break;
        const x = p.comment;
        if (isFinal(state.entries[x.id]) || !x.text?.trim()) continue;
        if (Date.parse(x.timestamp ?? "") < cutoff) continue;
        const item: InboxItem = {
          id: x.id,
          platform: "instagram",
          channelKey,
          kanalAdi: meta.name,
          dil: meta.lang,
          mediaId: m.id,
          videoBaslik: short(m.caption ?? "", 120),
          permalink: m.permalink ?? "",
          yazar: x.username ?? "",
          metin: x.text.trim(),
          zaman: x.timestamp ?? "",
          ...(p.ustYorum ? { ustYorum: short(p.ustYorum, 400) } : {}),
        };
        state.entries[x.id] = {
          ...state.entries[x.id],
          platform: "instagram",
          channelKey,
          yazar: item.yazar,
          metin: short(item.metin, 300),
          permalink: item.permalink,
          parentId: p.parentId,
          zaman: item.zaman,
        };
        out.push(item);
        count++;
      }
    }
  }
}

// ---------------------------------------------------------------- genel API

export async function fetchNewComments(opts: { maxPerChannel?: number } = {}): Promise<FetchResult> {
  const max = Math.min(Math.max(opts.maxPerChannel ?? 50, 1), 200);
  const state = readState();
  const now = Date.now();
  const cutoff = now - FIRST_RUN_DAYS * 24 * 3600_000;
  const yorumlar: InboxItem[] = [];
  const hatalar: FetchResult["hatalar"] = [];
  for (const key of youtubeAccountKeys()) {
    try {
      await fetchYoutube(key, cutoff, max, state, yorumlar);
    } catch (err) {
      hatalar.push({ platform: "youtube", channelKey: key, mesaj: err instanceof Error ? err.message : String(err) });
    }
    state.firstRun[`youtube:${key}`] ||= new Date(now).toISOString();
  }
  let igKeys: string[] = [];
  try {
    igKeys = socialStatus().instagram.accounts.map((a) => a.key);
  } catch {
    /* kayit yok */
  }
  for (const key of igKeys) {
    try {
      await fetchInstagram(key, cutoff, max, state, yorumlar);
    } catch (err) {
      hatalar.push({ platform: "instagram", channelKey: key, mesaj: err instanceof Error ? err.message : String(err) });
    }
    state.firstRun[`instagram:${key}`] ||= new Date(now).toISOString();
  }
  writeState(state);
  yorumlar.sort((a, b) => Date.parse(a.zaman) - Date.parse(b.zaman));
  return { yorumlar, hatalar, kota: quota(state, now) };
}

export interface ReplyInput {
  platform: CommentPlatform;
  channelKey: string;
  commentId: string;
  text: string;
}

export function validateReplyText(platform: CommentPlatform, text: string): string {
  const t = (text ?? "").trim();
  if (!t) throw new Error("Cevap metni boş");
  const max = platform === "youtube" ? YT_MAX_LEN : IG_MAX_LEN;
  if (t.length > max) throw new Error(`Cevap çok uzun (${t.length} > ${max} karakter)`);
  return t;
}

export async function replyToComment(input: ReplyInput): Promise<{ replyId: string; kota: FetchResult["kota"] }> {
  const text = validateReplyText(input.platform, input.text);
  const state = readState();
  const now = Date.now();
  const prev = state.entries[input.commentId];
  if (prev?.reply || prev?.durum === "cevaplandi") throw new Error("Bu yoruma zaten cevap gönderilmiş");
  if (prev?.durum === "gonderiliyor") throw new Error("Bu yorumun cevabı yarım kalmış (gönderiliyor); tekrar gönderilmedi. Elle kontrol edin.");
  if (prev && prev.channelKey !== input.channelKey) throw new Error("Kanal bu yorumla uyuşmuyor");
  const k = quota(state, now);
  if (k.kalan <= 0) throw new Error(`Günlük cevap sınırı doldu (${k.gunlukSinir}); sonra devam edilecek.`);
  const entry: StoredEntry = { ...(prev ?? {}), platform: input.platform, channelKey: input.channelKey };
  state.entries[input.commentId] = { ...entry, durum: "gonderiliyor", islemZamani: new Date(now).toISOString() };
  writeState(state);
  try {
    let replyId = "";
    if (input.platform === "youtube") {
      const parentId = entry.parentId || input.commentId.split(".")[0];
      const r = await youtubeRequest<{ id?: string }>(input.channelKey, `${YT_API}/comments?part=snippet`, {
        method: "POST",
        json: { snippet: { parentId, textOriginal: text } },
      });
      replyId = String(r.id ?? "");
    } else {
      const t = await socialAccessToken("instagram", input.channelKey);
      if (!t) throw new Error("Instagram bağlı değil");
      const target = entry.parentId || input.commentId;
      const r = await igCall(`${IG_API}/${encodeURIComponent(target)}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ message: text, access_token: t.token }).toString(),
      });
      replyId = String(r.id ?? "");
    }
    const s2 = readState();
    s2.entries[input.commentId] = {
      ...s2.entries[input.commentId],
      durum: "cevaplandi",
      islemZamani: new Date().toISOString(),
      reply: { id: replyId, text, at: new Date().toISOString() },
      hata: undefined,
    };
    writeState(s2);
    return { replyId, kota: quota(s2, Date.now()) };
  } catch (err) {
    const s2 = readState();
    // Gonderim basarisiz (istek hata dondu): cevap kesin gitmedi, tekrar denenebilsin
    s2.entries[input.commentId] = { ...(s2.entries[input.commentId] ?? entry), durum: undefined, hata: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
    writeState(s2);
    throw err;
  }
}

export function markComment(id: string, durum: CommentStatus, not?: string): void {
  const state = readState();
  const e = state.entries[id];
  if (!e) throw new Error("Bu yorum gelen kutusunda yok (önce liste alın)");
  if (e.reply && durum !== "cevaplandi") throw new Error("Bu yoruma cevap gönderilmiş; durumu değiştirilmez");
  state.entries[id] = { ...e, durum, not: not?.slice(0, 500), islemZamani: new Date().toISOString() };
  writeState(state);
}

export interface InboxSummary {
  saat: number;
  cevaplanan: number;
  atlanan: number;
  emreyeKalan: number;
  emreListesi: Array<{ id: string; platform: CommentPlatform; channelKey: string; yazar: string; metin: string; permalink: string; not?: string }>;
  hatalar: Array<{ id: string; platform: CommentPlatform; mesaj: string }>;
  kota: FetchResult["kota"];
}

export function inboxSummary(sinceHours = 24): InboxSummary {
  const state = readState();
  const now = Date.now();
  const since = now - sinceHours * 3600_000;
  const inRange = (e: StoredEntry) => Date.parse(e.islemZamani ?? "") >= since;
  const list = Object.entries(state.entries);
  const emre = list.filter(([, e]) => e.durum === "emre" && inRange(e));
  return {
    saat: sinceHours,
    cevaplanan: list.filter(([, e]) => e.durum === "cevaplandi" && inRange(e)).length,
    atlanan: list.filter(([, e]) => e.durum === "atlandi" && inRange(e)).length,
    emreyeKalan: emre.length,
    emreListesi: emre.map(([id, e]) => ({
      id,
      platform: e.platform,
      channelKey: e.channelKey,
      yazar: e.yazar ?? "",
      metin: e.metin ?? "",
      permalink: e.permalink ?? "",
      ...(e.not ? { not: e.not } : {}),
    })),
    hatalar: list.filter(([, e]) => e.hata && !e.durum).map(([id, e]) => ({ id, platform: e.platform, mesaj: e.hata! })),
    kota: quota(state, now),
  };
}
