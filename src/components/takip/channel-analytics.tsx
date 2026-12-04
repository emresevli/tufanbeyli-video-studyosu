"use client";

import * as React from "react";
import Link from "next/link";
import { api } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { formatCount as num } from "@/lib/tracking";
import { WINDOW_DAYS, subsNet, trafficLabel, type ContentSplit, type DailyPoint, type Metrics, type TopVideo, type TrafficRow } from "@/lib/youtube-analytics";

/** Sunucu yanıtı (src/server/services/youtube-analytics.ts ChannelAnalytics ile aynı biçim). */
interface WindowData {
  days: number;
  metrics: Metrics | null;
  previousMetrics: Metrics | null;
  comparison: { views: number | null; minutes: number | null; avgPercent: number | null; subsNet: number | null; impressions: number | null; ctrPoints: number | null };
  empty: boolean;
  ctrSupported: boolean;
  contentSplit: ContentSplit[];
  contentSplitSource: "api" | "duration" | "none";
  topVideos: TopVideo[];
  traffic: TrafficRow[];
}
export interface AnalyticsData {
  channelId: string;
  status: "ok" | "no-scope" | "not-connected" | "error";
  message?: string;
  detail?: string;
  generatedAt: string;
  reachStatus?: "api" | "reports" | "preparing" | "none";
  reachMessage?: string;
  windows: Record<string, WindowData>;
  daily: DailyPoint[];
  alerts: Array<{ kind: string; text: string }>;
}

const WINDOW_LABEL: Record<number, string> = { 2: "2 gün", 7: "7 gün", 28: "28 gün", 90: "90 gün" };
const KIND_LABEL: Record<string, string> = { shorts: "Shorts", long: "Uzun video", live: "Canlı", other: "Diğer" };

function pctText(v: number | null | undefined, digits = 1): string {
  return v == null ? "—" : `%${v.toLocaleString("tr-TR", { maximumFractionDigits: digits })}`;
}

function Change({ value, points }: { value: number | null | undefined; points?: boolean }) {
  if (value == null) return <span className="text-xs text-muted-2">önceki dönem yok</span>;
  const tone = Math.abs(value) < 0.05 ? "text-muted-2" : value > 0 ? "text-success" : "text-danger";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  const body = points
    ? `${sign}${Math.abs(value).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} puan`
    : `${sign}%${Math.abs(value).toLocaleString("tr-TR", { maximumFractionDigits: 0 })}`;
  return (
    <span className={cn("text-xs tabular-nums", tone)}>
      {body} <span className="text-muted-2">önceki döneme göre</span>
    </span>
  );
}

function Kpi({ label, value, change, points }: { label: string; value: string; change: number | null | undefined; points?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-xl font-semibold tabular-nums leading-tight">{value}</div>
      <div className="mt-0.5">
        <Change value={change} points={points} />
      </div>
    </div>
  );
}

function DailyChart({ points }: { points: DailyPoint[] }) {
  if (points.length < 2) return <p className="text-xs text-muted">Günlük çizgi için yeterli veri yok.</p>;
  const w = 640;
  const h = 120;
  const padL = 36;
  const padB = 18;
  const max = Math.max(...points.map((p) => p.views), 1);
  const x = (i: number) => padL + (i / (points.length - 1)) * (w - padL - 4);
  const y = (v: number) => 6 + (1 - v / max) * (h - padB - 10);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.views).toFixed(1)}`).join(" ");
  const first = points[0].day.slice(5).replace("-", ".");
  const last = points[points.length - 1].day.slice(5).replace("-", ".");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-32 w-full text-primary" role="img" aria-label="Son 28 günün günlük izlenmesi">
      <line x1={padL} x2={w - 4} y1={y(0)} y2={y(0)} className="stroke-border" strokeWidth="1" />
      <line x1={padL} x2={w - 4} y1={y(max)} y2={y(max)} className="stroke-border" strokeWidth="1" strokeDasharray="3 3" />
      <text x={padL - 6} y={y(max) + 3} textAnchor="end" className="fill-muted text-[10px] tabular-nums">
        {num(max)}
      </text>
      <text x={padL - 6} y={y(0) + 3} textAnchor="end" className="fill-muted text-[10px] tabular-nums">
        0
      </text>
      <text x={padL} y={h - 3} className="fill-muted text-[10px]">
        {first}
      </text>
      <text x={w - 4} y={h - 3} textAnchor="end" className="fill-muted text-[10px]">
        {last}
      </text>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const TH = "px-3 py-2 text-right text-xs font-medium text-muted whitespace-nowrap";
const TD = "px-3 py-2 text-right tabular-nums";

function TopVideos({ videos, ctrSupported }: { videos: TopVideo[]; ctrSupported: boolean }) {
  if (!videos.length) return <p className="px-3 py-3 text-sm text-muted">Bu dönemde video verisi yok.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="border-b border-border bg-surface-2">
            <th className="px-3 py-2 text-left text-xs font-medium text-muted">Video</th>
            <th className="px-3 py-2 text-left text-xs font-medium text-muted">Tür</th>
            <th className={TH}>İzlenme</th>
            <th className={TH}>Ort. izlenme</th>
            {ctrSupported && <th className={TH}>Tıklama oranı</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {videos.map((v) => (
            <tr key={v.id}>
              <td className="max-w-[280px] px-3 py-2">
                <a href={`https://www.youtube.com/${v.isShort ? `shorts/${v.id}` : `watch?v=${v.id}`}`} target="_blank" rel="noreferrer" title={v.title} className="block truncate hover:underline">
                  {v.title}
                </a>
              </td>
              <td className="px-3 py-2 text-muted">{v.isShort === null ? "—" : v.isShort ? "Shorts" : "Video"}</td>
              <td className={TD}>{num(v.views)}</td>
              <td className={TD}>{pctText(v.avgPercent)}</td>
              {ctrSupported && <td className={TD}>{v.ctr == null ? "—" : pctText(v.ctr * 100)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChannelAnalyticsSection({ channelId }: { channelId: string }) {
  const [data, setData] = React.useState<AnalyticsData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [days, setDays] = React.useState<number>(7);

  React.useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setData(null);
    api<AnalyticsData>(`/api/tracking/analytics?channel=${encodeURIComponent(channelId)}`, { silent: true })
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Analytics alınamadı"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [channelId]);

  if (loading && !data) return <p className="text-sm text-muted">Analytics alınıyor…</p>;
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!data) return null;

  if (data.status !== "ok") {
    return (
      <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning" title={data.detail}>
        <Link href={`/kanallar/${channelId}#youtube`} className="hover:underline">
          {data.message ?? "Analytics alınamadı"}
        </Link>
      </p>
    );
  }

  const w = data.windows[String(days)];
  const m = w?.metrics ?? null;
  const cmp = w?.comparison;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex gap-1 rounded-[10px] bg-surface-3 p-1" role="tablist" aria-label="Dönem">
          {WINDOW_DAYS.map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={days === d}
              onClick={() => setDays(d)}
              className={cn(
                "cursor-pointer rounded-[7px] px-3 py-1 text-[13px] font-medium",
                days === d ? "bg-surface text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-foreground"
              )}
            >
              {WINDOW_LABEL[d]}
            </button>
          ))}
        </div>
        {days === 2 && <span className="text-xs text-muted">Analytics 48 saate kadar gecikebilir.</span>}
      </div>

      {data.alerts.length > 0 && (
        <ul className="space-y-1 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          {data.alerts.map((a, i) => (
            <li key={i}>{a.text}</li>
          ))}
        </ul>
      )}

      {!m || w.empty ? (
        <p className="text-sm text-muted">Bu dönem için henüz veri yok. Analytics yeni günleri 1-2 gün gecikmeyle verir.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
            <Kpi label="İzlenme" value={num(m.views)} change={cmp?.views} />
            <Kpi label="İzlenme süresi (saat)" value={num(Math.round(m.minutes / 60))} change={cmp?.minutes} />
            <Kpi label="Ort. izlenme yüzdesi" value={pctText(m.avgPercent)} change={cmp?.avgPercent} />
            <Kpi label="Abone (net)" value={`${(subsNet(m) ?? 0) > 0 ? "+" : ""}${num(subsNet(m) ?? 0)}`} change={cmp?.subsNet} />
            {w.ctrSupported && m.impressions != null && <Kpi label="Gösterim" value={num(m.impressions)} change={cmp?.impressions} />}
            {w.ctrSupported && m.ctr != null && <Kpi label="Tıklama oranı" value={pctText(m.ctr * 100)} change={cmp?.ctrPoints} points />}
          </div>
          {!(w.ctrSupported && m.ctr != null) && <p className="text-xs text-muted">{data.reachMessage ?? "Gösterim ve tıklama oranı API'den alınamadı; Studio › Analytics'te görünür."}</p>}
        </>
      )}

      <div>
        <div className="mb-1 text-xs font-medium text-muted">Günlük izlenme · son 28 gün</div>
        <DailyChart points={data.daily} />
      </div>

      {w && w.contentSplit.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-medium text-muted">Shorts / uzun video{w.contentSplitSource === "duration" ? " (süreden hesaplandı)" : ""}</div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-3">
            {w.contentSplit.map((s, i) => (
              <div key={s.kind} className={i === 0 ? "bg-primary" : i === 1 ? "bg-primary/50" : "bg-primary/25"} style={{ width: `${s.share}%` }} title={`${KIND_LABEL[s.kind]} ${pctText(s.share, 0)}`} />
            ))}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {w.contentSplit.map((s) => (
              <li key={s.kind} className="tabular-nums">
                {KIND_LABEL[s.kind]}{" "}
                <span className="text-muted">
                  {num(s.views)} izlenme · {pctText(s.share, 0)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {w && (
        <div>
          <div className="mb-1 text-xs font-medium text-muted">En iyi videolar · {WINDOW_LABEL[days]}</div>
          <Card className="overflow-hidden">
            <TopVideos videos={w.topVideos} ctrSupported={w.ctrSupported && w.topVideos.some((v) => v.ctr != null)} />
          </Card>
        </div>
      )}

      {w && w.traffic.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-medium text-muted">Trafik kaynakları · {WINDOW_LABEL[days]}</div>
          <ul className="divide-y divide-border text-sm">
            {w.traffic.slice(0, 6).map((t) => (
              <li key={t.type} className="flex items-baseline justify-between gap-3 py-1.5">
                <span className="truncate">{trafficLabel(t.type)}</span>
                <span className="shrink-0 tabular-nums">
                  {num(t.views)} <span className="text-xs text-muted-2">{pctText(t.share, 0)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-2">
        Güncelleme: {new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }).format(new Date(data.generatedAt))}
      </p>
    </div>
  );
}
