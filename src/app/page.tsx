"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, Clapperboard, Film, Monitor, Plus, Wand2 } from "lucide-react";
import { api, mediaUrl } from "@/lib/client-api";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { useShellStatus } from "@/components/system-status-provider";
import { useChannels } from "@/components/channels-provider";
import { EmptyState, ProjectStatusBadge } from "@/components/shared";
import { cn, formatDate } from "@/lib/utils";
import { isListedNarration, projectWorkspaceHref } from "@/lib/templates";
import { toast } from "sonner";

/**
 * Ana sayfa (tema v5, 24.10.2026): son videolar kapak ızgarası + kanallar + kısa durum + olay günlüğü (katlanır).
 * Eski kahraman paneli, istatistik kartları ve klip grafikleri: _yedek/tema-v4-20261024/page.tsx.
 */
interface SystemStatus {
  projectCount: number;
  runningJobs: number;
  recentProjects: Array<{ id: string; name: string; status: string; templateType: string; updatedAt: string }>;
  recentEvents: Array<{ id: number; level: string; step: string; message: string; createdAt: string }>;
  flowSession: { status: string; detail: string };
  browserOpen: boolean;
}

type SetupSummary = { ready: boolean; doneRequired: number; totalRequired: number };

interface CoverItem {
  id: string;
  name: string;
  templateType: string;
  coverPath: string | null;
}

export default function DashboardPage() {
  const { tick } = useShellStatus();
  const { channels } = useChannels();
  const [status, setStatus] = React.useState<SystemStatus | null>(null);
  const [setup, setSetup] = React.useState<SetupSummary | null>(null);
  const [covers, setCovers] = React.useState<CoverItem[] | null>(null);

  const load = React.useCallback(async () => {
    const [statusData, setupData, projectRows] = await Promise.all([
      api<SystemStatus>("/api/system/status", { silent: true }),
      api<SetupSummary>("/api/setup/wizard?quick=1", { silent: true }),
      api<CoverItem[]>("/api/projects?studyo=1", { silent: true }).catch(() => [] as CoverItem[]),
    ]);
    setStatus(statusData);
    setSetup(setupData);
    setCovers(projectRows);
  }, []);

  React.useEffect(() => {
    load().catch(() => toast.error("Ana sayfa verisi yüklenemedi"));
  }, [load]);

  React.useEffect(() => {
    if (tick === 0) return;
    api<SystemStatus>("/api/system/status", { silent: true })
      .then(setStatus)
      .catch(() => {});
  }, [tick]);

  const projects = status?.recentProjects.filter((p) => isListedNarration(p.templateType)) ?? [];
  const coverById = new Map((covers ?? []).map((c) => [c.id, c.coverPath]));

  const flow =
    status?.flowSession.status === "ready"
      ? { variant: "success" as const, label: "Oturum açık" }
      : status?.browserOpen
        ? { variant: "warning" as const, label: status.flowSession.status === "needs_login" ? "Giriş gerekli" : "Doğrulama gerekli" }
        : { variant: undefined, label: "Tarayıcı kapalı" };

  return (
    <div className="mx-auto max-w-[1280px] space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Stüdyo</h1>
          <p className="mt-1 text-[13.5px] text-muted">
            {status ? `${status.projectCount} video` : "…"}
            {channels ? ` · ${channels.length} kanal` : ""}
            {status && status.runningJobs > 0 ? ` · ${status.runningJobs} iş çalışıyor` : ""}
          </p>
        </div>
        <Link href="/anlatici/yeni" className={buttonVariants({})}>
          <Plus className="h-4 w-4" /> Yeni video
        </Link>
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">Son videolar</h2>
          {projects.length > 0 && (
            <Link href="/anlatici" className="inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-foreground">
              Tümü <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
        {!status ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="aspect-video rounded-[12px]" />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <EmptyState
            icon={<Film className="h-7 w-7" />}
            title="Henüz video yok"
            description="Sahne işaretli senaryonla ilk videonu oluştur."
            action={
              <Link href="/anlatici/yeni" className={buttonVariants({ size: "sm" })}>
                <Plus className="h-4 w-4" /> Yeni video
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {projects.slice(0, 8).map((project) => {
              const cover = coverById.get(project.id);
              return (
                <Link
                  key={project.id}
                  href={projectWorkspaceHref(project)}
                  className="focus-ring card-lift group overflow-hidden rounded-[12px] border border-border bg-surface"
                >
                  <div className="relative aspect-video bg-surface-3">
                    {cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={mediaUrl(cover)} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <span className="cover-fallback flex h-full w-full items-center justify-center text-muted-2">
                        <Clapperboard className="h-6 w-6" />
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5 px-3 py-2.5">
                    <div className="line-clamp-2 text-[13.5px] font-medium leading-snug text-foreground">{project.name}</div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] text-muted-2">{formatDate(project.updatedAt)}</span>
                      <ProjectStatusBadge status={project.status} />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle>Kanallar</CardTitle>
            <Link href="/kanallar" className="text-[13px] font-medium text-muted hover:text-foreground">
              Yönet
            </Link>
          </CardHeader>
          <CardContent className="pt-0">
            {!channels ? (
              <Skeleton className="h-24 rounded-[10px]" />
            ) : channels.length === 0 ? (
              <p className="py-4 text-[13px] text-muted">Henüz kanal yok.</p>
            ) : (
              <div className="divide-y divide-border">
                {channels.map((c) => (
                  <Link
                    key={c.id}
                    href={`/kanallar/${c.id}`}
                    className="flex items-center justify-between gap-3 py-2.5 text-[13.5px] hover:text-primary dark:hover:text-primary-strong"
                  >
                    <span className="font-medium">{c.name}</span>
                    <span className="text-[12.5px] text-muted-2">{c.projectCount} video</span>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Durum</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 pt-0 text-[13.5px]">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-muted">
                <Monitor className="h-4 w-4" /> Flow
              </span>
              {status ? <Badge variant={flow.variant} dot>{flow.label}</Badge> : <Skeleton className="h-5 w-20" />}
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-muted">
                <Wand2 className="h-4 w-4" /> Kurulum
              </span>
              {!setup ? (
                <Skeleton className="h-5 w-20" />
              ) : setup.ready ? (
                <Badge variant="success" dot>Hazır</Badge>
              ) : (
                <Link href="/setup" className="text-[13px] font-medium text-warning hover:underline">
                  {setup.totalRequired - setup.doneRequired} adım kaldı
                </Link>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <details className="group rounded-[12px] border border-border bg-surface">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3.5 text-[14px] font-semibold [&::-webkit-details-marker]:hidden">
          <ChevronDown className="h-4 w-4 -rotate-90 text-muted transition-transform group-open:rotate-0" />
          Olay günlüğü
          {status && status.runningJobs > 0 && (
            <Badge variant="warning" dot pulse className="ml-1">
              Canlı
            </Badge>
          )}
        </summary>
        <div className="border-t border-border">
          {!status ? (
            <Skeleton className="m-4 h-24 rounded-[10px]" />
          ) : status.recentEvents.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-muted">Henüz olay kaydı yok</p>
          ) : (
            <div className="max-h-80 divide-y divide-border overflow-y-auto">
              {status.recentEvents.map((event) => (
                <div key={event.id} className="flex items-start gap-3 px-5 py-2.5">
                  <span className="shrink-0 pt-0.5 font-mono text-[11px] tabular-nums text-muted-2">
                    {formatDate(event.createdAt).split(" ")[1]}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 pt-0.5 text-[11.5px] font-medium",
                      event.level === "error" ? "text-danger" : event.level === "warning" ? "text-warning" : "text-muted"
                    )}
                  >
                    {event.step || event.level}
                  </span>
                  <span className="break-all text-[12.5px] leading-relaxed text-muted">{event.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
