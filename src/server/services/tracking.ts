import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "@/server/lib/atomic-file";
import { APP_ROOT } from "@/server/lib/paths";
import { INSTAGRAM_API_VERSION, INSTAGRAM_GRAPH } from "@/lib/social-links";
import {
  channelDeltas,
  isShortDuration,
  istanbulDay,
  mergeDaySnapshot,
  snapshotFromChannels,
  summarize,
  type ChannelDeltas,
  type ChannelTrack,
  type DaySnapshot,
  type InstagramTrack,
  type TrackedPost,
  type YoutubeTrack,
} from "@/lib/tracking";
import { filterActiveChannels, loadChannelStore } from "@/server/services/channels";
import { socialAccessToken } from "@/server/services/social";
import { youtubeAccountInfo, youtubeRequest } from "@/server/services/youtube";

/**
 * Takip (28.10.2026): bütün kanalların YouTube ve Instagram sayıları tek yerde. YALNIZ OKUMA.
 * Her toplamada o günün sayıları data/takip/gunluk.json'a yazılır (gün = Europe/Istanbul).
 */

const HISTORY_FILE = () => path.join(APP_ROOT, "data", "takip", "gunluk.json");
const CACHE_MS = 10 * 60_000;
const YT_API = "https://www.googleapis.com/youtube/v3";
const IG_API = `${INSTAGRAM_GRAPH}/${INSTAGRAM_API_VERSION}`;
const RECENT = 10;

export interface TrackingResult {
  channels: ChannelTrack[];
  history: DaySnapshot[];
  deltas: Record<string, ChannelDeltas>;
  summary: ReturnType<typeof summarize>;
  day: string;
  generatedAt: string;
}

function msg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function readTrackingHistory(): DaySnapshot[] {
  try {
    const raw = JSON.parse(fs.readFileSync(HISTORY_FILE(), "utf8")) as { days?: DaySnapshot[] };
    return Array.isArray(raw.days) ? raw.days.filter((d) => d && typeof d.day === "string" && d.channels) : [];
  } catch {
    return [];
  }
}

function writeTrackingHistory(days: DaySnapshot[]): void {
  fs.mkdirSync(path.dirname(HISTORY_FILE()), { recursive: true });
  writeFileAtomic(HISTORY_FILE(), `${JSON.stringify({ days }, null, 1)}\n`);
}

async function collectYoutube(key: string): Promise<YoutubeTrack | undefined> {
  if (!youtubeAccountInfo(key).connected) return undefined;
  try {
    const ch = await youtubeRequest<{
      items?: Array<{
        snippet?: { title?: string; customUrl?: string };
        statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string };
        contentDetails?: { relatedPlaylists?: { uploads?: string } };
      }>;
    }>(key, `${YT_API}/channels?part=snippet,statistics,contentDetails&mine=true`);
    const c = ch.items?.[0];
    if (!c) return { title: "", subscribers: 0, views: 0, videos: 0, recent: [], error: "Kanal bilgisi gelmedi" };
    const out: YoutubeTrack = {
      title: c.snippet?.title ?? "",
      ...(c.snippet?.customUrl ? { handle: c.snippet.customUrl } : {}),
      subscribers: Number(c.statistics?.subscriberCount ?? 0),
      views: Number(c.statistics?.viewCount ?? 0),
      videos: Number(c.statistics?.videoCount ?? 0),
      recent: [],
    };
    const uploads = c.contentDetails?.relatedPlaylists?.uploads;
    if (uploads) {
      try {
        const pl = await youtubeRequest<{ items?: Array<{ contentDetails?: { videoId?: string } }> }>(
          key,
          `${YT_API}/playlistItems?part=contentDetails&maxResults=${RECENT}&playlistId=${encodeURIComponent(uploads)}`
        );
        const ids = (pl.items ?? []).map((i) => i.contentDetails?.videoId).filter(Boolean) as string[];
        if (ids.length) {
          const v = await youtubeRequest<{
            items?: Array<{
              id: string;
              snippet?: { title?: string; publishedAt?: string };
              status?: { privacyStatus?: string };
              contentDetails?: { duration?: string };
              statistics?: { viewCount?: string };
            }>;
          }>(key, `${YT_API}/videos?part=snippet,status,contentDetails,statistics&id=${ids.join(",")}`);
          const byId = new Map((v.items ?? []).map((x) => [x.id, x]));
          out.recent = ids
            .map((id) => byId.get(id))
            .filter((x): x is NonNullable<typeof x> => Boolean(x))
            .map((x) => ({
              id: x.id,
              title: x.snippet?.title ?? "",
              publishedAt: x.snippet?.publishedAt ?? null,
              views: Number(x.statistics?.viewCount ?? 0),
              privacy: x.status?.privacyStatus ?? null,
              isShort: isShortDuration(x.contentDetails?.duration),
            }))
            .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
        }
      } catch {
        /* son videolar gelmezse sayılar yine gösterilir */
      }
    }
    return out;
  } catch (err) {
    return { title: "", subscribers: 0, views: 0, videos: 0, recent: [], error: msg(err) };
  }
}

async function igGet<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } } & T;
  if (!res.ok) throw new Error(body.error?.message ?? `Instagram ${res.status}`);
  return body;
}

async function collectInstagram(key: string): Promise<InstagramTrack | undefined> {
  let t: Awaited<ReturnType<typeof socialAccessToken>>;
  try {
    t = await socialAccessToken("instagram", key);
  } catch (err) {
    return { username: "", followers: 0, mediaCount: 0, recent: [], error: msg(err) };
  }
  if (!t) return undefined;
  const tok = encodeURIComponent(t.token);
  try {
    const me = await igGet<{ username?: string; followers_count?: number; media_count?: number }>(
      `${IG_API}/me?fields=username,followers_count,media_count&access_token=${tok}`
    );
    const out: InstagramTrack = {
      username: me.username ?? t.username,
      followers: Number(me.followers_count ?? 0),
      mediaCount: Number(me.media_count ?? 0),
      recent: [],
    };
    try {
      const m = await igGet<{
        data?: Array<{
          id: string;
          caption?: string;
          media_type?: string;
          media_product_type?: string;
          timestamp?: string;
          like_count?: number;
          comments_count?: number;
          permalink?: string;
        }>;
      }>(
        `${IG_API}/me/media?fields=id,caption,media_type,media_product_type,timestamp,like_count,comments_count,permalink&limit=${RECENT}&access_token=${tok}`
      );
      out.recent = (m.data ?? []).map((p): TrackedPost => ({
        id: p.id,
        caption: p.caption ?? "",
        type: p.media_product_type === "REELS" ? "REELS" : p.media_product_type === "STORY" ? "STORY" : (p.media_type ?? "IMAGE"),
        timestamp: p.timestamp ?? null,
        likes: Number(p.like_count ?? 0),
        comments: Number(p.comments_count ?? 0),
        permalink: p.permalink ?? null,
      }));
      // İzlenme: yalnız videolar için, yalnız ekranda görünen ilk 5; izin/hata olursa boş kalır
      for (const p of out.recent.slice(0, 5)) {
        if (p.type !== "REELS" && p.type !== "VIDEO") continue;
        try {
          const ins = await igGet<{ data?: Array<{ name?: string; values?: Array<{ value?: number }>; total_value?: { value?: number } }> }>(
            `${IG_API}/${encodeURIComponent(p.id)}/insights?metric=views&access_token=${tok}`
          );
          const row = ins.data?.find((d) => d.name === "views") ?? ins.data?.[0];
          const v = row?.values?.[0]?.value ?? row?.total_value?.value;
          if (typeof v === "number") p.views = v;
        } catch {
          /* izin yok: izlenme boş */
        }
      }
    } catch {
      /* gönderi listesi gelmezse sayılar yine gösterilir */
    }
    return out;
  } catch (err) {
    return { username: t.username, followers: 0, mediaCount: 0, recent: [], error: msg(err) };
  }
}

let cache: { at: number; value: TrackingResult } | null = null;
let inflight: Promise<TrackingResult> | null = null;

function build(channels: ChannelTrack[], history: DaySnapshot[], day: string): TrackingResult {
  const deltas: Record<string, ChannelDeltas> = {};
  for (const c of channels) deltas[c.channelId] = channelDeltas(history, day, c);
  return { channels, history, deltas, summary: summarize(channels, deltas), day, generatedAt: new Date().toISOString() };
}

async function run(): Promise<TrackingResult> {
  const store = await loadChannelStore();
  // 04.11: yalnız aktif kanallar, paralel (eskiden 7 kanal sırayla, ilk açılış ~7 sn)
  const channels: ChannelTrack[] = await Promise.all(
    filterActiveChannels(store.channels).map(async (ch) => {
      const [youtube, instagram] = await Promise.all([collectYoutube(ch.id), collectInstagram(ch.id)]);
      return { channelId: ch.id, name: ch.name, ...(youtube ? { youtube } : {}), ...(instagram ? { instagram } : {}) };
    })
  );
  const day = istanbulDay();
  const before = readTrackingHistory();
  const snap = snapshotFromChannels(day, channels);
  let history = before;
  if (Object.keys(snap.channels).length) {
    history = mergeDaySnapshot(before, snap);
    try {
      writeTrackingHistory(history);
    } catch (err) {
      console.error("[takip] günlük kayıt yazılamadı:", msg(err));
    }
  }
  const result = build(channels, history, day);
  cache = { at: Date.now(), value: result };
  return result;
}

/** Bütün kanalları toplar (10 dk önbellek; `fresh` atlar; eş zamanlı istekler birleşir). */
export async function collectTracking(opts: { fresh?: boolean } = {}): Promise<TrackingResult> {
  if (!opts.fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  if (!inflight) inflight = run().finally(() => (inflight = null));
  return inflight;
}

/** Arka plan: 6 saatte bir toplar (sayfa açılmasa da günlük kayıt dolsun). Hata yutulur, loglanır. */
let timer: NodeJS.Timeout | null = null;
export function startTrackingScheduler(): void {
  if (timer) return;
  const tik = () =>
    void collectTracking({ fresh: true })
      .catch((err) => console.error("[takip] arka plan toplama hatası:", msg(err)))
      // Analytics günlük anlık kaydı (izin yoksa kanal başına kısa durum olarak kalır)
      .then(() => import("@/server/services/youtube-analytics").then((m) => m.collectAnalyticsForAll()))
      .catch((err) => console.error("[takip] analytics toplama hatası:", msg(err)));
  timer = setInterval(tik, 6 * 60 * 60_000);
  timer.unref?.();
  setTimeout(tik, 90_000).unref?.();
}
