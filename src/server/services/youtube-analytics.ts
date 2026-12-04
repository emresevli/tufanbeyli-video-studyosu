import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "@/server/lib/atomic-file";
import { APP_ROOT } from "@/server/lib/paths";
import { istanbulDay, parseIsoDuration } from "@/lib/tracking";
import {
  WINDOW_DAYS,
  analyticsStatusFromError,
  buildContentSplit,
  buildDaily,
  buildTopVideos,
  buildTraffic,
  compareMetrics,
  evaluateAlerts,
  isEmptyMetrics,
  metricsFromRow,
  parseReportRows,
  shiftDay,
  splitFromVideos,
  windowRanges,
  REACH_REPORT_TYPE,
  dedupeReach,
  parseReachCsv,
  reachByVideo,
  reachTotals,
  type ReachRow,
  type ReachStatus,
  type AnalyticsAlert,
  type AnalyticsReport,
  type ContentSplit,
  type DailyPoint,
  type DateRange,
  type MetricComparison,
  type Metrics,
  type ReportRow,
  type TopVideo,
  type TrafficRow,
  type VideoMeta,
} from "@/lib/youtube-analytics";
import { filterActiveChannels, loadChannelStore } from "@/server/services/channels";
import { youtubeAccountInfo, youtubeDownloadText, youtubeRequest } from "@/server/services/youtube";

/**
 * YouTube Analytics (28.10.2026): kanal başına güncel performans. YALNIZ OKUMA (yt-analytics.readonly).
 * Önbellek 1 saat; günlük anlık kayıt data/takip/analytics/<kanal>/<YYYY-MM-DD>.json (gün = Europe/Istanbul).
 */

const REPORTS = "https://youtubeanalytics.googleapis.com/v2/reports";
const REPORTING = "https://youtubereporting.googleapis.com/v1";
const YT_API = "https://www.googleapis.com/youtube/v3";
const CACHE_MS = 60 * 60_000;
const CORE_METRICS = "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost,likes,comments,shares";
const VIDEO_METRICS = "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained";
/** Gösterim/CTR: API sürümüne göre iki ad denenir; ikisi de desteklenmezse alan boş kalır. */
const CTR_NAME_SETS = ["impressions,impressionsClickThroughRate", "videoThumbnailImpressions,videoThumbnailImpressionsClickRate"];

export type AnalyticsStatus = "ok" | "no-scope" | "not-connected" | "error";

export interface WindowReport {
  days: number;
  current: DateRange;
  previous: DateRange;
  metrics: Metrics | null;
  previousMetrics: Metrics | null;
  comparison: MetricComparison;
  /** Analytics çok yeni dönem için henüz veri vermedi */
  empty: boolean;
  /** Gösterim/CTR bu hesapta alınabildi mi */
  ctrSupported: boolean;
  contentSplit: ContentSplit[];
  contentSplitSource: "api" | "duration" | "none";
  topVideos: TopVideo[];
  traffic: TrafficRow[];
}

export interface ChannelAnalytics {
  channelId: string;
  status: AnalyticsStatus;
  /** kısa Türkçe durum */
  message?: string;
  /** ham hata (yalnız title) */
  detail?: string;
  day: string;
  generatedAt: string;
  /** Gösterim/CTR kaynağı: api | reports (Reporting API) | preparing (rapor işi açık, ilk rapor 24-48 sa sonra) | none */
  reachStatus?: ReachStatus;
  /** Gösterim/CTR için kısa Türkçe durum notu */
  reachMessage?: string;
  windows: Record<string, WindowReport>;
  daily: DailyPoint[];
  alerts: AnalyticsAlert[];
}

function msg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function emptyResult(channelId: string, status: AnalyticsStatus, message: string, detail?: string): ChannelAnalytics {
  return { channelId, status, message, ...(detail ? { detail } : {}), day: istanbulDay(), generatedAt: new Date().toISOString(), windows: {}, daily: [], alerts: [] };
}

async function report(key: string, params: Record<string, string>): Promise<ReportRow[]> {
  const q = new URLSearchParams({ ids: "channel==MINE", ...params });
  const body = await youtubeRequest<AnalyticsReport>(key, `${REPORTS}?${q.toString()}`);
  return parseReportRows(body);
}

/** Desteklenmeyebilecek sorgu: hata → null (alan boş kalır). */
async function tryReport(key: string, params: Record<string, string>): Promise<ReportRow[] | null> {
  try {
    return await report(key, params);
  } catch {
    return null;
  }
}

/** Gösterim + CTR: önce istenen adlar, olmazsa yedek adlar. */
async function ctrReport(key: string, range: DateRange, extra: Record<string, string> = {}): Promise<ReportRow[] | null> {
  for (const metrics of CTR_NAME_SETS) {
    const rows = await tryReport(key, { startDate: range.start, endDate: range.end, metrics, ...extra });
    if (rows) return rows;
  }
  return null;
}

// Video başlığı + süresi (Data API); süreç boyunca önbellekli
const metaCache = new Map<string, VideoMeta>();
async function loadVideoMeta(key: string, ids: string[]): Promise<void> {
  const need = [...new Set(ids)].filter((id) => id && !metaCache.has(id));
  for (let i = 0; i < need.length; i += 50) {
    const chunk = need.slice(i, i + 50);
    try {
      const r = await youtubeRequest<{ items?: Array<{ id: string; snippet?: { title?: string }; contentDetails?: { duration?: string } }> }>(
        key,
        `${YT_API}/videos?part=snippet,contentDetails&id=${chunk.join(",")}`
      );
      for (const it of r.items ?? []) {
        metaCache.set(it.id, { title: it.snippet?.title ?? "", durationSec: parseIsoDuration(it.contentDetails?.duration) });
      }
    } catch {
      /* başlıklar gelmezse kimlik gösterilir */
    }
  }
}

async function buildWindow(key: string, today: string, days: number, reach: ReachRow[] | null): Promise<WindowReport> {
  const { current, previous } = windowRanges(today, days);
  const span = (r: DateRange) => ({ startDate: r.start, endDate: r.end });
  const [coreCur, corePrev, ctrCur, ctrPrev, contentRows, videoRows, ctrVideoRows, trafficCur, trafficPrev] = await Promise.all([
    report(key, { ...span(current), metrics: CORE_METRICS }),
    tryReport(key, { ...span(previous), metrics: CORE_METRICS }),
    ctrReport(key, current),
    ctrReport(key, previous),
    tryReport(key, { ...span(current), metrics: "views,estimatedMinutesWatched", dimensions: "creatorContentType" }),
    tryReport(key, { ...span(current), metrics: VIDEO_METRICS, dimensions: "video", sort: "-views", maxResults: "10" }),
    ctrReport(key, current, { dimensions: "video", sort: "-views", maxResults: "10" }),
    tryReport(key, { ...span(current), metrics: "views,estimatedMinutesWatched", dimensions: "insightTrafficSourceType", sort: "-views" }),
    tryReport(key, { ...span(previous), metrics: "views,estimatedMinutesWatched", dimensions: "insightTrafficSourceType", sort: "-views" }),
  ]);

  // Analytics gosterim/CTR vermediyse Reporting API raporlarindan doldur
  const reachCur = !ctrCur?.length && reach ? reachTotals(reach, current) : null;
  const reachPrev = !ctrPrev?.length && reach ? reachTotals(reach, previous) : null;
  const asExtra = (t: { impressions: number; ctr: number | null } | null): ReportRow | undefined =>
    t ? { impressions: t.impressions, ...(t.ctr !== null ? { impressionsClickThroughRate: t.ctr } : {}) } : undefined;
  const metrics = metricsFromRow(coreCur[0], ctrCur?.[0] ?? asExtra(reachCur));
  const previousMetrics = corePrev ? metricsFromRow(corePrev[0], ctrPrev?.[0] ?? asExtra(reachPrev)) : null;
  const videoList = videoRows ?? [];
  let split = contentRows ? buildContentSplit(contentRows) : [];
  let splitSource: WindowReport["contentSplitSource"] = split.length ? "api" : "none";

  let ctrVideo = ctrVideoRows?.length ? ctrVideoRows : null;
  if (!ctrVideo && reach) {
    const byVideo = reachByVideo(reach, current);
    const rows = videoList
      .map((r) => String(r.video ?? ""))
      .filter((id) => byVideo.has(id))
      .map((id) => ({ video: id, impressions: byVideo.get(id)!.impressions, ...(byVideo.get(id)!.ctr !== null ? { impressionsClickThroughRate: byVideo.get(id)!.ctr as number } : {}) }));
    if (rows.length) ctrVideo = rows;
  }
  const ids = [...videoList.map((r) => String(r.video ?? "")), ...(ctrVideo ?? []).map((r) => String(r.video ?? ""))];
  // creatorContentType yoksa süreden ayır: en çok izlenen 200 video (yalnız bu durumda)
  let fallbackRows: ReportRow[] = [];
  if (!split.length) {
    fallbackRows = (await tryReport(key, { ...span(current), metrics: "views,estimatedMinutesWatched", dimensions: "video", sort: "-views", maxResults: "200" })) ?? [];
    ids.push(...fallbackRows.map((r) => String(r.video ?? "")));
  }
  await loadVideoMeta(key, ids);
  const metaOf = (id: string) => metaCache.get(id);
  if (!split.length && fallbackRows.length) {
    split = splitFromVideos(fallbackRows, metaOf);
    if (split.length) splitSource = "duration";
  }

  return {
    days,
    current,
    previous,
    metrics,
    previousMetrics,
    comparison: compareMetrics(metrics, previousMetrics),
    empty: isEmptyMetrics(metrics),
    ctrSupported: ctrCur !== null || reachCur !== null,
    contentSplit: split,
    contentSplitSource: splitSource,
    topVideos: buildTopVideos(videoList, ctrVideo ?? [], metaOf),
    traffic: buildTraffic(trafficCur ?? [], trafficPrev ?? []),
  };
}

// ---------------------------------------------------------------- Reporting API (channel_reach_basic_a1)

/**
 * Gosterim + CTR Analytics v2'de cogu zaman donmez; Reporting API'nin kanal erisim raporundan gelir.
 * Is yoksa olusturulur (yalniz rapor isi acar, kanala yazmaz); gunluk raporlar reach/ altina indirilir.
 * Ilk rapor is acildiktan ~24-48 saat sonra gelir.
 */
interface ReportingJob {
  id: string;
  reportTypeId?: string;
}
async function syncReach(key: string, channelId: string): Promise<{ rows: ReachRow[]; status: ReachStatus; message?: string }> {
  let message: string | undefined;
  const dir = path.join(SNAP_DIR(channelId), "reach");
  let jobExists = false;
  try {
    // jobs.list süzgeç almaz ("reportTypeId" sorgu alanı 400 veriyordu, 28.10): hepsini al, burada süz
    const list = await youtubeRequest<{ jobs?: ReportingJob[] }>(key, `${REPORTING}/jobs`);
    let job = list.jobs?.find((j) => j.reportTypeId === REACH_REPORT_TYPE);
    let created = false;
    if (!job) {
      job = await youtubeRequest<ReportingJob>(key, `${REPORTING}/jobs`, { method: "POST", json: { reportTypeId: REACH_REPORT_TYPE, name: "Tufanbeyli kanal erisim raporu" } });
      created = true;
    }
    jobExists = Boolean(job?.id);
    if (job?.id && !created) {
      fs.mkdirSync(dir, { recursive: true });
      let pageToken = "";
      for (let page = 0; page < 5; page++) {
        const r = await youtubeRequest<{ reports?: Array<{ id: string; endTime?: string; downloadUrl?: string }>; nextPageToken?: string }>(
          key,
          `${REPORTING}/jobs/${job.id}/reports?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`
        );
        for (const rep of r.reports ?? []) {
          if (!rep.downloadUrl || !/^[A-Za-z0-9_-]+$/.test(rep.id)) continue;
          const file = path.join(dir, `${(rep.endTime ?? "").slice(0, 10) || "0000-00-00"}_${rep.id}.csv`);
          if (fs.existsSync(file)) continue;
          try {
            fs.writeFileSync(file, await youtubeDownloadText(key, rep.downloadUrl));
          } catch (err) {
            console.error("[analytics] reach raporu indirilemedi:", msg(err));
          }
        }
        if (!r.nextPageToken) break;
        pageToken = r.nextPageToken;
      }
    }
  } catch (err) {
    console.error("[analytics] Reporting API:", msg(err));
    // youtubeRequest 403'u "kanal duzenleme izni yok" diye cevirir; Reporting icin dogru mesaj
    message = /izin|insufficient|403|scope/i.test(msg(err))
      ? "Gösterim/CTR izni yok — Ayarlar › YouTube'dan yeniden bağla (yt-analytics.readonly); bağlanınca rapor işi açılır, ilk rapor 24-48 saat içinde gelir"
      : "Gösterim/CTR raporları şu an alınamadı";
  }
  const rows = readReachRows(channelId);
  if (rows.length) return { rows, status: "reports" };
  if (jobExists) return { rows: [], status: "preparing", message: "Gösterim/CTR verisi hazırlanıyor (rapor işi açıldı; ilk rapor 24-48 saat içinde gelir)" };
  return { rows: [], status: "none", ...(message ? { message } : {}) };
}

function readReachRows(channelId: string): ReachRow[] {
  const dir = path.join(SNAP_DIR(channelId), "reach");
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".csv")).sort();
    return dedupeReach(files.flatMap((f) => parseReachCsv(fs.readFileSync(path.join(dir, f), "utf8"))));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- kayıt

const SNAP_DIR = (channelId: string) => path.join(APP_ROOT, "data", "takip", "analytics", channelId.replace(/[^a-zA-Z0-9._-]/g, "_"));

function writeSnapshot(result: ChannelAnalytics): void {
  try {
    const dir = SNAP_DIR(result.channelId);
    fs.mkdirSync(dir, { recursive: true });
    writeFileAtomic(path.join(dir, `${result.day}.json`), `${JSON.stringify(result, null, 1)}\n`);
  } catch (err) {
    console.error("[analytics] günlük kayıt yazılamadı:", msg(err));
  }
}

/** Kaydedilmiş en son anlık görüntü (izin yoksa/ağ hatasında gösterilebilir). */
export function readLatestSnapshot(channelId: string): ChannelAnalytics | null {
  try {
    const dir = SNAP_DIR(channelId);
    const files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    if (!files.length) return null;
    return JSON.parse(fs.readFileSync(path.join(dir, files[files.length - 1]), "utf8")) as ChannelAnalytics;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- toplama

const cache = new Map<string, { at: number; value: ChannelAnalytics }>();
const inflight = new Map<string, Promise<ChannelAnalytics>>();

async function compute(channelId: string): Promise<ChannelAnalytics> {
  // Izin listesine bakilmaz: youtube.readonly ile de Analytics v2 calisiyor (canli dogrulandi 28.10); once denenir, 403 gelirse "yeniden bagla".
  const info = youtubeAccountInfo(channelId);
  if (!info.connected) return emptyResult(channelId, "not-connected", "YouTube bağlı değil — kanal sayfasından bağla");

  const today = istanbulDay();
  try {
    // Analytics gosterim/CTR veriyor mu? Vermiyorsa Reporting API raporlari
    const probe = await ctrReport(channelId, windowRanges(today, 28).current);
    const apiOk = Boolean(probe?.length && (probe[0].impressions !== undefined || probe[0].videoThumbnailImpressions !== undefined));
    const reach: { rows: ReachRow[] | null; status: ReachStatus; message?: string } = apiOk ? { rows: null, status: "api" } : await syncReach(channelId, channelId);
    const windows: Record<string, WindowReport> = {};
    for (const d of WINDOW_DAYS) windows[String(d)] = await buildWindow(channelId, today, d, reach.rows);
    const dailyRows = await tryReport(channelId, {
      startDate: shiftDay(today, -27),
      endDate: today,
      metrics: "views,estimatedMinutesWatched,subscribersGained,subscribersLost",
      dimensions: "day",
      sort: "day",
    });
    const w28 = windows["28"];
    const result: ChannelAnalytics = {
      channelId,
      status: "ok",
      day: today,
      generatedAt: new Date().toISOString(),
      reachStatus: reach.status,
      ...(reach.message ? { reachMessage: reach.message } : {}),
      windows,
      daily: buildDaily(dailyRows ?? []),
      alerts: evaluateAlerts({ current: w28.metrics, topVideos: w28.topVideos, traffic: w28.traffic }),
    };
    writeSnapshot(result);
    return result;
  } catch (err) {
    const raw = msg(err);
    const s = analyticsStatusFromError(raw);
    return emptyResult(channelId, s.status, s.message, raw);
  }
}

/** Tek kanal (1 saat önbellek; `fresh` atlar; eş zamanlı istekler birleşir). Başarısız sonuç önbelleğe 10 dk girer. */
export async function getChannelAnalytics(channelId: string, opts: { fresh?: boolean } = {}): Promise<ChannelAnalytics> {
  const hit = cache.get(channelId);
  if (!opts.fresh && hit && Date.now() - hit.at < (hit.value.status === "ok" ? CACHE_MS : 10 * 60_000)) return hit.value;
  let p = inflight.get(channelId);
  if (!p) {
    p = compute(channelId)
      .then((v) => {
        cache.set(channelId, { at: Date.now(), value: v });
        return v;
      })
      .finally(() => inflight.delete(channelId));
    inflight.set(channelId, p);
  }
  return p;
}

export interface AnalyticsSummaryRow {
  channelId: string;
  name: string;
  status: AnalyticsStatus;
  message?: string;
  generatedAt: string | null;
  views7: number | null;
  views7Change: number | null;
  avgPercent7: number | null;
  alertCount: number;
}

/** Bütün kanalların kısa özeti (her kanal önbellekten ya da canlı). */
export async function analyticsSummary(opts: { fresh?: boolean } = {}): Promise<AnalyticsSummaryRow[]> {
  const store = await loadChannelStore();
  // 04.11: yalnız aktif kanallar, paralel (eskiden 7 kanal sırayla, ilk açılış >60 sn)
  return Promise.all(
    filterActiveChannels(store.channels).map(async (ch): Promise<AnalyticsSummaryRow> => {
      const a = await getChannelAnalytics(ch.id, opts);
      const w7 = a.windows["7"];
      return {
      channelId: ch.id,
      name: ch.name,
      status: a.status,
      ...(a.message ? { message: a.message } : {}),
      generatedAt: a.status === "ok" ? a.generatedAt : null,
      views7: w7?.metrics?.views ?? null,
      views7Change: w7?.comparison.views ?? null,
      avgPercent7: w7?.metrics?.avgPercent ?? null,
      alertCount: a.alerts.length,
      };
    })
  );
}

/** Arka plan (6 saatlik takip zamanlayıcısı): bütün kanallar, günlük anlık kayıt. Hata yutulur. */
export async function collectAnalyticsForAll(): Promise<void> {
  try {
    await analyticsSummary({ fresh: true });
  } catch (err) {
    console.error("[analytics] arka plan toplama hatası:", msg(err));
  }
}
