"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CalendarClock, CheckCircle2, ChevronDown, Copy, ExternalLink, Film, RefreshCw, Save, Sparkles, UploadCloud } from "lucide-react";
import { api, postJson, putJson, mediaUrl } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface ShortsSummary {
  text: string;
  hasSpec: boolean;
  shorts: Array<{ slug: string; band: string; sentences: number[]; music: string; title: string; description: string; tags: string[] }>;
  warnings: string[];
  sentences: Array<{ i: number; text: string; seconds: number }>;
  files: Array<{ slug: string; path: string | null; mtimeMs: number | null }>;
  uploads: Record<string, { url: string; at: string; publishAt: string | null }>;
  job: {
    running: boolean;
    current: string | null;
    done: string[];
    failed: Record<string, string>;
    upload: { slug: string; sentBytes: number; totalBytes: number; platform?: "youtube" | "instagram" | "tiktok" } | null;
  } | null;
  youtube: { connected: boolean; channelTitle: string | null };
  social: {
    captions: Record<string, string>;
    plans: Array<{ platform: SocialPlatform; slug: string; publishAt: string; status: "planned" | "running" | "done" | "failed"; error?: string; kind?: "reel" | "story" }>;
    uploads: Record<
      string,
      { instagram?: { url: string | null; at: string }; tiktok?: { mode: string; privacy: string | null; status: string; at: string } }
    >;
    instagram: { username: string | null } | null;
    tiktok: { username: string | null; draftOnly: boolean } | null;
  };
}

type SocialPlatform = "instagram" | "tiktok";

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Ertesi gunden baslayarak her gun 20:00 (Croesus'tan beri kanal duzeni). */
function defaultSlot(k: number): string {
  const d = new Date();
  d.setDate(d.getDate() + 1 + k);
  d.setHours(20, 0, 0, 0);
  return toLocalInput(d);
}

function StepTitle({ n, title, done }: { n: number; title: string; done?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${done ? "bg-success text-white" : "bg-primary-soft text-primary-strong"}`}
      >
        {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : n}
      </span>
      <span className="text-[13px] font-semibold">{title}</span>
    </div>
  );
}

/**
 * Shorts: 1 bolum sec (otomatik en iyi 3 / elle) → 2 tek tusla uret (1080×1920, ses 1.3×) → 3 her birini planla ve yukle.
 */
export function LongformShortsPanel({ projectId, finalReady = true }: { projectId: string; finalReady?: boolean }) {
  const [data, setData] = React.useState<ShortsSummary | null>(null);
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [slots, setSlots] = React.useState<Record<string, string>>({});
  const [advanced, setAdvanced] = React.useState(false);

  const load = React.useCallback(
    async (resetText = false) => {
      const s = await api<ShortsSummary>(`/api/projects/${projectId}/longform/shorts`, { silent: true }).catch(() => null);
      if (!s) return;
      setData(s);
      if (resetText) setText(s.text);
    },
    [projectId]
  );

  React.useEffect(() => {
    void load(true);
  }, [load]);

  const working = Boolean(data?.job?.running || data?.job?.upload);
  React.useEffect(() => {
    if (!working) return;
    const t = setInterval(() => void load(false), 2500);
    return () => clearInterval(t);
  }, [working, load]);

  async function suggest() {
    if (data?.hasSpec && !window.confirm("Mevcut Shorts tarifi silinip yerine otomatik seçilen en iyi 3 bölüm yazılsın mı?")) return;
    setBusy("suggest");
    try {
      const s = await postJson<ShortsSummary>(`/api/projects/${projectId}/longform/shorts`, { action: "suggest", replace: true });
      setData(s);
      setText(s.text);
      toast.success(`${s.shorts.length} Short seçildi. Bakın, beğenirseniz "Shorts üret".`);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    try {
      setData(await putJson<ShortsSummary>(`/api/projects/${projectId}/longform/shorts`, { text }));
      toast.success("Shorts tarifi kaydedildi");
    } finally {
      setBusy(null);
    }
  }

  async function render() {
    setBusy("render");
    try {
      if (text !== data?.text) await putJson(`/api/projects/${projectId}/longform/shorts`, { text });
      setData(await postJson<ShortsSummary>(`/api/projects/${projectId}/longform/shorts`, { action: "render" }));
      toast.success("Shorts üretimi başladı");
    } finally {
      setBusy(null);
    }
  }

  async function upload(slug: string, k: number) {
    const slot = slots[slug] ?? defaultSlot(k);
    setBusy(`up:${slug}`);
    try {
      setData(
        await postJson<ShortsSummary>(`/api/projects/${projectId}/longform/shorts`, {
          action: "upload",
          slug,
          privacy: "private",
          publishAt: slot ? new Date(slot).toISOString() : null,
        })
      );
      toast.success(`${slug} yükleniyor`);
    } finally {
      setBusy(null);
    }
  }

  async function sendSocial(slug: string, platform: SocialPlatform) {
    const name = platform === "instagram" ? "Instagram" : "TikTok";
    if (!window.confirm(`${slug} şimdi ${name}'a gönderilsin mi?`)) return;
    setBusy(`${platform}:${slug}`);
    try {
      setData(await postJson<ShortsSummary>(`/api/projects/${projectId}/longform/shorts`, { action: "social", slug, platform }));
      toast.success(`${slug} ${name}'a gönderiliyor`);
    } finally {
      setBusy(null);
    }
  }

  async function socialPlanAll(reslot: boolean) {
    if (reslot && !window.confirm("Instagram ve TikTok'taki bekleyen planlar silinip sıradaki boş saatlere (günde 3) baştan dizilsin mi?")) return;
    setBusy(reslot ? "social-reslot" : "social-plan");
    try {
      setData(await postJson<ShortsSummary>(`/api/projects/${projectId}/longform/shorts`, { action: "social-plan", reslot }));
      toast.success("Instagram ve TikTok planlandı (günde 3)");
    } finally {
      setBusy(null);
    }
  }

  async function storyPlan() {
    setBusy("story-plan");
    try {
      setData(await postJson<ShortsSummary>(`/api/projects/${projectId}/longform/shorts`, { action: "story-plan" }));
      toast.success("Instagram hikâyeleri planlandı");
    } finally {
      setBusy(null);
    }
  }

  async function scheduleAll() {
    setBusy("all");
    try {
      setData(await postJson<ShortsSummary>(`/api/projects/${projectId}/longform/shorts`, { action: "schedule-all" }));
      toast.success("Shorts sırayla planlanıyor");
    } finally {
      setBusy(null);
    }
  }

  if (!finalReady) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Shorts</CardTitle>
          <CardDescription>Önce uzun videoyu bitirin (Üretim sekmesi). Shorts, bitmiş videonun sesinden ve görsellerinden kesilir.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  if (!data) return null;
  const job = data.job;
  const sentenceText = (i: number) => data.sentences.find((s) => s.i === i)?.text ?? "";
  const secondsOf = (nums: number[]) => Math.round(nums.reduce((sum, i) => sum + (data.sentences.find((s) => s.i === i)?.seconds ?? 0), 0) / 1.3);
  const rendered = data.shorts.filter((s) => data.files.find((f) => f.slug === s.slug)?.path).length;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <StepTitle n={1} title="Bölümleri seç" done={data.hasSpec && data.shorts.length > 0} />
          <CardDescription>
            Panel bitmiş videonun en çarpıcı 3 bölümünü (30–55 sn, tek bölüm içinden, merak uyandıran cümleyle başlayan) kendisi seçer;
            başlık, bant yazısı, etiketler, açıklama ve müzik atfı hazır gelir. İsterseniz elle değiştirin.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button loading={busy === "suggest"} disabled={working} onClick={() => void suggest()}>
              <Sparkles className="h-4 w-4" /> {data.hasSpec ? "Yeniden otomatik seç" : "En iyi 3 bölümü otomatik seç"}
            </Button>
            <button type="button" className="inline-flex items-center gap-1 text-[12px] text-muted underline" onClick={() => setAdvanced((v) => !v)}>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${advanced ? "rotate-180" : ""}`} /> Tarifi elle düzenle (gelişmiş)
            </button>
          </div>

          {data.hasSpec && data.shorts.length > 0 && (
            <div className="grid gap-3 md:grid-cols-3">
              {data.shorts.map((s) => (
                <div key={s.slug} className="rounded-[12px] border border-border bg-surface p-3 space-y-1.5">
                  <div className="text-[11px] font-mono text-muted">{s.slug}</div>
                  <div className="text-[13px] font-semibold leading-snug">{s.band.replace(/\s*\|\s*/g, " ")}</div>
                  <div className="text-[11.5px] text-muted">
                    ~{secondsOf(s.sentences)} sn · {s.sentences.length} cümle
                  </div>
                  <p className="text-[11.5px] leading-relaxed line-clamp-4">{s.sentences.slice(0, 3).map(sentenceText).join(" ")}</p>
                  <p className="text-[11px] text-primary-strong line-clamp-2" title={s.title}>
                    {s.title}
                  </p>
                </div>
              ))}
            </div>
          )}

          {advanced && (
            <div className="space-y-2">
              <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={14} className="font-mono text-[11.5px]" />
              {data.warnings.length ? <p className="text-[11px] text-warning">{data.warnings.join(" · ")}</p> : null}
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" loading={busy === "save"} disabled={text === data.text && data.hasSpec} onClick={() => void save()}>
                  <Save className="h-3.5 w-3.5" /> Kaydet
                </Button>
                <span className="text-[11px] text-muted">Cümle numaraları aşağıdaki listede.</span>
              </div>
              <div className="max-h-56 overflow-auto rounded-[10px] border border-border p-2 text-[11px] leading-relaxed">
                {data.sentences.map((s) => (
                  <div key={s.i}>
                    <span className="text-muted">{s.i}</span> · {s.text} <span className="text-muted">({s.seconds} sn)</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <StepTitle n={2} title="Shorts'ları üret" done={rendered > 0 && rendered === data.shorts.length} />
          <CardDescription>Dikey 1080×1920, ses 1.3× hızlı, altyazı ve başlık bandıyla. Her biri ~1 dakikada hazır.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button loading={busy === "render"} disabled={working || data.shorts.length === 0} onClick={() => void render()}>
            <Film className="h-4 w-4" /> Shorts üret ({data.shorts.length})
          </Button>
          {job?.running ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Üretiliyor: {job.current}
            </span>
          ) : rendered > 0 ? (
            <span className="text-[12px] text-success">
              {rendered}/{data.shorts.length} hazır
            </span>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <StepTitle n={3} title="Planla ve YouTube'a yükle" done={data.shorts.length > 0 && data.shorts.every((s) => data.uploads[s.slug])} />
          <CardDescription>
            Her Short gizli yüklenir ve seçtiğiniz saatte yayına girer (belgesel: yarından itibaren her gün 20:00 · maç sonu: her gün 08:30, 13:00, 19:30; ana videodan en az 1 saat sonra).
            Ana video yüklüyse açıklamanın ilk satırına onun linki eklenir. Ana videoyu yükleyince hazır Shorts kendiliğinden planlanır.
            Kanal Instagram&apos;a bağlıysa her Short aynı saatte Reels olarak da çıkar (panel o saatte açık olmalı).
            {data.youtube.connected ? ` Kanal: ${data.youtube.channelTitle || "bağlı"}.` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.youtube.connected && rendered > 0 && data.shorts.some((s) => !data.uploads[s.slug]) && (
            <Button variant="secondary" loading={busy === "all"} disabled={working} onClick={() => void scheduleAll()}>
              <CalendarClock className="h-4 w-4" /> Hepsini otomatik planla
            </Button>
          )}
          {!data.youtube.connected ? (
            <Link href="/settings/youtube" className="text-[12.5px] text-primary-strong underline">
              Bu anlatının kanalını YouTube&apos;a bağlayın (Ayarlar › YouTube)
            </Link>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.shorts.map((s, k) => {
                const f = data.files.find((x) => x.slug === s.slug);
                const up = data.uploads[s.slug];
                const failed = job?.failed?.[s.slug];
                const uploading = job?.upload?.slug === s.slug && (job.upload.platform ?? "youtube") === "youtube";
                return (
                  <div key={s.slug} className="rounded-[12px] border border-border p-2 space-y-1.5">
                    <div className="text-[11.5px] font-medium truncate" title={s.title}>
                      {s.title}
                    </div>
                    {f?.path ? (
                      <video src={`${mediaUrl(f.path)}&t=${f.mtimeMs}`} controls preload="metadata" className="w-full rounded-[8px] aspect-[9/16] bg-black" />
                    ) : (
                      <div className="aspect-[9/16] rounded-[8px] bg-surface-2 flex items-center justify-center text-[11px] text-muted">önce üretin</div>
                    )}
                    {failed ? <p className="text-[10.5px] text-danger">{failed}</p> : null}
                    {up ? (
                      <a href={up.url} target="_blank" rel="noreferrer" className="text-[11.5px] text-primary-strong underline inline-flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5 text-success" /> Yüklendi{up.publishAt ? ` · ${new Date(up.publishAt).toLocaleString("tr-TR")}` : ""}{" "}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <>
                        <Input
                          type="datetime-local"
                          value={slots[s.slug] ?? defaultSlot(k)}
                          onChange={(e) => setSlots((p) => ({ ...p, [s.slug]: e.target.value }))}
                          className="h-8 text-[11px]"
                        />
                        <Button size="sm" className="w-full" loading={busy === `up:${s.slug}`} disabled={!f?.path || working} onClick={() => void upload(s.slug, k)}>
                          <UploadCloud className="h-3.5 w-3.5" />{" "}
                          {uploading && job?.upload ? `%${Math.round((job.upload.sentBytes / Math.max(1, job.upload.totalBytes)) * 100)}` : "Planla ve yükle"}
                        </Button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <StepTitle n={4} title="Instagram ve TikTok'a gönder" />
          <CardDescription>
            Aynı dikey video Reels ve TikTok'a gider; açıklama Short'un metninden (#shorts ve linkler atılır, sonda &quot;Videonun tamamı YouTube&apos;da&quot;).
            Her hesaba günde 3 video: 08:30 / 13:00 / 19:30 (YouTube saatinden bağımsız). Short YouTube&apos;a planlanınca burada da sıradaki
            boş saate girer; o saatte panel kendisi gönderir (panel açık olmalı). Düğmeler hemen gönderir. TikTok uygulaması denetimden geçmediyse video TikTok&apos;a taslak olarak gider ve TikTok taslağa
            açıklama koymaya izin vermiyor: &quot;Açıklamayı kopyala&quot;ya bas, telefonda Gelen kutusu › bildirimden taslağı aç, yapıştır, paylaş.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {!data.social.instagram && !data.social.tiktok ? (
            <Link href="/settings/sosyal" className="text-[12.5px] text-primary-strong underline">
              Bu anlatının kanalını Instagram ve TikTok&apos;a bağlayın (Sistem › Instagram · TikTok)
            </Link>
          ) : (
            <>
            {rendered > 0 && (
              <div className="flex flex-wrap gap-2 pb-1">
                <Button size="sm" variant="secondary" loading={busy === "social-plan"} disabled={working} onClick={() => void socialPlanAll(false)}>
                  <CalendarClock className="h-3.5 w-3.5" /> Hepsini planla (günde 3)
                </Button>
                <Button size="sm" variant="ghost" loading={busy === "social-reslot"} disabled={working} onClick={() => void socialPlanAll(true)}>
                  Planı baştan diz
                </Button>
                {data.social.instagram && (
                  <Button size="sm" variant="ghost" loading={busy === "story-plan"} disabled={working} onClick={() => void storyPlan()}>
                    Hikâyeleri planla
                  </Button>
                )}
              </div>
            )}
            {data.social.instagram &&
              (() => {
                const st = data.social.plans.filter((x) => x.kind === "story");
                if (!st.length) return null;
                const sonraki = st.filter((x) => x.status === "planned").sort((a, b) => Date.parse(a.publishAt) - Date.parse(b.publishAt))[0];
                return (
                  <p className="text-[11.5px] text-muted">
                    Instagram hikâyeleri: {st.filter((x) => x.status === "done").length} gönderildi · {st.filter((x) => x.status === "planned").length} planlı
                    {st.some((x) => x.status === "failed") ? ` · ${st.filter((x) => x.status === "failed").length} gönderilemedi` : ""}
                    {sonraki ? ` · sıradaki ${new Date(sonraki.publishAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}` : ""}
                    {" "}(günde 4 seri: 09:00 · 13:30 · 18:00 · 21:30, seride 5)
                  </p>
                );
              })()}
            {data.shorts.map((s) => {
              const f = data.files.find((x) => x.slug === s.slug);
              const sent = data.social.uploads[s.slug] ?? {};
              return (
                <div key={s.slug} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border px-3 py-2">
                  <div className="min-w-0 text-[12px]">
                    <div className="truncate font-medium" title={s.title}>
                      {s.title}
                    </div>
                    {data.social.plans
                      .filter((x) => x.slug === s.slug && x.status === "failed")
                      .map((x) => (
                        <p key={`plan-${x.platform}`} className="text-[10.5px] text-danger">
                          {x.platform === "instagram" ? "Instagram" : "TikTok"} planı gönderilemedi: {x.error}
                        </p>
                      ))}
                    {(["instagram", "tiktok"] as const).map((p) =>
                      job?.failed?.[`${p}:${s.slug}`] ? (
                        <p key={p} className="text-[10.5px] text-danger">
                          {p === "instagram" ? "Instagram" : "TikTok"}: {job.failed[`${p}:${s.slug}`]}
                        </p>
                      ) : null
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {data.social.captions[s.slug] ? (
                      <Button
                        size="sm"
                        variant={sent.tiktok?.mode === "draft" ? "default" : "ghost"}
                        title="TikTok taslağı açıklamasız gelir: bunu kopyalayıp TikTok'ta yapıştırın"
                        onClick={() =>
                          void navigator.clipboard.writeText(data.social.captions[s.slug]).then(
                            () => toast.success("Açıklama kopyalandı"),
                            () => toast.error("Kopyalanamadı")
                          )
                        }
                      >
                        <Copy className="h-3.5 w-3.5" /> Açıklamayı kopyala
                      </Button>
                    ) : null}
                    {(["instagram", "tiktok"] as const).map((p) => {
                      const name = p === "instagram" ? "Instagram" : "TikTok";
                      const done = sent[p];
                      const active = job?.upload?.slug === s.slug && job.upload.platform === p;
                      if (!data.social[p]) return null;
                      const plan = !done ? data.social.plans.find((x) => x.platform === p && x.slug === s.slug && x.status !== "done") : undefined;
                      if (plan && plan.status !== "failed")
                        return (
                          <span key={p} className="inline-flex items-center gap-1 text-[11.5px] text-muted" title="Panel bu saatte kendisi gönderir (panel açık olmalı)">
                            <CalendarClock className="h-3.5 w-3.5" /> {name} ·{" "}
                            {plan.status === "running" ? "gönderiliyor" : new Date(plan.publishAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}
                          </span>
                        );
                      if (done)
                        return p === "instagram" && sent.instagram?.url ? (
                          <a key={p} href={sent.instagram.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11.5px] text-primary-strong underline">
                            <CheckCircle2 className="h-3.5 w-3.5 text-success" /> {name} <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span key={p} className="inline-flex items-center gap-1 text-[11.5px] text-success">
                            <CheckCircle2 className="h-3.5 w-3.5" /> {name}
                            {p === "tiktok" && sent.tiktok ? ` · ${sent.tiktok.mode === "draft" ? "taslak" : sent.tiktok.privacy === "SELF_ONLY" ? "yalnız ben" : "paylaşıldı"}` : ""}
                          </span>
                        );
                      return (
                        <Button
                          key={p}
                          size="sm"
                          variant="outline"
                          loading={busy === `${p}:${s.slug}`}
                          disabled={!f?.path || working}
                          onClick={() => void sendSocial(s.slug, p)}
                        >
                          <UploadCloud className="h-3.5 w-3.5" />{" "}
                          {active && job?.upload ? `${name} %${Math.round((job.upload.sentBytes / Math.max(1, job.upload.totalBytes)) * 100)}` : name}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
