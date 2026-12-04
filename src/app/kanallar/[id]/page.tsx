"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Check, Film, Pencil, Plus, Settings2, Trash2, Tv, X } from "lucide-react";
import { api, del, mediaUrl, patchJson, putJson } from "@/lib/client-api";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, PageHeader, ProjectStatusBadge } from "@/components/shared";
import { useChannels } from "@/components/channels-provider";
import { useShellStatus } from "@/components/system-status-provider";
import { ChannelYoutubeCard } from "@/components/channel-youtube-card";
import { ChannelLocalVideos } from "@/components/channel-local-videos";
import { cn, formatDate, formatDuration } from "@/lib/utils";
import { projectWorkspaceHref } from "@/lib/templates";
import {
  CHANNEL_FORMAT_LABEL,
  CHANNEL_LANGUAGE_LABEL,
  VOICE_TEMPO_HINT,
  YOUTUBE_CATEGORIES,
  type ChannelProfile,
} from "@/lib/channel-setup";

/** Kanal profilinin ozeti: dil, bicim, kategori, ses temposu ve abone cumleleri. */
function ChannelProfileCard({ channelId, profile }: { channelId: string; profile: Omit<ChannelProfile, "setupProjectId"> }) {
  const category = YOUTUBE_CATEGORIES.find((c) => c.id === profile.youtubeCategoryId)?.label ?? `Kategori ${profile.youtubeCategoryId}`;
  const voice = profile.voiceSettings;
  const voiceBits = [
    voice.exaggeration !== undefined ? `duygu ${voice.exaggeration}` : "",
    voice.cfgWeight !== undefined ? `CFG ${voice.cfgWeight}` : "",
    voice.sentencePause !== undefined ? `es ${voice.sentencePause}/${voice.scenePause ?? "–"} sn` : "",
  ].filter(Boolean);
  const facts: Array<[string, string]> = [
    ["Dil", CHANNEL_LANGUAGE_LABEL[profile.language]],
    ["Biçim", CHANNEL_FORMAT_LABEL[profile.format]],
    ["YouTube kategorisi", category],
    ["Bölüm kelimeleri", profile.chapterWords.split("|").join(" · ")],
  ];
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Kanal profili</CardTitle>
          <CardDescription>Yayın paketi, bölüm kartları, Shorts ve yeni anlatının sesi buradan gelir.</CardDescription>
        </div>
        <Link href={`/kanallar/${channelId}/kurulum#adim-1`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <Pencil className="h-3.5 w-3.5" /> Düzenle
        </Link>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{k}</dt>
              <dd className="truncate">{v || "—"}</dd>
            </div>
          ))}
        </dl>
        <div className="rounded-[12px] border border-border bg-surface-2 px-3 py-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-[13px] font-semibold">
              Ses: {CHANNEL_LANGUAGE_LABEL[profile.voiceLanguage]} · tempo {profile.voiceTempo.toLocaleString("tr-TR")}
            </span>
            {voiceBits.length > 0 && <span className="text-[12px] text-muted">{voiceBits.join(" · ")}</span>}
          </div>
          <p className="mt-1 text-[11px] text-muted leading-relaxed">
            Kanalın ilk anlatısı bu dil ve tempoyla açılır; sonrakiler kanalın son anlatısının sesini devralır (dil her zaman kanalın dili).
            Tempo 1 = sesin kendi hızı, küçük sayı yavaşlatır. {VOICE_TEMPO_HINT}
          </p>
        </div>
        {(profile.ctaEarly || profile.ctaClosing) && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {[
              ["Erken abone çağrısı", profile.ctaEarly],
              ["Kapanış", profile.ctaClosing],
            ].map(([label, text]) =>
              text ? (
                <div key={label} className="rounded-[12px] border border-border bg-surface px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</span>
                    <button
                      type="button"
                      className="focus-ring rounded-md px-1.5 text-[11px] text-muted hover:text-primary-strong"
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(text)
                          .then(() => toast.success("Kopyalandı"))
                          .catch(() => toast.error("Kopyalanamadı"));
                      }}
                    >
                      Kopyala
                    </button>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed">{text}</p>
                </div>
              ) : null
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface ChannelDetail {
  channel: { id: string; name: string; createdAt: string };
  nextNumber: number;
  projects: Array<{
    number: number;
    id: string;
    name: string;
    title: string;
    status: string;
    templateType: string;
    targetDurationSeconds: number;
    updatedAt: string;
  }>;
  unassigned: Array<{ id: string; name: string }>;
}

export default function ChannelPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { tick } = useShellStatus();
  const { refresh: refreshChannels } = useChannels();
  const [data, setData] = React.useState<ChannelDetail | null>(null);
  const [missing, setMissing] = React.useState(false);
  const [covers, setCovers] = React.useState<Map<string, string | null>>(new Map());
  const [busy, setBusy] = React.useState<string | null>(null);
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const [editingNumber, setEditingNumber] = React.useState<{ id: string; value: string } | null>(null);
  const [toAdd, setToAdd] = React.useState("");
  const [logo, setLogo] = React.useState<string | null>(null);

  const [profile, setProfile] = React.useState<Omit<ChannelProfile, "setupProjectId"> | null>(null);

  React.useEffect(() => {
    api<{ assets: { logo: { name: string; mtimeMs: number } | null }; profile: Omit<ChannelProfile, "setupProjectId"> }>(`/api/channels/${id}/setup`, {
      silent: true,
    })
      .then((r) => {
        setLogo(r.assets.logo ? `/api/channels/${id}/file?name=logo.png&v=${Math.round(r.assets.logo.mtimeMs)}` : null);
        setProfile(r.profile);
      })
      .catch(() => {});
  }, [id]);

  const load = React.useCallback(async () => {
    try {
      const [detail, rows] = await Promise.all([
        api<ChannelDetail>(`/api/channels/${id}`, { silent: true }),
        api<Array<{ id: string; coverPath: string | null }>>("/api/projects?studyo=1", { silent: true }).catch(() => []),
      ]);
      setData(detail);
      setCovers(new Map(rows.map((r) => [r.id, r.coverPath])));
    } catch {
      setMissing(true);
    }
  }, [id]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Uretim olaylari cok sik gelir; liste en fazla 5 sn'de bir tazelenir
  const lastTick = React.useRef(0);
  React.useEffect(() => {
    if (tick === 0 || Date.now() - lastTick.current < 5000) return;
    lastTick.current = Date.now();
    void load();
  }, [tick, load]);

  /** Islemi calistirir; hata mesajini api() zaten gosterir. Basariliysa true doner. */
  async function run(key: string, fn: () => Promise<unknown>, message?: string): Promise<boolean> {
    setBusy(key);
    try {
      await fn();
      await Promise.all([load(), refreshChannels()]);
      if (message) toast.success(message);
      return true;
    } catch {
      return false;
    } finally {
      setBusy(null);
    }
  }

  if (missing) {
    return (
      <EmptyState
        icon={<Tv className="h-7 w-7" />}
        title="Kanal bulunamadı"
        description="Silinmiş olabilir."
        action={
          <Link href="/kanallar" className={buttonVariants({ size: "sm" })}>
            Kanallara dön
          </Link>
        }
      />
    );
  }

  if (!data) {
    return (
      <div>
        <Skeleton className="mb-6 h-32 rounded-[22px]" />
        <Skeleton className="h-64 rounded-[18px]" />
      </div>
    );
  }

  const { channel, projects, unassigned, nextNumber } = data;

  return (
    <div className="pb-16">
      <PageHeader
        eyebrow="Kanal"
        title={
          renaming !== null ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const name = renaming.trim();
                if (!name) return;
                void run("rename", () => patchJson(`/api/channels/${channel.id}`, { name }), "Kanal adı kaydedildi").then((ok) => ok && setRenaming(null));
              }}
            >
              <Input autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} maxLength={80} className="h-11 text-[20px] font-bold" />
              <Button type="submit" size="icon" loading={busy === "rename"} aria-label="Kaydet">
                <Check className="h-4 w-4" />
              </Button>
              <Button type="button" size="icon" variant="outline" onClick={() => setRenaming(null)} aria-label="Vazgeç">
                <X className="h-4 w-4" />
              </Button>
            </form>
          ) : (
            <h1 className="font-display flex items-center gap-3 text-[26px] leading-[1.08] sm:text-[34px]">
              {logo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logo} alt="" className="h-10 w-10 shrink-0 rounded-full border border-border object-cover sm:h-12 sm:w-12" />
              )}
              <span className="min-w-0 break-words">{channel.name}</span>
              <button
                type="button"
                className="focus-ring rounded-md p-1 text-muted-2 hover:text-primary-strong"
                onClick={() => setRenaming(channel.name)}
                aria-label="Kanal adını değiştir"
              >
                <Pencil className="h-4 w-4" />
              </button>
            </h1>
          )
        }
        description={`${projects.length} video · yeni anlatı ${nextNumber} numarayı alır`}
        actions={
          <>
            <Link href={`/kanallar/${channel.id}/kurulum`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Settings2 className="h-3.5 w-3.5" /> Kanal kurulumu
            </Link>
            <Link href={`/anlatici/yeni?kanal=${channel.id}`} className={buttonVariants({ size: "sm" })}>
              <Plus className="h-3.5 w-3.5" /> Bu kanala yeni anlatı
            </Link>
            <Button
              size="sm"
              variant="outline"
              loading={busy === "delete"}
              onClick={() => {
                if (!window.confirm(`"${channel.name}" kanalı silinsin mi?\n\nAnlatıları silinmez; yalnızca kanalsız kalırlar.`)) return;
                void run("delete", () => del(`/api/channels/${channel.id}`), "Kanal silindi").then((ok) => ok && router.push("/kanallar"));
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Kanalı sil
            </Button>
          </>
        }
      />

      <div className="space-y-4">
        {projects.length === 0 ? (
          <EmptyState
            icon={<Film className="h-7 w-7" />}
            title="Bu kanalda henüz video yok"
            description="Yeni anlatı açarken bu kanalı seç ya da aşağıdan mevcut bir anlatıyı ekle."
          />
        ) : (
          <div className="space-y-2.5">
            {projects.map((project, index) => {
              const cover = covers.get(project.id);
              const numberEdit = editingNumber?.id === project.id ? editingNumber : null;
              return (
                <div
                  key={project.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[16px] border border-border bg-surface px-3 py-3 card-shadow sm:gap-4 sm:px-4"
                >
                  <div className="flex w-12 shrink-0 flex-col items-center sm:w-14">
                    {numberEdit ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const n = Number(numberEdit.value);
                          if (!Number.isInteger(n) || n < 1) {
                            toast.error("Numara 1 veya daha büyük bir tam sayı olmalı");
                            return;
                          }
                          void run(`num-${project.id}`, () =>
                            putJson(`/api/projects/${project.id}/channel`, { channelId: channel.id, number: n })
                          ).then((ok) => ok && setEditingNumber(null));
                        }}
                      >
                        <Input
                          autoFocus
                          type="number"
                          min={1}
                          value={numberEdit.value}
                          onChange={(e) => setEditingNumber({ id: project.id, value: e.target.value })}
                          onBlur={() => setEditingNumber(null)}
                          onKeyDown={(e) => e.key === "Escape" && setEditingNumber(null)}
                          className="h-10 w-14 text-center text-[18px] font-extrabold"
                        />
                      </form>
                    ) : (
                      <button
                        type="button"
                        title="Numarayı değiştir"
                        onClick={() => setEditingNumber({ id: project.id, value: String(project.number) })}
                        className="focus-ring rounded-[10px] px-2 text-[30px] font-extrabold leading-none tracking-[-0.04em] tabular-nums text-primary-strong hover:bg-primary-soft"
                      >
                        {project.number}
                      </button>
                    )}
                  </div>

                  <Link
                    href={projectWorkspaceHref(project)}
                    className="focus-ring group flex min-w-0 flex-1 items-center gap-3 rounded-[12px] sm:gap-4"
                  >
                    <span className="relative h-11 w-[72px] shrink-0 overflow-hidden rounded-[10px] border border-border bg-surface-3 sm:h-14 sm:w-[96px]">
                      {cover ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={mediaUrl(cover)} alt="" loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        <span className="cover-fallback flex h-full w-full items-center justify-center">
                          <Film className="h-5 w-5 text-white/90" />
                        </span>
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-bold group-hover:text-primary-strong">{project.name}</span>
                      <span className="mt-0.5 block truncate text-[12px] text-muted">
                        {project.title || "Başlık yok"} · {formatDuration(project.targetDurationSeconds)} ·{" "}
                        {formatDate(project.updatedAt)}
                      </span>
                    </span>
                  </Link>

                  <ProjectStatusBadge status={project.status} />

                  <div className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      disabled={index === 0 || busy !== null}
                      onClick={() => void run(`up-${project.id}`, () => putJson(`/api/projects/${project.id}/channel`, { move: -1 }))}
                      aria-label="Yukarı taşı"
                      title="Bir öncekiyle numarasını değiştir"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      disabled={index === projects.length - 1 || busy !== null}
                      onClick={() => void run(`down-${project.id}`, () => putJson(`/api/projects/${project.id}/channel`, { move: 1 }))}
                      aria-label="Aşağı taşı"
                      title="Bir sonrakiyle numarasını değiştir"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-muted-2 hover:bg-danger-soft hover:text-danger"
                      disabled={busy !== null}
                      onClick={() => {
                        if (!window.confirm(`"${project.name}" bu kanaldan çıkarılsın mı? Anlatı silinmez.`)) return;
                        void run(
                          `rm-${project.id}`,
                          () => putJson(`/api/projects/${project.id}/channel`, { channelId: null }),
                          "Kanaldan çıkarıldı"
                        );
                      }}
                      aria-label="Kanaldan çıkar"
                      title="Kanaldan çıkar (anlatı silinmez)"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {unassigned.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Mevcut anlatıyı ekle</CardTitle>
              <CardDescription>Kanalı olmayan anlatılar. Eklenen anlatı {nextNumber} numarayı alır.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-2">
              <div className="min-w-[240px] flex-1">
                <Select value={toAdd} onValueChange={setToAdd}>
                  <SelectTrigger>
                    <SelectValue placeholder="Anlatı seç" />
                  </SelectTrigger>
                  <SelectContent>
                    {unassigned.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                disabled={!toAdd}
                loading={busy === "add"}
                className={cn(!toAdd && "opacity-60")}
                onClick={() =>
                  void run("add", () => putJson(`/api/projects/${toAdd}/channel`, { channelId: channel.id }), "Kanala eklendi").then((ok) => ok && setToAdd(""))
                }
              >
                <Plus className="h-4 w-4" /> Ekle
              </Button>
            </CardContent>
          </Card>
        )}
        <ChannelLocalVideos channelId={channel.id} />
        {profile && <ChannelProfileCard channelId={channel.id} profile={profile} />}
        <ChannelYoutubeCard channelId={channel.id} channelName={channel.name} />
      </div>
    </div>
  );
}
