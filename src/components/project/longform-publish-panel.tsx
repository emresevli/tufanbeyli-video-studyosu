"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CheckCircle2, Download, ExternalLink, ImagePlus, Link2, RotateCcw, Save, UploadCloud } from "lucide-react";
import { api, postJson, putJson, mediaUrl, mediaDownloadUrl } from "@/lib/client-api";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { ThumbnailGenerator } from "@/components/project/thumbnail-generator";

interface PublishState {
  saved: {
    titles: string[];
    title: string;
    description: string;
    tags: string[];
    pinnedComment: string;
    privacy: "private" | "unlisted" | "public";
    publishAt: string | null;
    edited: boolean;
    uploads: Array<{ target: string; videoId: string; url: string; at: string; note?: string }>;
  };
  video: { path: string; sizeBytes: number; mtimeMs: number } | null;
  thumbnail: string | null;
  youtube: {
    configured: boolean;
    /** Bu anlatinin kanali bagli mi */
    connected: boolean;
    channelTitle: string | null;
    accountKey?: string | null;
    accounts?: Array<{ key: string; youtubeChannelTitle: string | null }>;
  };
  job: { running: boolean; sentBytes: number; totalBytes: number; error: string | null; result: { url: string } | null } | null;
}

/** ISO → datetime-local girdisi (yerel saat) */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Shorts paneliyle ayni numarali adim basligi (bitince yesil tik). */
function StepTitle({ n, title, done }: { n: number; title: string; done?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={cn(
          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
          done ? "bg-success text-white" : "bg-primary-soft text-primary-strong"
        )}
      >
        {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : n}
      </span>
      <span className="text-[13px] font-semibold">{title}</span>
    </div>
  );
}

const PRIVACY_LABEL: Record<PublishState["saved"]["privacy"], string> = {
  private: "Özel",
  unlisted: "Liste dışı",
  public: "Herkese açık",
};

/**
 * YouTube'a yukle: 1 Baslik · aciklama · etiketler (senaryodan otomatik, duzenlenebilir) → 2 Kapak →
 * 3 Gizlilik / yayin zamani → 4 Yukle (ilerleme, sonuc baglantisi). Final video yoksa tek satir uyari.
 */
export function LongformPublishPanel({ projectId }: { projectId: string }) {
  const [state, setState] = React.useState<PublishState | null>(null);
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [tags, setTags] = React.useState("");
  const [pinned, setPinned] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [thumbVersion, setThumbVersion] = React.useState(0);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const apply = React.useCallback((s: PublishState) => {
    setState(s);
    setTitle(s.saved.title);
    setDescription(s.saved.description);
    setTags(s.saved.tags.join(", "));
    setPinned(s.saved.pinnedComment);
  }, []);

  const load = React.useCallback(async () => {
    const s = await api<PublishState>(`/api/projects/${projectId}/longform/publish`, { silent: true }).catch(() => null);
    if (s) apply(s);
  }, [projectId, apply]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Yukleme surerken ilerlemeyi izle (yalnizca ilerleme alanlarini gunceller, yazilanlari ezmez).
  React.useEffect(() => {
    if (!state?.job?.running) return;
    const t = setInterval(async () => {
      const s = await api<PublishState>(`/api/projects/${projectId}/longform/publish`, { silent: true }).catch(() => null);
      if (!s) return;
      setState((prev) => (prev ? { ...prev, job: s.job, saved: { ...prev.saved, uploads: s.saved.uploads } } : s));
      if (!s.job?.running) {
        if (s.job?.error) toast.error(s.job.error);
        else if (s.job?.result) toast.success(`YouTube'a yüklendi: ${s.job.result.url}`);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [state?.job?.running, projectId]);

  async function save(quiet = false) {
    setBusy((b) => b ?? "save");
    try {
      await putJson(`/api/projects/${projectId}/longform/publish`, {
        title,
        description,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        pinnedComment: pinned,
      });
      await load();
      if (!quiet) toast.success("Yayın bilgileri kaydedildi");
    } finally {
      setBusy((b) => (b === "save" ? null : b));
    }
  }

  async function setPrivacy(privacy: string, publishAt: string | null) {
    await putJson(`/api/projects/${projectId}/longform/publish`, { privacy, publishAt });
    setState((prev) => (prev ? { ...prev, saved: { ...prev.saved, privacy: privacy as PublishState["saved"]["privacy"], publishAt } } : prev));
  }

  async function reset() {
    setBusy("reset");
    try {
      await putJson(`/api/projects/${projectId}/longform/publish`, { reset: true });
      await load();
      toast.success("Otomatik taslağa dönüldü");
    } finally {
      setBusy(null);
    }
  }

  async function upload() {
    setBusy("upload");
    try {
      if (dirty) await save(true);
      apply(await postJson<PublishState>(`/api/projects/${projectId}/longform/publish`, { action: "upload" }));
      toast.success("Yükleme başladı");
    } catch {
      // api() hatayi gosterdi
    } finally {
      setBusy(null);
    }
  }

  async function pickThumbnail(file: File) {
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Kapak 2 MB'tan küçük olmalı (YouTube sınırı)");
      return;
    }
    setBusy("thumb");
    try {
      const form = new FormData();
      form.append("thumbnail", file);
      apply(await api<PublishState>(`/api/projects/${projectId}/longform/publish`, { method: "POST", body: form }));
      setThumbVersion((v) => v + 1);
      toast.success("Kapak kaydedildi");
    } catch {
      // api() hatayi gosterdi
    } finally {
      setBusy(null);
    }
  }

  if (!state) return null;

  if (!state.video) {
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-5">
          <UploadCloud className="h-5 w-5 shrink-0 text-muted" />
          <p className="text-[13px] text-muted">Önce Üretim sekmesinde videoyu bitirin; final video hazır olunca yükleme adımları burada açılır.</p>
        </CardContent>
      </Card>
    );
  }

  const job = state.job;
  const pct = job && job.totalBytes ? Math.round((job.sentBytes / job.totalBytes) * 100) : 0;
  const lastUpload = state.saved.uploads.filter((u) => u.target === "main").slice(-1)[0];
  const dirty =
    title !== state.saved.title || description !== state.saved.description || tags !== state.saved.tags.join(", ") || pinned !== state.saved.pinnedComment;
  const scheduled = Boolean(state.saved.publishAt);
  const scheduleInPast = scheduled && new Date(state.saved.publishAt!).getTime() < Date.now();
  const tagCount = tags.split(",").map((t) => t.trim()).filter(Boolean).length;
  const step1Done = Boolean(title.trim()) && !dirty;
  const step3Done = !scheduleInPast;
  const videoMb = Math.round(state.video.sizeBytes / 1024 / 1024);

  return (
    <div className="space-y-4">
      {!state.youtube.connected && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-warning/30 bg-warning-soft/50 px-4 py-3">
          <p className="text-[12.5px] text-warning">
            {state.youtube.configured
              ? "Bu anlatının kanalı YouTube'a bağlı değil."
              : "YouTube bağlantısı henüz kurulmadı (Google Cloud OAuth istemcisi gerekli)."}
          </p>
          <Link href="/settings/youtube" className={buttonVariants({ size: "sm", variant: "outline" })}>
            <Link2 className="h-3.5 w-3.5" /> Bu anlatının kanalını bağlayın
          </Link>
        </div>
      )}

      <Card>
        <CardHeader>
          <StepTitle n={1} title="Başlık · açıklama · etiketler" done={step1Done} />
          <CardDescription>
            Senaryodan otomatik gelir (bölümler, kaynaklar, müzik atfı). İstediğiniz gibi düzenleyip kaydedin.
            {state.saved.edited ? " Elle düzenlendi; senaryo değişse de ezilmez." : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label>Başlık ({title.length}/100)</Label>
            <Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
            {state.saved.titles.length > 1 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {state.saved.titles.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={cn(
                      "max-w-full truncate rounded-full border px-2.5 py-0.5 text-[11px] hover:text-foreground",
                      t === title ? "border-primary/40 bg-primary-soft/50 text-primary-strong" : "border-border text-muted"
                    )}
                    onClick={() => setTitle(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div>
            <Label>Açıklama ({description.length}/5000)</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={10} className="font-mono text-[11.5px]" />
          </div>
          <div>
            <Label>Etiketler ({tagCount}, virgülle ayırın)</Label>
            <Textarea value={tags} onChange={(e) => setTags(e.target.value)} rows={3} className="text-[11.5px]" />
          </div>
          <div>
            <Label>Sabitlenecek ilk yorum (isteğe bağlı; yükledikten sonra kendiniz yazarsınız)</Label>
            <Input value={pinned} onChange={(e) => setPinned(e.target.value)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" loading={busy === "save"} disabled={!dirty || !title.trim()} onClick={() => void save()}>
              <Save className="h-3.5 w-3.5" /> Kaydet
            </Button>
            <Button size="sm" variant="ghost" loading={busy === "reset"} disabled={busy !== null} onClick={() => void reset()}>
              <RotateCcw className="h-3.5 w-3.5" /> Otomatik taslağa dön
            </Button>
            {dirty && <span className="text-[11.5px] text-warning">Kaydedilmemiş değişiklik var</span>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <StepTitle n={2} title="Kapak" done={Boolean(state.thumbnail)} />
          <CardDescription>
            Kapak üret: birkaç hazır tasarım çıkar, beğendiğinize tıklayın. Ya da kendi kapağınızı yükleyin (JPG/PNG, 1280×720, 2 MB'tan küçük).
            Panel kapak.jpg / kapak.png olarak saklar.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ThumbnailGenerator
            projectId={projectId}
            onSelected={() => {
              void load();
              setThumbVersion((v) => v + 1);
            }}
          />
          <div className="flex flex-wrap items-center gap-4">
            {state.thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`${mediaUrl(state.thumbnail)}&v=${thumbVersion}`}
                alt="Kapak önizlemesi"
                className="aspect-video w-full max-w-[320px] rounded-[12px] border border-border object-cover"
              />
            ) : (
              <div className="flex aspect-video w-full max-w-[320px] items-center justify-center rounded-[12px] border border-dashed border-border bg-surface-2 text-[12px] text-muted">
                Kapak yok
              </div>
            )}
            <div className="space-y-2">
              <Button variant={state.thumbnail ? "outline" : "default"} loading={busy === "thumb"} disabled={busy !== null} onClick={() => fileRef.current?.click()}>
                <ImagePlus className="h-4 w-4" /> {state.thumbnail ? "Kendi kapağımı yükle" : "Kapak yükle"}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void pickThumbnail(file);
                }}
              />
              {state.thumbnail && (
                <a
                  href={mediaDownloadUrl(state.thumbnail)}
                  download
                  className="inline-flex items-center gap-1.5 rounded-[10px] border border-border px-3 py-2 text-[13px] font-medium hover:border-primary/50 hover:text-primary-strong"
                >
                  <Download className="h-4 w-4" /> Kapağı indir
                </a>
              )}
              {!state.thumbnail && <p className="text-[11px] text-muted">Kapaksız da yüklenebilir; YouTube bir kare seçer.</p>}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <StepTitle n={3} title="Gizlilik ve yayın zamanı" done={step3Done} />
          <CardDescription>
            Planlanan video özel yüklenir ve seçtiğiniz saatte kendiliğinden yayına girer. Kategori: Eğitim · çocuklara özel değil ·
            “değiştirilmiş/sentetik içerik” işaretli. Alt yazı videoya gömülü.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label>Görünürlük</Label>
            <Select
              value={scheduled ? "scheduled" : state.saved.privacy}
              onValueChange={(v) =>
                void setPrivacy(
                  v === "scheduled" ? "private" : v,
                  v === "scheduled" ? state.saved.publishAt || new Date(Date.now() + 86_400_000).toISOString() : null
                )
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="private">Özel (önce kontrol)</SelectItem>
                <SelectItem value="unlisted">Liste dışı</SelectItem>
                <SelectItem value="public">Herkese açık</SelectItem>
                <SelectItem value="scheduled">Planla (tarih/saat)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {scheduled && (
            <div>
              <Label>Yayın zamanı</Label>
              <Input
                type="datetime-local"
                value={toLocalInput(state.saved.publishAt)}
                onChange={(e) => void setPrivacy("private", e.target.value ? new Date(e.target.value).toISOString() : null)}
              />
              {scheduleInPast && <p className="mt-1 text-[11px] text-danger">Yayın zamanı geçmişte; ileri bir tarih seçin.</p>}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <StepTitle n={4} title="Yükle" done={Boolean(lastUpload)} />
          <CardDescription>
            final.mp4 · {videoMb} MB ·{" "}
            {scheduled && state.saved.publishAt
              ? `planlı: ${new Date(state.saved.publishAt).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" })}`
              : PRIVACY_LABEL[state.saved.privacy]}
            {state.youtube.connected && state.youtube.channelTitle ? ` · kanal: ${state.youtube.channelTitle}` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {state.youtube.connected ? (
            <Button
              loading={busy === "upload"}
              disabled={Boolean(job?.running) || !title.trim() || scheduleInPast || busy !== null}
              onClick={() => void upload()}
              className="w-full sm:w-auto"
            >
              <UploadCloud className="h-4 w-4" /> {lastUpload ? "Yeniden yükle" : "YouTube'a yükle"}
            </Button>
          ) : (
            <Link href="/settings/youtube" className={cn(buttonVariants({ variant: "outline" }), "w-full sm:w-auto")}>
              <Link2 className="h-4 w-4" /> Bu anlatının kanalını bağlayın
            </Link>
          )}

          {job?.running && (
            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
                <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-[11px] text-muted">
                Yükleniyor: %{pct} ({(job.sentBytes / 1024 / 1024).toFixed(0)} / {(job.totalBytes / 1024 / 1024).toFixed(0)} MB) — panel açık kalsın.
              </p>
            </div>
          )}
          {job && !job.running && job.error && <p className="text-[12px] text-danger">Son deneme başarısız: {job.error}</p>}
          {lastUpload && (
            <div className="rounded-[12px] border border-success/30 bg-success-soft/40 px-3 py-2.5 text-[12px]">
              <div className="inline-flex flex-wrap items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                <span className="font-semibold text-success">Yüklendi</span>
                <span className="text-muted">{new Date(lastUpload.at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</span>
              </div>
              <a href={lastUpload.url} target="_blank" rel="noreferrer" className="mt-1 flex items-center gap-1 break-all text-primary-strong underline">
                {lastUpload.url} <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
              {lastUpload.note ? <p className="mt-1 text-warning">{lastUpload.note}</p> : null}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
