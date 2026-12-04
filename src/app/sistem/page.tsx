"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  Cpu,
  Gauge,
  HardDrive,
  ListChecks,
  MemoryStick,
  RefreshCw,
  RotateCcw,
  Play,
  Server,
  XCircle,
  Zap,
} from "lucide-react";
import { api, postJson } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared";
import { useCurrentUser } from "@/components/current-user";
import type { CompatRow, GpuProcess, GpuSample, Level, OptimizationTip, SeedVcJob } from "@/lib/system-monitor";

// ---------------------------------------------------------------------------------------------
// Tipler (sunucu yanitlari)
// ---------------------------------------------------------------------------------------------

interface LiveSnapshot {
  at: number;
  platform: string;
  hostname: string;
  cpu: { model: string; threads: number; physicalCores: number | null; percent: number | null };
  ram: { totalBytes: number; usedBytes: number };
  gpu: GpuSample[] | null;
  gpuProcesses: { list: GpuProcess[] | null; at: number; source: string | null } | null;
}

interface RestartState {
  phase: "stopping" | "waiting" | "starting" | "done" | "failed";
  message: string;
  startedAt: number;
  finishedAt?: number;
}

interface ServiceServer {
  id: "chatterbox" | "seedvc";
  title: string;
  url: string;
  running: boolean;
  installed: boolean;
  folder: string | null;
  device?: string;
  health: Record<string, unknown> | null;
  restart: RestartState | null;
}

interface ServicesReport {
  at: number;
  panel: { pid: number; uptimeSeconds: number; rssBytes: number; node: string; port: string | null };
  servers: ServiceServer[];
  chatterboxProfiles: { ok: boolean; count: number | null } | null;
  flow: { browserOpen: boolean; status: string; detail: string } | null;
  seedVcLog: { path: string; lines: string[] } | null;
  seedVcJobs: SeedVcJob[];
}

interface CompatReport {
  checkedAt: number;
  rows: CompatRow[];
  tips: OptimizationTip[];
  summary: Level;
  tipsSummary: Level;
}

interface HistoryPoint {
  cpu: number | null;
  ram: number;
  gpu: number | null;
  vram: number | null;
}

const LIVE_MS = 5000; // 04.11 hız: her istek nvidia-smi açıyor (~360 ms)
const HISTORY_POINTS = 60; // ~2 dk
const SERVICES_MS = 15_000; // 04.11 hız

// ---------------------------------------------------------------------------------------------
// Yardimcilar
// ---------------------------------------------------------------------------------------------

function gb(bytes: number, digits = 1): string {
  return `${(bytes / 1024 ** 3).toFixed(digits).replace(".", ",")} GB`;
}

function mbToGb(mb: number | null | undefined, digits = 1): string {
  if (mb == null) return "?";
  return `${(mb / 1024).toFixed(digits).replace(".", ",")} GB`;
}

function pct(v: number | null | undefined): string {
  return v == null ? "—" : `%${Math.round(v)}`;
}

function duration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h) return `${h} sa ${m} dk`;
  if (m) return `${m} dk`;
  return `${seconds} sn`;
}

function usePageVisible(): boolean {
  const [visible, setVisible] = React.useState(true);
  React.useEffect(() => {
    const update = () => setVisible(document.visibilityState === "visible");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
}

/** Gorunur oldukca `ms` arayla cagirir; bir istek bitmeden digeri baslamaz. */
function usePolling(fn: () => Promise<unknown>, ms: number, enabled: boolean) {
  const fnRef = React.useRef(fn);
  fnRef.current = fn;
  React.useEffect(() => {
    if (!enabled) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        await fnRef.current();
      } catch {
        /* sessiz */
      }
      if (!stop) timer = setTimeout(tick, ms);
    };
    void tick();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [ms, enabled]);
}

const LEVEL_STYLE: Record<Level, { variant: "success" | "warning" | "danger" | "default"; label: string; icon: React.ReactNode }> = {
  ok: { variant: "success", label: "Uygun", icon: <CheckCircle2 className="h-4 w-4 text-success" /> },
  warn: { variant: "warning", label: "Dikkat", icon: <AlertTriangle className="h-4 w-4 text-warning" /> },
  bad: { variant: "danger", label: "Sorun", icon: <XCircle className="h-4 w-4 text-danger" /> },
  unknown: { variant: "default", label: "Bilgi", icon: <CircleHelp className="h-4 w-4 text-muted-2" /> },
};

// ---------------------------------------------------------------------------------------------
// Grafik
// ---------------------------------------------------------------------------------------------

function Sparkline({ values, color, label }: { values: Array<number | null>; color: string; label: string }) {
  const w = 240;
  const h = 48;
  const n = HISTORY_POINTS;
  const pts = values.slice(-n);
  const offset = n - pts.length;
  const x = (i: number) => ((offset + i) / (n - 1)) * w;
  const y = (v: number) => h - 2 - (Math.max(0, Math.min(100, v)) / 100) * (h - 4);
  const segments: string[] = [];
  let line = "";
  pts.forEach((v, i) => {
    if (v == null) {
      if (line) segments.push(line);
      line = "";
      return;
    }
    line += `${line ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
  });
  if (line) segments.push(line);
  const areas = segments.map((d) => {
    const coords = d.slice(1).split(/[ML]/).map((p) => p.split(",").map(Number));
    const first = coords[0];
    const last = coords[coords.length - 1];
    return `${d}L${last[0]},${h}L${first[0]},${h}Z`;
  });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-12 w-full" role="img" aria-label={`${label}: son 2 dakika`}>
      <line x1="0" x2={w} y1={y(50)} y2={y(50)} stroke="var(--color-border)" strokeDasharray="3 4" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {areas.map((d, i) => (
        <path key={`a${i}`} d={d} fill={color} opacity="0.14" />
      ))}
      {segments.map((d, i) => (
        <path key={`l${i}`} d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

function MetricTile({
  icon,
  label,
  value,
  sub,
  history,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  history: Array<number | null>;
  color: string;
}) {
  return (
    <div className="min-w-0 rounded-[16px] border border-border bg-surface p-4 card-shadow">
      <div className="flex items-center gap-2 text-muted">
        {icon}
        <span className="section-label">{label}</span>
      </div>
      <div className="mt-2 text-[26px] font-extrabold tabular-nums leading-none tracking-[-0.03em]">{value}</div>
      <div className="mt-1.5 truncate text-[11.5px] text-muted" title={sub}>
        {sub}
      </div>
      <div className="mt-2">
        <Sparkline values={history} color={color} label={label} />
      </div>
    </div>
  );
}

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border py-2 text-[12.5px] last:border-0">
      <span className="text-muted">{k}</span>
      <span className="min-w-0 truncate text-right font-semibold tabular-nums">{v}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Sekmeler
// ---------------------------------------------------------------------------------------------

function LiveTab({ live, history, error }: { live: LiveSnapshot | null; history: HistoryPoint[]; error: boolean }) {
  if (!live) {
    return <Card><CardContent className="pt-5 text-[13px] text-muted">{error ? "Okunamadı." : "Okunuyor…"}</CardContent></Card>;
  }
  const g = live.gpu?.[0] ?? null;
  const ramPct = (live.ram.usedBytes / live.ram.totalBytes) * 100;
  const vramPct = g?.memoryUsedMb != null && g.memoryTotalMb ? (g.memoryUsedMb / g.memoryTotalMb) * 100 : null;
  const procs = live.gpuProcesses?.list ?? null;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricTile
          icon={<Cpu className="h-4 w-4" />}
          label="CPU"
          value={pct(live.cpu.percent)}
          sub={`${live.cpu.model} · ${live.cpu.physicalCores ? `${live.cpu.physicalCores} çekirdek / ` : ""}${live.cpu.threads} iş parçacığı`}
          history={history.map((p) => p.cpu)}
          color="var(--color-primary)"
        />
        <MetricTile
          icon={<MemoryStick className="h-4 w-4" />}
          label="RAM"
          value={pct(ramPct)}
          sub={`${gb(live.ram.usedBytes)} / ${gb(live.ram.totalBytes)}`}
          history={history.map((p) => p.ram)}
          color="var(--color-info)"
        />
        <MetricTile
          icon={<Gauge className="h-4 w-4" />}
          label="GPU"
          value={g ? pct(g.utilization) : "yok"}
          sub={g ? g.name : "NVIDIA ekran kartı yok / okunamadı"}
          history={history.map((p) => p.gpu)}
          color="var(--color-success)"
        />
        <MetricTile
          icon={<HardDrive className="h-4 w-4" />}
          label="VRAM"
          value={vramPct != null ? pct(vramPct) : "—"}
          sub={g ? `${mbToGb(g.memoryUsedMb)} / ${mbToGb(g.memoryTotalMb)}` : "okunamadı"}
          history={history.map((p) => p.vram)}
          color="var(--color-warning)"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Ekran kartı</CardTitle>
            <CardDescription>nvidia-smi · 2 sn'de bir</CardDescription>
          </CardHeader>
          <CardContent>
            {g ? (
              <>
                <KV k="Model" v={g.name} />
                <KV k="Kullanım" v={pct(g.utilization)} />
                <KV k="VRAM" v={`${mbToGb(g.memoryUsedMb)} / ${mbToGb(g.memoryTotalMb)}`} />
                <KV k="Sıcaklık" v={g.temperatureC != null ? `${g.temperatureC} °C` : "okunamadı"} />
                <KV
                  k="Güç"
                  v={g.powerDrawW != null ? `${g.powerDrawW.toFixed(0)} W${g.powerLimitW != null ? ` / ${g.powerLimitW.toFixed(0)} W` : ""}` : "okunamadı"}
                />
                <KV k="SM saati" v={g.smClockMhz != null ? `${g.smClockMhz} MHz` : "okunamadı"} />
                <KV k="Sürücü" v={g.driver ?? "okunamadı"} />
                {(live.gpu?.length ?? 0) > 1 && <KV k="Diğer kartlar" v={live.gpu!.slice(1).map((x) => x.name).join(", ")} />}
              </>
            ) : (
              <p className="text-[12.5px] text-muted">NVIDIA ekran kartı yok ya da nvidia-smi okunamadı. Ses araçları CPU'da çok yavaş çalışır.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Süreç başına VRAM</CardTitle>
            <CardDescription>
              {live.gpuProcesses?.source === "wddm"
                ? "Windows GPU sayaçları · 15 sn'de bir"
                : live.gpuProcesses?.source === "nvidia-smi"
                  ? "nvidia-smi · 15 sn'de bir"
                  : "Okunamadı"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {procs && procs.length ? (
              <div className="max-h-[300px] overflow-y-auto pr-1">
                {procs
                  .filter((p) => p.memoryMb == null || p.memoryMb >= 50)
                  .slice(0, 15)
                  .map((p) => (
                    <KV key={p.pid} k={`${p.name} · ${p.pid}`} v={p.memoryMb != null ? mbToGb(p.memoryMb, 2) : "?"} />
                  ))}
              </div>
            ) : (
              <p className="text-[12.5px] text-muted">{procs ? "VRAM kullanan süreç yok." : g ? "İlk okuma bekleniyor ya da okunamadı." : "yok / okunamadı"}</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

const PHASE_LABEL: Record<RestartState["phase"], string> = {
  stopping: "Kapatılıyor",
  waiting: "Yeniden açılıyor",
  starting: "Başlatılıyor",
  done: "Tamam",
  failed: "Başarısız",
};

function ServicesTab({ data, reload, isAdmin }: { data: ServicesReport | null; reload: () => Promise<unknown>; isAdmin: boolean }) {
  const [busy, setBusy] = React.useState<string | null>(null);

  async function act(server: ServiceServer["id"], action: "start" | "restart") {
    setBusy(`${server}:${action}`);
    try {
      const res = await postJson<{ started: boolean; detail: string }>("/api/system/voice-servers", { server, action });
      toast.message(res.detail);
      await reload();
    } catch {
      /* toast gosterildi */
    } finally {
      setBusy(null);
    }
  }

  if (!data) return <Card><CardContent className="pt-5 text-[13px] text-muted">Okunuyor…</CardContent></Card>;

  const flowLabel: Record<string, string> = {
    closed: "Tarayıcı kapalı",
    ready: "Oturum hazır",
    needs_login: "Giriş gerekli",
    needs_verification: "Doğrulama gerekli",
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Panel</CardTitle>
              <Badge variant="success" dot>
                Çalışıyor
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <KV k="Açık kalma" v={duration(data.panel.uptimeSeconds)} />
            <KV k="Bellek" v={gb(data.panel.rssBytes, 2)} />
            <KV k="Node" v={`v${data.panel.node}`} />
            <KV k="Süreç" v={data.panel.pid} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Flow tarayıcısı</CardTitle>
              {data.flow ? (
                <Badge variant={data.flow.status === "ready" ? "success" : data.flow.status === "closed" ? "default" : "warning"} dot>
                  {flowLabel[data.flow.status] ?? data.flow.status}
                </Badge>
              ) : (
                <Badge>okunamadı</Badge>
              )}
            </div>
            <CardDescription>Panelin açtığı Chrome; buradan açılmaz (Kurulum › Flow'u aç).</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-[12.5px] text-muted break-words">{data.flow?.detail || "—"}</p>
          </CardContent>
        </Card>

        {data.servers.map((s) => {
          const h = s.health ?? {};
          const restarting = s.restart && !s.restart.finishedAt;
          return (
            <Card key={s.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>{s.id === "seedvc" ? "Seed-VC (3902)" : "Chatterbox (3901)"}</CardTitle>
                  {restarting ? (
                    <Badge variant="info" dot pulse>
                      {PHASE_LABEL[s.restart!.phase]}
                    </Badge>
                  ) : s.running ? (
                    <Badge variant="success" dot>
                      Çalışıyor{s.device ? ` · ${s.device}` : ""}
                    </Badge>
                  ) : (
                    <Badge variant={s.installed ? "danger" : "default"} dot>
                      {s.installed ? "Kapalı" : "Kurulu değil"}
                    </Badge>
                  )}
                </div>
                <CardDescription className="break-all">{s.folder ?? "Araç klasörü bulunamadı"}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  {s.id === "chatterbox" && (
                    <KV
                      k="Referans sesler"
                      v={data.chatterboxProfiles?.ok ? (data.chatterboxProfiles.count ?? "?") : "okunamadı"}
                    />
                  )}
                  {s.id === "seedvc" && s.running && (
                    <>
                      <KV k="Şu an" v={h.busy_seconds != null ? `meşgul · ${String(h.busy_seconds)} sn` : "boşta"} />
                      <KV k="Tamamlanan iş" v={String(h.done ?? "?")} />
                      <KV k="Son iş süresi" v={h.last_seconds != null ? `${String(h.last_seconds)} sn` : "—"} />
                      <KV k="VRAM" v={h.vram ? String(h.vram) : "—"} />
                      {h.last_error ? (
                        <div className="mt-2 rounded-[10px] bg-danger-soft px-3 py-2 text-[11.5px] text-danger break-words">
                          Son hata: {String(h.last_error)}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
                {s.restart && (
                  <p className={cn("text-[11.5px]", s.restart.phase === "failed" ? "text-danger" : "text-muted")}>
                    {PHASE_LABEL[s.restart.phase]}: {s.restart.message}
                  </p>
                )}
                {isAdmin && s.installed && (
                  <div className="flex flex-wrap gap-2">
                    {!s.running && (
                      <Button
                        size="sm"
                        onClick={() => act(s.id, "start")}
                        loading={busy === `${s.id}:start`}
                        disabled={Boolean(busy) || Boolean(restarting)}
                      >
                        <Play className="h-3.5 w-3.5" /> Başlat
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => act(s.id, "restart")}
                      loading={busy === `${s.id}:restart`}
                      disabled={Boolean(busy) || Boolean(restarting)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Yeniden başlat
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Seed-VC kaydı (son 30 satır)</CardTitle>
          <CardDescription className="break-all">{data.seedVcLog?.path ?? "sunucu.log bulunamadı"}</CardDescription>
        </CardHeader>
        <CardContent>
          {data.seedVcLog?.lines.length ? (
            <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded-[12px] border border-border bg-surface-2 p-3 font-mono text-[11px] leading-relaxed">
              {data.seedVcLog.lines.join("\n")}
            </pre>
          ) : (
            <p className="text-[12.5px] text-muted">Kayıt yok.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function LevelRow({ level, title, value, hint }: { level: Level; title: string; value?: string; hint: string }) {
  const style = LEVEL_STYLE[level];
  return (
    <div className="flex items-start gap-3 border-b border-border py-3 first:pt-0 last:border-0 last:pb-0">
      <span className="mt-0.5 shrink-0">{style.icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="text-[13px] font-semibold">{title}</span>
          {value && <span className="min-w-0 break-all text-[12px] font-medium tabular-nums text-foreground/80">{value}</span>}
        </div>
        <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted break-words">{hint}</div>
      </div>
    </div>
  );
}

function CompatTab({ data, loading, refresh, mode }: { data: CompatReport | null; loading: boolean; refresh: () => void; mode: "compat" | "tips" }) {
  const summary = data ? (mode === "compat" ? data.summary : data.tipsSummary) : null;
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CardTitle>{mode === "compat" ? "Uyumluluk kontrolü" : "Optimizasyon önerileri"}</CardTitle>
            {summary && <Badge variant={LEVEL_STYLE[summary].variant}>{LEVEL_STYLE[summary].label}</Badge>}
          </div>
          <Button size="sm" variant="outline" onClick={refresh} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" /> Yeniden kontrol et
          </Button>
        </div>
        <CardDescription>
          {mode === "compat"
            ? "Bu bilgisayar paneli ve ses araçlarını çalıştırabiliyor mu?"
            : "Yalnız okunur: hiçbir ayar değiştirilmez, ne yapılacağı yazılır."}
          {data && ` · Son kontrol ${new Date(data.checkedAt).toLocaleTimeString("tr-TR")}`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!data ? (
          <p className="text-[13px] text-muted">{loading ? "Kontrol ediliyor…" : "Okunamadı."}</p>
        ) : mode === "compat" ? (
          data.rows.map((r) => <LevelRow key={r.id} level={r.level} title={r.label} value={r.value} hint={r.hint} />)
        ) : data.tips.length ? (
          data.tips.map((t) => <LevelRow key={t.id} level={t.level} title={t.title} hint={t.detail} />)
        ) : (
          <p className="text-[13px] text-muted">Öneri yok.</p>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Sayfa
// ---------------------------------------------------------------------------------------------

export default function SistemPage() {
  const visible = usePageVisible();
  const user = useCurrentUser();
  const [tab, setTab] = React.useState("canli");
  const [live, setLive] = React.useState<LiveSnapshot | null>(null);
  const [liveError, setLiveError] = React.useState(false);
  const [history, setHistory] = React.useState<HistoryPoint[]>([]);
  const [services, setServices] = React.useState<ServicesReport | null>(null);
  const [compat, setCompat] = React.useState<CompatReport | null>(null);
  const [compatLoading, setCompatLoading] = React.useState(false);

  usePolling(
    async () => {
      try {
        const snap = await api<LiveSnapshot>("/api/system/monitor", { silent: true });
        setLive(snap);
        setLiveError(false);
        const g = snap.gpu?.[0];
        setHistory((h) =>
          [
            ...h,
            {
              cpu: snap.cpu.percent,
              ram: (snap.ram.usedBytes / snap.ram.totalBytes) * 100,
              gpu: g?.utilization ?? null,
              vram: g?.memoryUsedMb != null && g.memoryTotalMb ? (g.memoryUsedMb / g.memoryTotalMb) * 100 : null,
            },
          ].slice(-HISTORY_POINTS)
        );
      } catch {
        setLiveError(true);
      }
    },
    LIVE_MS,
    visible
  );

  const loadServices = React.useCallback(async () => {
    const data = await api<ServicesReport>("/api/system/services", { silent: true });
    setServices(data);
  }, []);
  usePolling(loadServices, SERVICES_MS, visible && tab === "servisler");

  const loadCompat = React.useCallback(async (fresh: boolean) => {
    setCompatLoading(true);
    try {
      setCompat(await api<CompatReport>(`/api/system/compat${fresh ? "?fresh=1" : ""}`, { silent: !fresh }));
    } catch {
      /* sessiz */
    } finally {
      setCompatLoading(false);
    }
  }, []);
  const compatTried = React.useRef(false);
  React.useEffect(() => {
    if ((tab === "uyumluluk" || tab === "optimizasyon") && !compatTried.current) {
      compatTried.current = true;
      void loadCompat(false);
    }
  }, [tab, loadCompat]);

  return (
    <div className="max-w-[1200px] space-y-5">
      <PageHeader
        eyebrow="Sistem"
        title="Sistem"
        description="Canlı donanım, ses sunucuları, bu bilgisayarın uyumluluğu ve hız önerileri. Hiçbir sistem ayarı değiştirilmez."
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex w-full flex-wrap sm:inline-flex sm:w-auto">
          <TabsTrigger value="canli">
            <Activity className="h-3.5 w-3.5" /> Canlı donanım
          </TabsTrigger>
          <TabsTrigger value="servisler">
            <Server className="h-3.5 w-3.5" /> Servisler
          </TabsTrigger>
          <TabsTrigger value="uyumluluk">
            <ListChecks className="h-3.5 w-3.5" /> Uyumluluk
          </TabsTrigger>
          <TabsTrigger value="optimizasyon">
            <Zap className="h-3.5 w-3.5" /> Optimizasyon
          </TabsTrigger>
        </TabsList>

        <TabsContent value="canli">
          <LiveTab live={live} history={history} error={liveError} />
          {!visible && <p className="mt-2 text-[11.5px] text-muted-2">Sekme arka planda: ölçüm duraklatıldı.</p>}
        </TabsContent>
        <TabsContent value="servisler">
          <ServicesTab data={services} reload={loadServices} isAdmin={user?.role === "admin"} />
        </TabsContent>
        <TabsContent value="uyumluluk">
          <CompatTab data={compat} loading={compatLoading} refresh={() => void loadCompat(true)} mode="compat" />
        </TabsContent>
        <TabsContent value="optimizasyon">
          <CompatTab data={compat} loading={compatLoading} refresh={() => void loadCompat(true)} mode="tips" />
        </TabsContent>
      </Tabs>
    </div>
  );
}
