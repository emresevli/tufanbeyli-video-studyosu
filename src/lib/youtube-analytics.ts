/**
 * YouTube Analytics saf kuralları (28.10.2026): izin tespiti, rapor ayrıştırma, dönem aralıkları, karşılaştırma, uyarı eşikleri.
 * Ağ ve dosya işi yok; sunucu tarafı `src/server/services/youtube-analytics.ts`.
 */

export const YOUTUBE_ANALYTICS_SCOPE = "https://www.googleapis.com/auth/yt-analytics.readonly";
/** Parasal olmayan raporları da kapsayan geniş kapsam: verilmişse yeterli sayılır. */
const ANALYTICS_SCOPES = [YOUTUBE_ANALYTICS_SCOPE];

/** Verilen izinler Analytics okumaya yetiyor mu. null: bilinmiyor (eski bağlantı, izin listesi yok). */
export function hasAnalyticsScope(scope: string | null | undefined): boolean | null {
  if (!scope) return null;
  const granted = scope.split(/\s+/);
  return ANALYTICS_SCOPES.some((s) => granted.includes(s));
}

export const WINDOW_DAYS = [2, 7, 28, 90] as const;
export type WindowDays = (typeof WINDOW_DAYS)[number];

export const SHORT_MAX_SECONDS = 180;
export const CTR_MIN_IMPRESSIONS = 1000;
export const CTR_LOW = 0.03;
export const LONG_AVG_PERCENT_LOW = 30;
export const SHORTS_AVG_PERCENT_LOW = 60;
export const TRAFFIC_SHIFT_POINTS = 10;

// ---------------------------------------------------------------- tarih

function dayNumber(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
}

export function shiftDay(day: string, n: number): string {
  return new Date((dayNumber(day) + n) * 86_400_000).toISOString().slice(0, 10);
}

export interface DateRange {
  start: string;
  end: string;
}

/** `days` günlük pencere (bugün dahil) ve aynı uzunlukta hemen önceki dönem. */
export function windowRanges(today: string, days: number): { current: DateRange; previous: DateRange } {
  const current = { start: shiftDay(today, -(days - 1)), end: today };
  const previous = { start: shiftDay(today, -(2 * days - 1)), end: shiftDay(today, -days) };
  return { current, previous };
}

// ---------------------------------------------------------------- rapor ayrıştırma

export interface AnalyticsReport {
  columnHeaders?: Array<{ name?: string }>;
  rows?: Array<Array<string | number>>;
}

export type ReportRow = Record<string, string | number>;

/** columnHeaders + rows → satır nesneleri. Bozuk/boş gövde → []. */
export function parseReportRows(report: AnalyticsReport | null | undefined): ReportRow[] {
  const heads = (report?.columnHeaders ?? []).map((h) => h?.name ?? "");
  if (!heads.length || !Array.isArray(report?.rows)) return [];
  return report.rows.map((r) => {
    const o: ReportRow = {};
    heads.forEach((h, i) => {
      if (h && r[i] !== undefined && r[i] !== null) o[h] = r[i];
    });
    return o;
  });
}

function numOrNull(v: string | number | undefined): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Oran: bazı metrikler 0-1, bazıları yüzde (0-100) döner; 1'den büyükse yüzde sayılıp 0-1'e çevrilir. */
export function normalizeRate(v: number | null): number | null {
  if (v === null) return null;
  return v > 1 ? v / 100 : v;
}

export interface Metrics {
  views: number;
  minutes: number;
  /** saniye */
  avgDuration: number | null;
  /** 0-100 */
  avgPercent: number | null;
  subsGained: number;
  subsLost: number;
  likes: number;
  comments: number;
  shares: number;
  impressions: number | null;
  /** 0-1 */
  ctr: number | null;
}

export const EMPTY_METRICS: Metrics = {
  views: 0,
  minutes: 0,
  avgDuration: null,
  avgPercent: null,
  subsGained: 0,
  subsLost: 0,
  likes: 0,
  comments: 0,
  shares: 0,
  impressions: null,
  ctr: null,
};

/** Toplam (boyutsuz) rapor satırından ölçümler. Satır yoksa null (= henüz veri yok). */
export function metricsFromRow(row: ReportRow | undefined, extra?: ReportRow | undefined): Metrics | null {
  if (!row) return null;
  const imp = extra ? numOrNull(extra.impressions ?? extra.videoThumbnailImpressions) : null;
  const ctr = extra ? normalizeRate(numOrNull(extra.impressionsClickThroughRate ?? extra.videoThumbnailImpressionsClickRate)) : null;
  return {
    views: numOrNull(row.views) ?? 0,
    minutes: numOrNull(row.estimatedMinutesWatched) ?? 0,
    avgDuration: numOrNull(row.averageViewDuration),
    avgPercent: numOrNull(row.averageViewPercentage),
    subsGained: numOrNull(row.subscribersGained) ?? 0,
    subsLost: numOrNull(row.subscribersLost) ?? 0,
    likes: numOrNull(row.likes) ?? 0,
    comments: numOrNull(row.comments) ?? 0,
    shares: numOrNull(row.shares) ?? 0,
    impressions: imp,
    ctr,
  };
}

// ---------------------------------------------------------------- karşılaştırma

/** Yüzde fark (cur-prev)/prev*100; önceki 0/yok ise null (bölünemez). */
export function percentChange(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur === null || cur === undefined || prev === null || prev === undefined) return null;
  if (prev === 0) return cur === 0 ? 0 : null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

export interface MetricComparison {
  views: number | null;
  minutes: number | null;
  avgPercent: number | null;
  subsNet: number | null;
  impressions: number | null;
  /** CTR için puan farkı (yüzde puanı), yüzde değil */
  ctrPoints: number | null;
}

export function subsNet(m: Metrics | null): number | null {
  return m ? m.subsGained - m.subsLost : null;
}

export function compareMetrics(cur: Metrics | null, prev: Metrics | null): MetricComparison {
  return {
    views: percentChange(cur?.views, prev?.views),
    minutes: percentChange(cur?.minutes, prev?.minutes),
    avgPercent: percentChange(cur?.avgPercent, prev?.avgPercent),
    subsNet: percentChange(subsNet(cur), subsNet(prev)),
    impressions: percentChange(cur?.impressions, prev?.impressions),
    ctrPoints: cur?.ctr != null && prev?.ctr != null ? (cur.ctr - prev.ctr) * 100 : null,
  };
}

// ---------------------------------------------------------------- kırılımlar

export interface TrafficRow {
  type: string;
  views: number;
  /** 0-100 */
  share: number;
  prevViews: number | null;
  prevShare: number | null;
}

const TRAFFIC_TR: Record<string, string> = {
  YT_SEARCH: "YouTube araması",
  SUGGESTED_VIDEO: "Önerilen videolar",
  BROWSE: "Ana sayfa / göz atma",
  SHORTS: "Shorts akışı",
  EXT_URL: "Dış bağlantılar",
  NOTIFICATION: "Bildirimler",
  PLAYLIST: "Oynatma listeleri",
  YT_CHANNEL: "Kanal sayfası",
  YT_OTHER_PAGE: "Diğer YouTube sayfaları",
  END_SCREEN: "Bitiş ekranı",
  NO_LINK_EMBEDDED: "Gömülü oynatıcı",
  NO_LINK_OTHER: "Doğrudan / bilinmeyen",
  RELATED_VIDEO: "İlgili videolar",
  SUBSCRIBER: "Abone akışı",
  LIVE_REDIRECT: "Canlı yönlendirme",
  CAMPAIGN_CARD: "Kartlar",
  ADVERTISING: "Reklam",
  HASHTAGS: "Etiketler",
  SOUND_PAGE: "Ses sayfası",
};

export function trafficLabel(type: string): string {
  return TRAFFIC_TR[type] ?? type.replace(/_/g, " ").toLowerCase();
}

/** Trafik kaynağı satırları (izlenmeye göre azalan) + önceki dönemle pay karşılaştırması. */
export function buildTraffic(cur: ReportRow[], prev: ReportRow[], limit = 8): TrafficRow[] {
  const total = (rows: ReportRow[]) => rows.reduce((s, r) => s + (numOrNull(r.views) ?? 0), 0);
  const curTotal = total(cur);
  const prevTotal = total(prev);
  const prevByType = new Map(prev.map((r) => [String(r.insightTrafficSourceType ?? ""), numOrNull(r.views) ?? 0]));
  return cur
    .map((r) => {
      const type = String(r.insightTrafficSourceType ?? "");
      const views = numOrNull(r.views) ?? 0;
      const pv = prevByType.has(type) ? (prevByType.get(type) as number) : null;
      return {
        type,
        views,
        share: curTotal ? (views / curTotal) * 100 : 0,
        prevViews: pv,
        prevShare: pv !== null && prevTotal ? (pv / prevTotal) * 100 : null,
      };
    })
    .filter((r) => r.type)
    .sort((a, b) => b.views - a.views)
    .slice(0, limit);
}

export interface ContentSplit {
  kind: "shorts" | "long" | "live" | "other";
  views: number;
  minutes: number;
  /** 0-100 */
  share: number;
}

const CONTENT_KIND: Record<string, ContentSplit["kind"]> = {
  SHORTS: "shorts",
  VIDEO_ON_DEMAND: "long",
  LIVE_STREAM: "live",
};

/** creatorContentType satırlarından Shorts / uzun / canlı ayrımı. */
export function buildContentSplit(rows: ReportRow[]): ContentSplit[] {
  const acc = new Map<ContentSplit["kind"], { views: number; minutes: number }>();
  for (const r of rows) {
    const kind = CONTENT_KIND[String(r.creatorContentType ?? "")] ?? "other";
    const cur = acc.get(kind) ?? { views: 0, minutes: 0 };
    cur.views += numOrNull(r.views) ?? 0;
    cur.minutes += numOrNull(r.estimatedMinutesWatched) ?? 0;
    acc.set(kind, cur);
  }
  const total = [...acc.values()].reduce((s, v) => s + v.views, 0);
  return [...acc.entries()]
    .map(([kind, v]) => ({ kind, views: v.views, minutes: v.minutes, share: total ? (v.views / total) * 100 : 0 }))
    .sort((a, b) => b.views - a.views);
}

export interface VideoMeta {
  title: string;
  /** saniye; bilinmiyorsa null */
  durationSec: number | null;
}

export interface TopVideo {
  id: string;
  title: string;
  isShort: boolean | null;
  views: number;
  avgPercent: number | null;
  impressions: number | null;
  ctr: number | null;
}

/**
 * Video boyutlu rapor satırlarından en iyi videolar. `metaOf` başlık + süre verir;
 * Shorts ayrımı süreden (≤180 sn), süre yoksa null.
 */
export function buildTopVideos(rows: ReportRow[], ctrRows: ReportRow[], metaOf: (id: string) => VideoMeta | undefined, limit = 10): TopVideo[] {
  const ctrById = new Map(ctrRows.map((r) => [String(r.video ?? ""), r]));
  return rows
    .map((r) => {
      const id = String(r.video ?? "");
      const meta = metaOf(id);
      const c = ctrById.get(id);
      return {
        id,
        title: meta?.title || id,
        isShort: meta?.durationSec == null ? null : meta.durationSec <= SHORT_MAX_SECONDS,
        views: numOrNull(r.views) ?? 0,
        avgPercent: numOrNull(r.averageViewPercentage),
        impressions: c ? numOrNull(c.impressions ?? c.videoThumbnailImpressions) : null,
        ctr: c ? normalizeRate(numOrNull(c.impressionsClickThroughRate ?? c.videoThumbnailImpressionsClickRate)) : null,
      };
    })
    .filter((v) => v.id)
    .sort((a, b) => b.views - a.views)
    .slice(0, limit);
}

/** Süre tabanlı yedek ayrım (creatorContentType desteklenmezse): video satırlarından Shorts/uzun toplamı. */
export function splitFromVideos(rows: ReportRow[], metaOf: (id: string) => VideoMeta | undefined): ContentSplit[] {
  const acc = { shorts: { views: 0, minutes: 0 }, long: { views: 0, minutes: 0 } };
  for (const r of rows) {
    const d = metaOf(String(r.video ?? ""))?.durationSec;
    if (d == null) continue;
    const t = d <= SHORT_MAX_SECONDS ? acc.shorts : acc.long;
    t.views += numOrNull(r.views) ?? 0;
    t.minutes += numOrNull(r.estimatedMinutesWatched) ?? 0;
  }
  const total = acc.shorts.views + acc.long.views;
  return (["shorts", "long"] as const)
    .map((kind) => ({ kind, views: acc[kind].views, minutes: acc[kind].minutes, share: total ? (acc[kind].views / total) * 100 : 0 }))
    .filter((s) => s.views > 0)
    .sort((a, b) => b.views - a.views);
}

export interface DailyPoint {
  day: string;
  views: number;
  minutes: number;
  subsNet: number;
}

export function buildDaily(rows: ReportRow[]): DailyPoint[] {
  return rows
    .map((r) => ({
      day: String(r.day ?? ""),
      views: numOrNull(r.views) ?? 0,
      minutes: numOrNull(r.estimatedMinutesWatched) ?? 0,
      subsNet: (numOrNull(r.subscribersGained) ?? 0) - (numOrNull(r.subscribersLost) ?? 0),
    }))
    .filter((p) => p.day)
    .sort((a, b) => a.day.localeCompare(b.day));
}

// ---------------------------------------------------------------- uyarılar

export type AlertKind = "ctr" | "long-retention" | "shorts-retention" | "subs-loss" | "traffic-shift";

export interface AnalyticsAlert {
  kind: AlertKind;
  text: string;
  videoId?: string;
}

export interface AlertInput {
  current: Metrics | null;
  topVideos: TopVideo[];
  traffic: TrafficRow[];
}

function pct(v: number): string {
  return `%${v.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
}

function shortTitle(t: string): string {
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}

/** Eşikler: CTR < %3 (≥1.000 gösterim), uzun video ort. izlenme < %30, Shorts < %60, abone kaybı, trafik payı ≥10 puan kayması. */
export function evaluateAlerts(input: AlertInput): AnalyticsAlert[] {
  const out: AnalyticsAlert[] = [];
  for (const v of input.topVideos) {
    if (v.ctr !== null && v.impressions !== null && v.impressions >= CTR_MIN_IMPRESSIONS && v.ctr < CTR_LOW) {
      out.push({ kind: "ctr", videoId: v.id, text: `Düşük tıklama oranı ${pct(v.ctr * 100)} (${v.impressions.toLocaleString("tr-TR")} gösterim): ${shortTitle(v.title)} — kapak/başlık değişsin` });
    }
    if (v.isShort === false && v.avgPercent !== null && v.views >= 50 && v.avgPercent < LONG_AVG_PERCENT_LOW) {
      out.push({ kind: "long-retention", videoId: v.id, text: `Uzun videoda ortalama izlenme ${pct(v.avgPercent)}: ${shortTitle(v.title)} — açılış/tempo gözden geçirilsin` });
    }
    if (v.isShort === true && v.avgPercent !== null && v.views >= 100 && v.avgPercent < SHORTS_AVG_PERCENT_LOW) {
      out.push({ kind: "shorts-retention", videoId: v.id, text: `Shorts'ta ortalama izlenme ${pct(v.avgPercent)}: ${shortTitle(v.title)} — ilk saniyeler ve süre kısalsın` });
    }
  }
  const m = input.current;
  if (m) {
    const net = m.subsGained - m.subsLost;
    if (net < 0) out.push({ kind: "subs-loss", text: `Abone net ${net} (kazanılan ${m.subsGained}, kaybedilen ${m.subsLost})` });
    else if (m.subsLost >= 3 && m.subsLost * 3 >= m.subsGained) out.push({ kind: "subs-loss", text: `Abone kaybı yüksek: ${m.subsLost} kayıp, ${m.subsGained} kazanım` });
  }
  for (const t of input.traffic) {
    if (t.prevShare === null) continue;
    const diff = t.share - t.prevShare;
    if (Math.abs(diff) >= TRAFFIC_SHIFT_POINTS) {
      out.push({ kind: "traffic-shift", text: `Trafik kaynağı değişti: ${trafficLabel(t.type)} payı ${pct(t.prevShare)} → ${pct(t.share)}` });
    }
  }
  return out;
}

// ---------------------------------------------------------------- hata metni

/** Analytics hatasını kısa Türkçe duruma çevirir. */
export function analyticsStatusFromError(raw: string): { status: "no-scope" | "error"; message: string } {
  const r = raw.toLowerCase();
  if (/insufficient|scope|forbidden|403|permission|izin/.test(r)) {
    return { status: "no-scope", message: "Analytics izni yok — Ayarlar › YouTube'dan yeniden bağla" };
  }
  if (/401|oturum|invalid_grant|token/.test(r)) return { status: "error", message: "YouTube oturumu geçersiz — yeniden bağla" };
  if (/quota|kota/.test(r)) return { status: "error", message: "Günlük YouTube kotası doldu — yarın yeniden denenecek" };
  return { status: "error", message: "Analytics alınamadı" };
}

/** Analytics'in henüz veri vermediği (ör. çok yeni dönem) durum: satır yok ya da hepsi sıfır. */
export function isEmptyMetrics(m: Metrics | null): boolean {
  return !m || (m.views === 0 && m.minutes === 0 && m.subsGained === 0 && m.subsLost === 0);
}

// ---------------------------------------------------------------- Reporting API: channel_reach_basic_a1 (gösterim + CTR)

/** Gelir/RPM ileride; kanal para kazanmıyorsa gelir alanları boş kalır (hata değil). */
export const YOUTUBE_ANALYTICS_MONETARY_SCOPE = "https://www.googleapis.com/auth/yt-analytics-monetary.readonly";
export const REACH_REPORT_TYPE = "channel_reach_basic_a1";

/** Basit CSV ayrıştırıcı (çift tırnak ve "" kaçışı destekli). Boş satırlar atlanır. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((x) => x !== "")) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== "")) out.push(row);
  return out;
}

export interface ReachRow {
  day: string;
  videoId: string;
  source: string;
  impressions: number;
  /** 0-1 */
  ctr: number;
}

/** "20261028" ya da "2026-10-28" → "2026-10-28"; tanınmazsa "". */
function normDay(v: string): string {
  const s = v.trim();
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

/** channel_reach_basic_a1 CSV'si → satırlar (başlık adına göre; sütun sırası önemsiz). */
export function parseReachCsv(csv: string): ReachRow[] {
  const rows = parseCsv(csv);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (n: string) => head.indexOf(n);
  const iDay = col("date");
  const iVid = col("video_id");
  const iImp = col("video_thumbnail_impressions");
  const iCtr = col("video_thumbnail_impressions_ctr");
  const iSrc = col("traffic_source_type");
  if (iDay < 0 || iImp < 0) return [];
  const out: ReachRow[] = [];
  for (const r of rows.slice(1)) {
    const day = normDay(r[iDay] ?? "");
    const imp = Number(r[iImp]);
    if (!day || !Number.isFinite(imp)) continue;
    const ctrRaw = iCtr >= 0 && r[iCtr] !== "" ? Number(r[iCtr]) : NaN;
    out.push({
      day,
      videoId: iVid >= 0 ? (r[iVid] ?? "").trim() : "",
      source: iSrc >= 0 ? (r[iSrc] ?? "").trim() : "",
      impressions: imp,
      ctr: Number.isFinite(ctrRaw) ? (normalizeRate(ctrRaw) ?? 0) : 0,
    });
  }
  return out;
}

/** Aynı gün+video+kaynak birden çok raporda varsa sonuncusu geçerli (rapor yeniden üretilmiş olabilir). */
export function dedupeReach(rows: ReachRow[]): ReachRow[] {
  const m = new Map<string, ReachRow>();
  for (const r of rows) m.set(`${r.day}|${r.videoId}|${r.source}`, r);
  return [...m.values()];
}

export interface ReachTotal {
  impressions: number;
  /** 0-1, gösterim ağırlıklı */
  ctr: number | null;
}

function totalOf(rows: ReachRow[]): ReachTotal {
  const imp = rows.reduce((s, r) => s + r.impressions, 0);
  const clicks = rows.reduce((s, r) => s + r.impressions * r.ctr, 0);
  return { impressions: imp, ctr: imp > 0 ? clicks / imp : null };
}

/** Aralıktaki (uç dahil) kanal toplamı; aralıkta veri yoksa null. */
export function reachTotals(rows: ReachRow[], range: DateRange): ReachTotal | null {
  const inRange = rows.filter((r) => r.day >= range.start && r.day <= range.end);
  return inRange.length ? totalOf(inRange) : null;
}

/** Aralıktaki video başına gösterim + CTR. */
export function reachByVideo(rows: ReachRow[], range: DateRange): Map<string, ReachTotal> {
  const groups = new Map<string, ReachRow[]>();
  for (const r of rows) {
    if (!r.videoId || r.day < range.start || r.day > range.end) continue;
    const g = groups.get(r.videoId) ?? [];
    g.push(r);
    groups.set(r.videoId, g);
  }
  return new Map([...groups.entries()].map(([id, g]) => [id, totalOf(g)]));
}

/** Reach durumu: api (Analytics verdi) | reports (Reporting API raporları var) | preparing (iş açık, rapor henüz yok) | none (alınamadı). */
export type ReachStatus = "api" | "reports" | "preparing" | "none";
