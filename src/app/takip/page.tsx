"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { api } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChannelAnalyticsSection } from "@/components/takip/channel-analytics";
import {
  formatCount as num,
  formatDelta,
  friendlyTrackError,
  splitChannelName,
  subscriberSeries,
  type ChannelDeltas,
  type ChannelTrack,
  type DaySnapshot,
  type DeltaSet,
} from "@/lib/tracking";

interface TrackingResponse {
  channels: ChannelTrack[];
  history: DaySnapshot[];
  deltas: Record<string, ChannelDeltas>;
  summary: { ytSubs: number; igFollowers: number; ytSubs7: number | null; ytViews7: number | null; igFollowers7: number | null };
  day: string;
  generatedAt: string;
}

const TONE: Record<string, string> = { up: "text-success", down: "text-danger", flat: "text-muted-2", none: "text-muted-2" };

function Delta({ value, suffix }: { value: number | null | undefined; suffix?: string }) {
  const d = formatDelta(value);
  return (
    <span className={cn("text-xs tabular-nums", TONE[d.tone])}>
      {d.text}
      {suffix && d.tone !== "none" ? ` ${suffix}` : ""}
    </span>
  );
}

const TH = "px-4 py-2.5 text-right text-xs font-medium text-muted whitespace-nowrap";
const TD = "px-4 py-2.5 text-right tabular-nums";

function SummaryTable({ data }: { data: TrackingResponse }) {
  let views = 0;
  let videos = 0;
  for (const c of data.channels) {
    if (c.youtube && !c.youtube.error) {
      views += c.youtube.views;
      videos += c.youtube.videos;
    }
  }
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface-2">
              <th className="px-4 py-2.5 text-left text-xs font-medium text-muted">Kanal</th>
              <th className={TH}>YouTube abone</th>
              <th className={TH}>7 gün</th>
              <th className={TH}>Toplam izlenme</th>
              <th className={TH}>Video</th>
              <th className={TH}>Instagram takipçi</th>
              <th className="px-4 py-2.5 text-left text-xs font-medium text-muted">Instagram</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.channels.map((c) => {
              const { base, lang } = splitChannelName(c.name);
              const yt = c.youtube && !c.youtube.error ? c.youtube : null;
              const ig = c.instagram && !c.instagram.error ? c.instagram : null;
              const d = data.deltas[c.channelId];
              return (
                <tr key={c.channelId}>
                  <td className="px-4 py-2.5 font-medium">
                    <Link href={`/takip?kanal=${c.channelId}`} scroll={false} className="hover:underline">
                      {base}
                    </Link>
                    {lang && <span className="ml-2 rounded bg-surface-3 px-1.5 py-0.5 text-[11px] font-normal text-muted">{lang}</span>}
                  </td>
                  <td className={TD}>{yt ? num(yt.subscribers) : "—"}</td>
                  <td className={TD}>
                    <Delta value={d?.ytSubs[7]} />
                  </td>
                  <td className={TD}>{yt ? num(yt.views) : "—"}</td>
                  <td className={TD}>{yt ? num(yt.videos) : "—"}</td>
                  <td className={TD}>{ig ? num(ig.followers) : "—"}</td>
                  <td className="px-4 py-2.5">
                    {!c.instagram ? (
                      <Badge>Bağlı değil</Badge>
                    ) : c.instagram.error ? (
                      <Badge variant="danger" title={c.instagram.error}>
                        Hata
                      </Badge>
                    ) : (
                      <Badge variant="success">Bağlı</Badge>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-border-strong bg-surface-2 font-semibold">
              <td className="px-4 py-2.5">Toplam</td>
              <td className={TD}>{num(data.summary.ytSubs)}</td>
              <td className={TD}>
                <Delta value={data.summary.ytSubs7} />
              </td>
              <td className={TD}>{num(views)}</td>
              <td className={TD}>{num(videos)}</td>
              <td className={TD}>{num(data.summary.igFollowers)}</td>
              <td className="px-4 py-2.5" />
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}

function Sparkline({ points }: { points: Array<{ day: string; value: number }> }) {
  const w = 200;
  const h = 32;
  const min = Math.min(...points.map((p) => p.value));
  const max = Math.max(...points.map((p) => p.value));
  const span = max - min || 1;
  const t0 = Date.parse(points[0].day);
  const tspan = Date.parse(points[points.length - 1].day) - t0 || 1;
  const d = points
    .map((p, i) => {
      const x = ((Date.parse(p.day) - t0) / tspan) * (w - 4) + 2;
      const y = h - 3 - ((p.value - min) / span) * (h - 6);
      return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-8 w-full max-w-[200px] text-primary" role="img" aria-label="28 günlük abone çizgisi">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function shortDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" }).format(d);
}

function Stat({ label, value, delta }: { label: string; value: string; delta?: DeltaSet }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-xl font-semibold tabular-nums leading-tight">{value}</div>
      {delta && delta[7] !== null && (
        <div className="mt-0.5">
          <Delta value={delta[7]} suffix="/ 7 gün" />
        </div>
      )}
    </div>
  );
}

function ListRow({ href, title, meta, value, unit }: { href?: string | null; title: string; meta: string; value: number | undefined; unit: string }) {
  return (
    <li className="flex items-baseline justify-between gap-3 py-1.5">
      <div className="min-w-0">
        {href ? (
          <a href={href} target="_blank" rel="noreferrer" title={title} className="block truncate hover:underline">
            {title}
          </a>
        ) : (
          <span className="block truncate" title={title}>
            {title}
          </span>
        )}
        <div className="text-xs text-muted-2">{meta}</div>
      </div>
      <div className="shrink-0 text-right tabular-nums">
        {value === undefined ? <span className="text-muted-2">—</span> : num(value)}
        <span className="ml-1 text-xs text-muted-2">{unit}</span>
      </div>
    </li>
  );
}

const POST_TYPE_TR: Record<string, string> = { REELS: "Reels", VIDEO: "Video", IMAGE: "Fotoğraf", CAROUSEL_ALBUM: "Albüm", STORY: "Hikâye" };

function Section({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-3">
      <h3 className="flex items-baseline gap-2 border-b border-border pb-2 text-sm font-semibold">
        {title}
        {sub && <span className="truncate text-xs font-normal text-muted">{sub}</span>}
      </h3>
      {children}
    </section>
  );
}

function Notice({ text, title, href }: { text: string; title?: string; href?: string }) {
  return (
    <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning" title={title}>
      {href ? (
        <Link href={href} className="hover:underline">
          {text}
        </Link>
      ) : (
        text
      )}
    </p>
  );
}

function ChannelCard({ c, deltas, history }: { c: ChannelTrack; deltas: ChannelDeltas | undefined; history: DaySnapshot[] }) {
  const yt = c.youtube;
  const ig = c.instagram;
  const { base, lang } = splitChannelName(c.name);
  const series = React.useMemo(() => subscriberSeries(history, c.channelId, 28), [history, c.channelId]);
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>
          <Link href={`/kanallar/${c.channelId}`} className="hover:underline">
            {base}
          </Link>
        </CardTitle>
        {lang && <Badge>{lang}</Badge>}
      </CardHeader>
      <CardContent className="space-y-6">
        <Section title="YouTube" sub={yt?.handle}>
          {!yt ? (
            <Notice text="YouTube bağlı değil — kanal sayfasından bağla" href={`/kanallar/${c.channelId}#youtube`} />
          ) : yt.error ? (
            <Notice text={friendlyTrackError("youtube", yt.error)} title={yt.error} href={`/kanallar/${c.channelId}#youtube`} />
          ) : (
            <>
              <div className="grid grid-cols-3 gap-4">
                <Stat label="Abone" value={num(yt.subscribers)} delta={deltas?.ytSubs} />
                <Stat label="Toplam izlenme" value={num(yt.views)} delta={deltas?.ytViews} />
                <Stat label="Video" value={num(yt.videos)} />
              </div>
              {series.length >= 7 && <Sparkline points={series} />}
              {yt.recent.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-muted">Son videolar</div>
                  <ul className="divide-y divide-border text-sm">
                    {yt.recent.slice(0, 5).map((v) => (
                      <ListRow
                        key={v.id}
                        href={`https://www.youtube.com/${v.isShort ? `shorts/${v.id}` : `watch?v=${v.id}`}`}
                        title={v.title || v.id}
                        meta={[v.isShort ? "Shorts" : "Video", shortDate(v.publishedAt), v.privacy === "private" ? "Gizli" : v.privacy === "unlisted" ? "Liste dışı" : ""].filter(Boolean).join(" · ")}
                        value={v.views}
                        unit="izlenme"
                      />
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </Section>

        <Section title="Instagram" sub={ig?.username ? `@${ig.username}` : undefined}>
          {!ig ? (
            <Notice text="Instagram bağlı değil — Ayarlar › Instagram·TikTok" href="/settings/sosyal" />
          ) : ig.error ? (
            <Notice text={friendlyTrackError("instagram", ig.error)} title={ig.error} href="/settings/sosyal" />
          ) : (
            <>
              <div className="grid grid-cols-3 gap-4">
                <Stat label="Takipçi" value={num(ig.followers)} delta={deltas?.igFollowers} />
                <Stat label="Gönderi" value={num(ig.mediaCount)} />
              </div>
              {ig.recent.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-muted">Son gönderiler</div>
                  <ul className="divide-y divide-border text-sm">
                    {ig.recent.slice(0, 5).map((p) => (
                      <ListRow
                        key={p.id}
                        href={p.permalink}
                        title={p.caption.split("\n")[0] || "(açıklamasız)"}
                        meta={[POST_TYPE_TR[p.type] ?? p.type, shortDate(p.timestamp), `${num(p.likes)} beğeni`, `${num(p.comments)} yorum`].filter(Boolean).join(" · ")}
                        value={p.views}
                        unit="izlenme"
                      />
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </Section>
      </CardContent>
    </Card>
  );
}

function ChannelTab({ c, data }: { c: ChannelTrack; data: TrackingResponse }) {
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="border-b border-border pb-2 text-base font-semibold">Güncel</h2>
        {c.youtube && !c.youtube.error ? (
          <ChannelAnalyticsSection channelId={c.channelId} />
        ) : (
          <Notice text="YouTube bağlı değil ya da sayılar alınamadı — kanal sayfasından bağla" href={`/kanallar/${c.channelId}#youtube`} />
        )}
      </section>
      <section className="space-y-3">
        <h2 className="border-b border-border pb-2 text-base font-semibold">Toplam</h2>
        <ChannelCard c={c} deltas={data.deltas[c.channelId]} history={data.history} />
      </section>
    </div>
  );
}

export default function TakipPage() {
  return (
    <React.Suspense fallback={null}>
      <TakipInner />
    </React.Suspense>
  );
}

function TakipInner() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const kanalParam = search.get("kanal");
  const [data, setData] = React.useState<TrackingResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async (fresh: boolean) => {
    setLoading(true);
    setError(null);
    try {
      setData(await api<TrackingResponse>(`/api/tracking${fresh ? "?fresh=1" : ""}`, { silent: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sayılar alınamadı");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load(false);
  }, [load]);

  const time = data
    ? new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }).format(new Date(data.generatedAt))
    : null;

  return (
    <div>
      <PageHeader
        title="Takip"
        actions={
          <div className="flex items-center gap-3">
            {time && <span className="text-xs text-muted">Son güncelleme: {time}</span>}
            <Button variant="outline" onClick={() => void load(true)} disabled={loading}>
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              Yenile
            </Button>
          </div>
        }
      />

      {error && <p className="mb-4 text-sm text-danger">{error}</p>}
      {!data && loading && <p className="text-sm text-muted">Sayılar alınıyor…</p>}

      {data &&
        (data.channels.length === 0 ? (
          <p className="text-sm text-muted">Henüz kanal yok. Önce Kanallar sayfasından bir kanal ekle.</p>
        ) : (
          <Tabs
            value={data.channels.some((c) => c.channelId === kanalParam) ? (kanalParam as string) : "genel"}
            onValueChange={(v) => router.replace(v === "genel" ? pathname : `${pathname}?kanal=${encodeURIComponent(v)}`, { scroll: false })}
          >
            <div className="overflow-x-auto">
              <TabsList>
                <TabsTrigger value="genel">Genel</TabsTrigger>
                {data.channels.map((c) => {
                  const { base, lang } = splitChannelName(c.name);
                  return (
                    <TabsTrigger key={c.channelId} value={c.channelId}>
                      {base}
                      {lang && <span className="text-[11px] text-muted-2">{lang}</span>}
                    </TabsTrigger>
                  );
                })}
              </TabsList>
            </div>
            <TabsContent value="genel" className="space-y-6">
              <SummaryTable data={data} />
              {data.summary.ytSubs7 === null && (
                <p className="text-xs text-muted">Farklar kayıt biriktikçe görünür; 7 günlük karşılaştırma ilk haftanın sonunda açılır.</p>
              )}
              <div className="grid gap-4 xl:grid-cols-2">
                {data.channels.map((c) => (
                  <ChannelCard key={c.channelId} c={c} deltas={data.deltas[c.channelId]} history={data.history} />
                ))}
              </div>
            </TabsContent>
            {data.channels.map((c) => (
              <TabsContent key={c.channelId} value={c.channelId}>
                <ChannelTab c={c} data={data} />
              </TabsContent>
            ))}
          </Tabs>
        ))}
    </div>
  );
}
