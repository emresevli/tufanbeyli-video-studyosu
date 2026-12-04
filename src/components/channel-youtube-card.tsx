"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Download, ExternalLink, Link2, Plus, Save, Trash2, Upload, XCircle, Youtube } from "lucide-react";
import { api, postJson, putJson } from "@/lib/client-api";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn, formatDate } from "@/lib/utils";
import {
  CHANNEL_SYNC_PARTS,
  CHANNEL_SYNC_PART_LABEL,
  WATERMARK_TIMINGS,
  WATERMARK_TIMING_LABEL,
  YOUTUBE_LIMITS,
  formatChannelKeywords,
  type ChannelSyncPart,
  type ChannelSyncPartResult,
  type ChannelYoutubeSettings,
  type WatermarkTiming,
} from "@/lib/youtube-channel-branding";

interface ImageInfo {
  bytes: number;
  width: number;
  height: number;
  mtimeMs: number;
}

interface Overview {
  account: { connected: boolean; channelId: string | null; channelTitle: string | null; canManage: boolean | null };
  settings: ChannelYoutubeSettings;
  saved: boolean;
  language: string;
  assets: { banner: ImageInfo | null; logo: ImageInfo | null; watermark: ImageInfo | null };
  sync: { parts: Partial<Record<ChannelSyncPart, ChannelSyncPartResult>>; playlistIds: Record<string, string> };
  studio: { branding: string; details: string; channel: string };
  authUrl: string;
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`;

function AssetTile({
  channelId,
  file,
  label,
  info,
  note,
  wide,
}: {
  channelId: string;
  file: string;
  label: string;
  info: ImageInfo | null;
  note?: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-[12px] border border-border bg-surface-2 p-2.5">
      <div className={cn("overflow-hidden rounded-[8px] border border-border bg-[repeating-conic-gradient(#8882_0_25%,transparent_0_50%)] bg-[length:14px_14px]", wide ? "aspect-video" : "mx-auto aspect-square max-w-[120px]")}>
        {info ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/channels/${channelId}/file?name=${file}&v=${info.mtimeMs}`} alt={label} className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full items-center justify-center text-[11px] text-muted">yok</div>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold">{label}</span>
        {info && (
          <a href={`/api/channels/${channelId}/file?name=${file}&indir=1`} className="text-muted hover:text-primary-strong" aria-label={`${label} indir`} title="İndir">
            <Download className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
      <div className="text-[11px] text-muted">{info ? `${info.width}×${info.height} · ${mb(info.bytes)}` : `${file} kanal klasöründe yok`}</div>
      {note && <div className="mt-1 text-[11px] leading-snug text-muted">{note}</div>}
    </div>
  );
}

/** Kanal kurulumunu bagli YouTube kanalina gonderir (banner, aciklama, anahtar kelime, filigran, oynatma listeleri). */
export function ChannelYoutubeCard({ channelId, channelName }: { channelId: string; channelName: string }) {
  const [data, setData] = React.useState<Overview | null>(null);
  const [draft, setDraft] = React.useState<ChannelYoutubeSettings | null>(null);
  const [parts, setParts] = React.useState<Set<ChannelSyncPart>>(new Set(CHANNEL_SYNC_PARTS));
  const [busy, setBusy] = React.useState<"save" | "send" | null>(null);

  const apply = React.useCallback((o: Overview) => {
    setData(o);
    setDraft(o.settings);
  }, []);

  React.useEffect(() => {
    api<Overview>(`/api/youtube/channel/${channelId}`, { silent: true })
      .then(apply)
      .catch(() => {});
  }, [channelId, apply]);

  if (!data || !draft) return null;

  const dirty = JSON.stringify(draft) !== JSON.stringify(data.settings) || !data.saved;
  const { account, assets } = data;
  const keywords = formatChannelKeywords(draft.keywords);
  const descLen = draft.description.length;
  const ready = account.connected && account.canManage !== false;
  const available = (p: ChannelSyncPart) =>
    p === "banner" ? Boolean(assets.banner) : p === "watermark" ? Boolean(assets.watermark) && draft.watermarkTiming !== "off" : p === "playlists" ? draft.playlists.length > 0 : true;
  const chosen = CHANNEL_SYNC_PARTS.filter((p) => parts.has(p) && available(p));
  const set = (patch: Partial<ChannelYoutubeSettings>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  async function save(): Promise<boolean> {
    if (!draft) return false;
    setBusy("save");
    try {
      apply(await putJson<Overview>(`/api/youtube/channel/${channelId}`, draft));
      toast.success("YouTube ayarları kaydedildi");
      return true;
    } catch {
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (!chosen.length) return;
    const target = account.channelTitle || "bağlı YouTube kanalı";
    const list = chosen.map((p) => `• ${CHANNEL_SYNC_PART_LABEL[p]}`).join("\n");
    if (!window.confirm(`"${target}" kanalına gönderilsin mi?\n\n${list}\n\nKanalın herkese açık bilgileri değişir.`)) return;
    if (dirty && !(await save())) return;
    setBusy("send");
    try {
      const r = await postJson<{ results: Partial<Record<ChannelSyncPart, ChannelSyncPartResult>>; overview: Overview }>(
        `/api/youtube/channel/${channelId}`,
        { parts: chosen }
      );
      apply(r.overview);
      const failed = Object.values(r.results).filter((x) => x && !x.ok).length;
      if (failed) toast.error(`${failed} parça gönderilemedi; ayrıntı kartta`);
      else toast.success("Kanal YouTube'a gönderildi");
    } catch {
      /* api() gosterdi */
    } finally {
      setBusy(null);
    }
  }

  const bannerTooBig = assets.banner && assets.banner.bytes > YOUTUBE_LIMITS.bannerMaxBytes;
  const bannerTooSmall = assets.banner && (assets.banner.width < YOUTUBE_LIMITS.bannerMinWidth || assets.banner.height < YOUTUBE_LIMITS.bannerMinHeight);

  return (
    <Card id="youtube">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2">
            <Youtube className="h-4 w-4 text-danger" /> YouTube kanalı
          </CardTitle>
          <CardDescription>
            Kurulumdaki banner, filigran, açıklama, anahtar kelimeler ve oynatma listeleri tek düğmeyle {channelName} kanalına gider.
          </CardDescription>
        </div>
        {account.connected && account.channelId && (
          <a href={data.studio.channel} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ExternalLink className="h-3.5 w-3.5" /> Kanalı aç
          </a>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {!account.connected ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-warning/40 bg-warning/10 px-3 py-2.5 text-[13px]">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning" /> Bu kanal YouTube&apos;a bağlı değil. Bağlanınca hem videolar hem kanal ayarları gönderilir.
            </span>
            <span className="flex items-center gap-2">
              <Link href="/settings/youtube" className="text-[12px] text-muted underline-offset-2 hover:underline">
                Ayarlar › YouTube
              </Link>
              <Button size="sm" onClick={() => (window.location.href = data.authUrl)}>
                <Link2 className="h-3.5 w-3.5" /> YouTube&apos;a bağla
              </Button>
            </span>
          </div>
        ) : account.canManage === false ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-warning/40 bg-warning/10 px-3 py-2.5 text-[13px]">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning" />
              <span>
                <b>{account.channelTitle || "YouTube"}</b> bağlı, ama yalnız video yükleme izniyle. Kanal ayarlarını göndermek için bir kez yeniden bağla
                (Google &quot;YouTube hesabınızı yönetme&quot; iznini sorar).
              </span>
            </span>
            <Button size="sm" onClick={() => (window.location.href = data.authUrl)}>
              <Link2 className="h-3.5 w-3.5" /> Yeniden bağla
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[13px] text-success">
            <CheckCircle2 className="h-4 w-4" /> Bağlı: <b>{account.channelTitle || account.channelId}</b>
            {account.canManage === null && <span className="text-muted">(izin doğrulanamadı; gönderirken belli olur)</span>}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_1fr]">
          <AssetTile
            channelId={channelId}
            file="banner.png"
            label="Banner"
            info={assets.banner}
            wide
            note={
              bannerTooSmall ? (
                <span className="text-danger">En az 2048×1152 olmalı.</span>
              ) : bannerTooBig ? (
                "6 MB'den büyük: gönderirken JPEG'e sıkıştırılır."
              ) : (
                "2560×1440 JPEG olarak gönderilir."
              )
            }
          />
          <AssetTile
            channelId={channelId}
            file="filigran.png"
            label="Filigran"
            info={assets.watermark}
            note={assets.watermark ? "150×150 saydam PNG olarak gönderilir." : "Kanal klasörüne filigran.png koyulursa gönderilir."}
          />
          <AssetTile
            channelId={channelId}
            file="logo.png"
            label="Profil fotoğrafı"
            info={assets.logo}
            note={
              <>
                YouTube bunu API ile kabul etmiyor: indir, sonra{" "}
                <a href={data.studio.branding} target="_blank" rel="noreferrer" className="text-primary-strong underline-offset-2 hover:underline">
                  Studio › Özelleştirme
                </a>
                &apos;den yükle.
              </>
            }
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <label htmlFor="yt-desc" className="text-[12px] font-semibold">
              Kanal açıklaması
            </label>
            <span className={cn("text-[11px]", descLen > YOUTUBE_LIMITS.descriptionChars ? "text-danger" : "text-muted")}>
              {descLen}/{YOUTUBE_LIMITS.descriptionChars} · ilk 150 karakter aramada görünür
            </span>
          </div>
          <Textarea
            id="yt-desc"
            rows={6}
            value={draft.description}
            maxLength={YOUTUBE_LIMITS.descriptionChars}
            onChange={(e) => set({ description: e.target.value })}
            placeholder="Boş bırakılırsa kanalın mevcut açıklamasına dokunulmaz."
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_140px_220px]">
          <div className="space-y-1.5">
            <label htmlFor="yt-kw" className="text-[12px] font-semibold">
              Anahtar kelimeler <span className="font-normal text-muted">(virgülle ayır)</span>
            </label>
            <Input id="yt-kw" value={draft.keywords} onChange={(e) => set({ keywords: e.target.value })} />
            <p className="truncate text-[11px] text-muted" title={keywords}>
              YouTube&apos;a giden: {keywords || "—"} ({keywords.length}/{YOUTUBE_LIMITS.keywordsChars})
            </p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="yt-country" className="text-[12px] font-semibold">
              Ülke
            </label>
            <Input id="yt-country" value={draft.country} maxLength={2} placeholder="TR" onChange={(e) => set({ country: e.target.value.toUpperCase() })} />
            <p className="text-[11px] text-muted">Dil: {data.language} (kanal profilinden)</p>
          </div>
          <div className="space-y-1.5">
            <span className="text-[12px] font-semibold">Filigran zamanı</span>
            <Select value={draft.watermarkTiming} onValueChange={(v) => set({ watermarkTiming: v as WatermarkTiming })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WATERMARK_TIMINGS.map((t) => (
                  <SelectItem key={t} value={t}>
                    {WATERMARK_TIMING_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold">Oynatma listeleri</span>
            <Button size="sm" variant="ghost" onClick={() => set({ playlists: [...draft.playlists, { title: "", description: "" }] })}>
              <Plus className="h-3.5 w-3.5" /> Liste ekle
            </Button>
          </div>
          {draft.playlists.length === 0 && <p className="text-[12px] text-muted">Liste yok. Eklenenler kanalda aynı adla yoksa herkese açık olarak açılır.</p>}
          {draft.playlists.map((p, i) => (
            <div key={i} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[220px_1fr_auto]">
              <Input
                value={p.title}
                placeholder="Liste adı"
                onChange={(e) => set({ playlists: draft.playlists.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })}
              />
              <Input
                value={p.description}
                placeholder="Kısa açıklama"
                onChange={(e) => set({ playlists: draft.playlists.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })}
              />
              <div className="flex items-center gap-1.5">
                {data.sync.playlistIds[p.title] && (
                  <a
                    href={`https://www.youtube.com/playlist?list=${data.sync.playlistIds[p.title]}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-success"
                    title="YouTube'da var"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                  </a>
                )}
                <button
                  type="button"
                  className="focus-ring rounded-md p-1 text-muted-2 hover:text-danger"
                  aria-label="Listeyi çıkar"
                  onClick={() => set({ playlists: draft.playlists.filter((_, j) => j !== i) })}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-[12px] border border-border bg-surface-2 px-3 py-3">
          <div className="mb-2 text-[12px] font-semibold">Gönderilecekler</div>
          <div className="space-y-1.5">
            {CHANNEL_SYNC_PARTS.map((p) => {
              const last = data.sync.parts[p];
              const can = available(p);
              return (
                <label key={p} className={cn("flex flex-wrap items-start gap-x-2 gap-y-0.5 text-[13px]", !can && "opacity-55")}>
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]"
                    disabled={!can}
                    checked={can && parts.has(p)}
                    onChange={(e) =>
                      setParts((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(p);
                        else n.delete(p);
                        return n;
                      })
                    }
                  />
                  <span className="font-medium">{CHANNEL_SYNC_PART_LABEL[p]}</span>
                  {last && (
                    <span className={cn("flex min-w-0 basis-full items-start gap-1 pl-6 text-[11.5px]", last.ok ? "text-muted" : "text-danger")}>
                      {last.ok ? <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-success" /> : <XCircle className="mt-0.5 h-3 w-3 shrink-0" />}
                      <span>
                        {formatDate(last.at)} · {last.message}
                      </span>
                    </span>
                  )}
                </label>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            API ile yapılamayanlar (Studio&apos;dan elle): profil fotoğrafı, kanal adı ve kullanıcı adı, yükleme varsayılanları, engellenen kelimeler. Video
            yüklerken kategori, dil, &quot;çocuklara özel değil&quot; ve yapay içerik beyanı panel tarafından zaten gönderiliyor. Her parça günlük
            10.000 birimlik kotadan ~50 birim harcar.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" size="sm" loading={busy === "save"} disabled={!dirty || busy !== null} onClick={() => void save()}>
            <Save className="h-3.5 w-3.5" /> Kaydet
          </Button>
          <Button size="sm" loading={busy === "send"} disabled={!ready || chosen.length === 0 || busy !== null} onClick={() => void send()}>
            <Upload className="h-3.5 w-3.5" /> YouTube&apos;a gönder
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
