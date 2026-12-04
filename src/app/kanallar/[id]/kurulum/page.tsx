"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import { Check, Download, ImagePlus, Loader2, Save, Sparkles, Square, Wand2 } from "lucide-react";
import { api, del, postJson, putJson } from "@/lib/client-api";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormSection, PageHeader } from "@/components/shared";
import { useChannels } from "@/components/channels-provider";
import { useExtraFeatures } from "@/components/extra-features-provider";
import { cn } from "@/lib/utils";
import {
  CHANNEL_ASSET_LABEL,
  CHANNEL_CANDIDATE_COUNT,
  CHANNEL_FORMATS,
  CHANNEL_FORMAT_LABEL,
  CHANNEL_LANGUAGES,
  CHANNEL_LANGUAGE_LABEL,
  CHANNEL_LANGUAGE_PRESETS,
  VOICE_TEMPO_HINT,
  YOUTUBE_CATEGORIES,
  channelLanguagePreset,
  channelNeedsStyleRef,
  templateChannelPrompts,
  type ChannelAssetKind,
  type ChannelFormat,
  type ChannelLanguage,
  type ChannelProfile,
  type ChannelVoiceSettings,
} from "@/lib/channel-setup";

type Profile = Omit<ChannelProfile, "setupProjectId">;

const VOICE_NUMBER_FIELDS: Array<{ key: keyof ChannelVoiceSettings; label: string; step: number }> = [
  { key: "exaggeration", label: "Duygu (exaggeration)", step: 0.05 },
  { key: "cfgWeight", label: "CFG", step: 0.05 },
  { key: "temperature", label: "Sıcaklık", step: 0.05 },
  { key: "seed", label: "Tohum (seed)", step: 1 },
  { key: "sentencePause", label: "Cümle arası es (sn)", step: 0.05 },
  { key: "scenePause", label: "Sahne sonu es (sn)", step: 0.1 },
];
type FileInfo = { name: string; mtimeMs: number };

interface SetupData {
  channel: { id: string; name: string };
  profile: Profile;
  assets: Record<ChannelAssetKind, FileInfo | null>;
  candidates: Record<ChannelAssetKind, FileInfo[]>;
  job: {
    kind: ChannelAssetKind;
    total: number;
    done: number;
    current: string | null;
    errors: string[];
    running: boolean;
    finishedAt: string | null;
  } | null;
}

/**
 * Kanal kurulumu: 1 Kimlik · 2 Gorsel stil · 3 Logo + banner · 4 Kanal varsayilanlari.
 * Promptlari Emre yazar (Hazir sablon ya da, "OpenAI ile yazdirma" ek ozelligi aciksa, Bot onersin);
 * gorseller Flow'da uretilir, aday secilir.
 */
export default function ChannelSetupPage() {
  const { id } = useParams<{ id: string }>();
  const { refresh: refreshChannels } = useChannels();
  const { features } = useExtraFeatures();
  const [data, setData] = React.useState<SetupData | null>(null);
  const [draft, setDraft] = React.useState<Profile | null>(null);
  const [name, setName] = React.useState("");
  const [dirty, setDirty] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [projects, setProjects] = React.useState<Array<{ id: string; name: string }>>([]);
  const [fromProject, setFromProject] = React.useState("");

  const apply = React.useCallback((next: Omit<SetupData, "channel"> & { channel?: SetupData["channel"] }, resetDraft: boolean) => {
    setData((prev) => ({ ...(prev as SetupData), ...next, channel: next.channel ?? prev!.channel }));
    if (resetDraft) {
      setDraft(next.profile);
      setDirty(false);
    }
  }, []);

  const load = React.useCallback(
    async (resetDraft: boolean) => {
      const next = await api<SetupData>(`/api/channels/${id}/setup`, { silent: !resetDraft });
      apply(next, resetDraft);
      if (resetDraft) setName(next.channel.name);
    },
    [id, apply]
  );

  React.useEffect(() => {
    void load(true).catch(() => {});
    api<{ projects: Array<{ id: string; name: string }> }>(`/api/channels/${id}`, { silent: true })
      .then((r) => setProjects(r.projects))
      .catch(() => {});
  }, [id, load]);

  // Flow isi surerken durum 3 sn'de bir yenilenir (taslak korunur)
  const running = Boolean(data?.job?.running);
  React.useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void load(false).catch(() => {}), 3000);
    return () => window.clearInterval(timer);
  }, [running, load]);

  function edit(patch: Partial<Profile>) {
    setDraft((d) => (d ? { ...d, ...patch, prompts: { ...d.prompts, ...(patch.prompts ?? {}) } } : d));
    setDirty(true);
  }

  /** Dil degisince: ses dili de degisir; eski dilin hazir kalibinda kalan alanlar yeni dilin kalibina gecer. */
  function changeLanguage(language: ChannelLanguage) {
    if (!draft) return;
    const oldPreset = CHANNEL_LANGUAGE_PRESETS[draft.language];
    const newPreset = CHANNEL_LANGUAGE_PRESETS[language];
    const patch: Partial<Profile> = { language, voiceLanguage: language };
    for (const key of Object.keys(newPreset) as Array<keyof typeof newPreset>) {
      if (draft[key].trim() === "" || draft[key] === oldPreset[key]) patch[key] = newPreset[key];
    }
    edit(patch);
  }

  async function run<T>(key: string, fn: () => Promise<T>, message?: string): Promise<T | null> {
    setBusy(key);
    try {
      const result = await fn();
      if (message) toast.success(message);
      return result;
    } catch {
      return null;
    } finally {
      setBusy(null);
    }
  }

  /** Taslagi kaydeder (ad degistiyse kanal adini da). Basariliysa true. */
  async function save(quiet = false): Promise<boolean> {
    if (!draft || !data) return false;
    const ok = await run("save", async () => {
      if (name.trim() && name.trim() !== data.channel.name) {
        await api(`/api/channels/${id}`, { method: "PATCH", body: JSON.stringify({ name: name.trim() }) });
        await refreshChannels();
      }
      const next = await putJson<Omit<SetupData, "channel">>(`/api/channels/${id}/setup`, draft);
      apply({ ...next, channel: { id, name: name.trim() || data.channel.name } }, true);
      return true;
    }, quiet ? undefined : "Kaydedildi");
    return ok === true;
  }

  async function suggest() {
    if (dirty && !(await save(true))) return;
    const next = await run("suggest", () => postJson<Omit<SetupData, "channel">>(`/api/channels/${id}/setup/suggest`), "Bot promptları yazdı — düzeltip üretebilirsin");
    if (next) apply(next, true);
  }

  async function generate(kind: ChannelAssetKind) {
    if (dirty && !(await save(true))) return;
    const next = await run(`gen-${kind}`, () => postJson<Omit<SetupData, "channel">>(`/api/channels/${id}/setup/generate`, { kind }), "Flow'da üretim başladı");
    if (next) apply(next, false);
  }

  async function stop() {
    const next = await run("stop", () => del<Omit<SetupData, "channel">>(`/api/channels/${id}/setup/generate`), "Durdurma istendi");
    if (next) apply(next, false);
  }

  async function select(body: Record<string, string>, message: string) {
    const next = await run("select", () => postJson<Omit<SetupData, "channel">>(`/api/channels/${id}/setup/select`, body), message);
    if (next) apply(next, false);
  }

  async function upload(kind: ChannelAssetKind, file: File) {
    const form = new FormData();
    form.append("kind", kind);
    form.append("file", file);
    const next = await run(`up-${kind}`, () => api<Omit<SetupData, "channel">>(`/api/channels/${id}/setup/upload`, { method: "POST", body: form }), `${CHANNEL_ASSET_LABEL[kind]} yüklendi`);
    if (next) apply(next, false);
  }

  if (!data || !draft) {
    return (
      <div>
        <Skeleton className="mb-6 h-32 rounded-[22px]" />
        <Skeleton className="h-96 rounded-[18px]" />
      </div>
    );
  }

  const fileUrl = (info: FileInfo, download = false) =>
    `/api/channels/${id}/file?name=${encodeURIComponent(info.name)}&v=${Math.round(info.mtimeMs)}${download ? "&indir=1" : ""}`;
  const job = data.job;
  const categoryOptions = YOUTUBE_CATEGORIES.some((c) => c.id === draft.youtubeCategoryId)
    ? YOUTUBE_CATEGORIES
    : [...YOUTUBE_CATEGORIES, { id: draft.youtubeCategoryId, label: `Kategori ${draft.youtubeCategoryId}` }];
  const jobBusy = running || busy?.startsWith("gen-");
  const fillTemplates = () => {
    const t = templateChannelPrompts(name.trim() || data.channel.name, draft);
    edit({ prompts: t });
  };

  const stepDone = [
    Boolean(draft.topic.trim()),
    // Mac sonu yorum kanalinda Flow stili gerekmez
    Boolean(data.assets.style) || !channelNeedsStyleRef(draft),
    Boolean(data.assets.logo && data.assets.banner),
    true,
  ];

  /** Bir turun aday kareleri + secili gorsel + yukleme. */
  const AssetBlock = ({ kind, square }: { kind: ChannelAssetKind; square?: boolean }) => {
    const selected = data.assets[kind];
    const candidates = data.candidates[kind];
    const jobHere = job?.kind === kind;
    return (
      <div className="space-y-3">
        {jobHere && (job.running || job.errors.length > 0) && (
          <div className="rounded-[12px] border border-border bg-surface-2 px-3 py-2.5 text-[12px]">
            {job.running ? (
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  {job.current ?? "Hazırlanıyor"} · {job.done}/{job.total} bitti
                </span>
                <Button size="sm" variant="outline" loading={busy === "stop"} onClick={() => void stop()}>
                  <Square className="h-3.5 w-3.5" /> Durdur
                </Button>
              </div>
            ) : null}
            {job.errors.map((e) => (
              <p key={e} className="mt-1 text-danger">
                {e}
              </p>
            ))}
          </div>
        )}
        {candidates.length > 0 && (
          <div className={cn("grid gap-3", square ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4" : "grid-cols-1 sm:grid-cols-2")}>
            {candidates.map((c) => (
              <div key={c.name} className="overflow-hidden rounded-[12px] border border-border bg-surface">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl(c)} alt="" className={cn("w-full object-cover", square ? "aspect-square" : "aspect-video")} />
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <span className="text-[11px] text-muted">{c.name.replace(/^.*-(\d+)\.png$/, "Aday $1")}</span>
                  <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void select({ kind, candidate: c.name }, `${CHANNEL_ASSET_LABEL[kind]} seçildi`)}>
                    <Check className="h-3.5 w-3.5" /> Bunu seç
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {selected ? (
            <div className="flex items-center gap-3 rounded-[12px] border border-success/30 bg-success-soft/40 p-2 pr-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(selected)} alt="" className={cn("rounded-[8px] object-cover", square ? "h-16 w-16" : "h-16 w-28")} />
              <div className="text-[12px]">
                <div className="font-semibold text-success">Seçili {CHANNEL_ASSET_LABEL[kind].toLocaleLowerCase("tr")}</div>
                <a href={fileUrl(selected, true)} className="inline-flex items-center gap-1 text-muted hover:text-primary-strong">
                  <Download className="h-3 w-3" /> İndir
                </a>
              </div>
            </div>
          ) : (
            <span className="text-[12px] text-warning">Henüz seçilmedi.</span>
          )}
          <label className={cn(buttonVariants({ variant: "outline", size: "sm" }), "cursor-pointer")}>
            {busy === `up-${kind}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
            Kendi görselimi yükle
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.webp,image/*"
              className="hidden"
              disabled={busy !== null}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void upload(kind, file);
              }}
            />
          </label>
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-5xl pb-28">
      <PageHeader
        eyebrow="Kanal kurulumu"
        title={data.channel.name}
        description="Dört adım: kimlik, görsel stil, logo + banner, kanal varsayılanları. Promptları yazarsın; görseller Flow'da üretilir ve beğendiğini seçersin."
        actions={
          <Link href={`/kanallar/${id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Kanal sayfası
          </Link>
        }
      />

      <div className="mb-5 flex flex-wrap gap-2">
        {["Kimlik", "Görsel stil", "Logo + banner", "Varsayılanlar"].map((label, i) => (
          <a
            key={label}
            href={`#adim-${i + 1}`}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold",
              stepDone[i] ? "border-success/30 bg-success-soft/50 text-success" : "border-border bg-surface text-muted"
            )}
          >
            {stepDone[i] ? <Check className="h-3.5 w-3.5" /> : <span className="tabular-nums">{i + 1}</span>}
            {label}
          </a>
        ))}
      </div>

      <div className="space-y-4">
        <div id="adim-1">
          <FormSection step={1} title="Kimlik" description="Kanalın adı, konusu, dili, video biçimi, YouTube kategorisi ve açıklama kalıbı.">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <Label>Kanal adı</Label>
                <Input value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setDirty(true); }} />
              </div>
              <div>
                <Label>Video dili</Label>
                <Select value={draft.language} onValueChange={(language) => changeLanguage(language as ChannelLanguage)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CHANNEL_LANGUAGES.map((l) => (
                      <SelectItem key={l} value={l}>
                        {CHANNEL_LANGUAGE_LABEL[l]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-[11px] text-muted">Açıklama, bölüm adları, Shorts metinleri ve YouTube&apos;daki video dili buna göre.</p>
              </div>
              <div>
                <Label>Video biçimi</Label>
                <Select value={draft.format} onValueChange={(format) => edit({ format: format as ChannelFormat })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CHANNEL_FORMATS.map((f) => (
                      <SelectItem key={f} value={f}>
                        {CHANNEL_FORMAT_LABEL[f]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>YouTube kategorisi</Label>
                <Select value={draft.youtubeCategoryId} onValueChange={(youtubeCategoryId) => edit({ youtubeCategoryId })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categoryOptions.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-2">
                <Label>Konu / niş</Label>
                <Textarea rows={2} value={draft.topic} onChange={(e) => edit({ topic: e.target.value })} placeholder="ör. Antik Anadolu ve Ege uygarlıklarının gerçek hikâyeleri" />
              </div>
              <div className="md:col-span-2">
                <Label>Anlatım tonu</Label>
                <Input value={draft.tone} onChange={(e) => edit({ tone: e.target.value })} placeholder="ör. sakin, merak uyandıran belgesel anlatıcısı" />
              </div>
            </div>

            <div className="mt-5 space-y-4 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-semibold">YouTube açıklama kalıbı</div>
                  <p className="mt-0.5 text-[11px] text-muted">Yayın paketi bunlarla kurulur. Kanal adı yerine <code>{"{kanal}"}</code> yazabilirsin.</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => edit(channelLanguagePreset(draft.language))}
                  title="Bölüm/kaynak başlıklarını, bölüm kelimelerini ve abone cümlelerini seçili dile göre doldurur"
                >
                  <Wand2 className="h-3.5 w-3.5" /> {CHANNEL_LANGUAGE_LABEL[draft.language]} kalıbını doldur
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <Label>Kanal tanıtım cümlesi (açıklamanın sonu)</Label>
                  <Textarea rows={2} value={draft.channelTagline} onChange={(e) => edit({ channelTagline: e.target.value })} />
                </div>
                <div>
                  <Label>Hashtag&apos;ler</Label>
                  <Input value={draft.hashtags} onChange={(e) => edit({ hashtags: e.target.value })} placeholder="#Galatasaray #MaçSonu" />
                </div>
                <div>
                  <Label>Sabit etiketler (virgülle)</Label>
                  <Input value={draft.baseTags} onChange={(e) => edit({ baseTags: e.target.value })} placeholder="maç sonu, futbol yorumu" />
                </div>
                <div>
                  <Label>Bölümler başlığı</Label>
                  <Input value={draft.chaptersHeading} onChange={(e) => edit({ chaptersHeading: e.target.value })} placeholder="Bölümler" />
                </div>
                <div>
                  <Label>Kaynaklar başlığı</Label>
                  <Input value={draft.sourcesHeading} onChange={(e) => edit({ sourcesHeading: e.target.value })} placeholder="Kaynaklar" />
                </div>
                <div>
                  <Label>Bölüm kelimeleri</Label>
                  <Input value={draft.chapterWords} onChange={(e) => edit({ chapterWords: e.target.value })} placeholder="Bölüm|Son söz|Giriş" />
                  <p className="mt-1 text-[11px] text-muted">
                    Sahne başlığı bunlardan biriyle başlarsa bölüm kartı ve açıklamada bölüm olur (<code>Bölüm 2: Taktik</code>). &quot;|&quot; ile ayır.
                  </p>
                </div>
                <div>
                  <Label>Başlık eki (isteğe bağlı)</Label>
                  <Input value={draft.titleSuffix} onChange={(e) => edit({ titleSuffix: e.target.value })} placeholder="(Calm History)" />
                </div>
                <div className="md:col-span-2">
                  <Label>Uyarı cümlesi (isteğe bağlı)</Label>
                  <Textarea rows={2} value={draft.disclaimer} onChange={(e) => edit({ disclaimer: e.target.value })} />
                </div>
              </div>
            </div>
          </FormSection>
        </div>

        <div id="adim-2">
          <FormSection
            step={2}
            title="Görsel stil"
            description={
              !channelNeedsStyleRef(draft)
                ? "Maç sonu yorum kanalı Flow görseli kullanmaz (skor/istatistik kartları panelde çizilir): bu adım isteğe bağlı, kurulum onsuz tamamdır."
                : features.openAi
                ? "Temayı yaz, Bot önersin'e bas: dört farklı sahnede aynı stil için prompt gelir. Düzelt, Flow'da üret, birini seç — o kare kanalın stil referansı olur."
                : "Temayı yaz, dört stil promptunu kendin gir (ya da Hazır şablon ile başla). Flow'da üret, birini seç — o kare kanalın stil referansı olur."
            }
          >
            <div className="space-y-4">
              <div>
                <Label>Görsel tema</Label>
                <Textarea rows={2} value={draft.styleTheme} onChange={(e) => edit({ styleTheme: e.target.value })} placeholder="ör. yağlı boya tablo hissi, altın gün doğumu ışığı, sıcak toprak tonları" />
              </div>
              <div className="flex flex-wrap gap-2">
                {features.openAi && (
                  <Button variant="secondary" loading={busy === "suggest"} disabled={busy !== null} onClick={() => void suggest()}>
                    <Sparkles className="h-4 w-4" /> Bot önersin
                  </Button>
                )}
                <Button variant="outline" disabled={busy !== null} onClick={fillTemplates} title="Temaya göre dört hazır prompt yazar; sonra düzeltebilirsin">
                  <Wand2 className="h-4 w-4" /> Hazır şablon
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {Array.from({ length: CHANNEL_CANDIDATE_COUNT.style }, (_, i) => (
                  <div key={i}>
                    <Label>Stil promptu {i + 1}</Label>
                    <Textarea
                      rows={4}
                      value={draft.prompts.style[i] ?? ""}
                      onChange={(e) => {
                        const style = [...draft.prompts.style];
                        while (style.length <= i) style.push("");
                        style[i] = e.target.value;
                        edit({ prompts: { ...draft.prompts, style } });
                      }}
                    />
                  </div>
                ))}
              </div>
              <div>
                <Label>Stil notu</Label>
                <Textarea rows={2} value={draft.styleNote} onChange={(e) => edit({ styleNote: e.target.value })} placeholder="Yeni anlatıların Flow (kendi promptlarım) stil notuna gider" />
              </div>
              <Button loading={busy === "gen-style"} disabled={Boolean(jobBusy) || busy !== null} onClick={() => void generate("style")}>
                <Sparkles className="h-4 w-4" /> Flow&apos;da {CHANNEL_CANDIDATE_COUNT.style} stil örneği üret
              </Button>
              <AssetBlock kind="style" />
              {projects.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <span className="text-[12px] text-muted">ya da bir anlatının stil referansını al:</span>
                  <div className="min-w-[200px]">
                    <Select value={fromProject} onValueChange={setFromProject}>
                      <SelectTrigger>
                        <SelectValue placeholder="Anlatı seç" />
                      </SelectTrigger>
                      <SelectContent>
                        {projects.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button size="sm" variant="outline" disabled={!fromProject || busy !== null} onClick={() => void select({ fromProjectId: fromProject }, "Stil referansı kanala alındı")}>
                    Al
                  </Button>
                </div>
              )}
            </div>
          </FormSection>
        </div>

        <div id="adim-3">
          <FormSection
            step={3}
            title="Logo + banner"
            description="Seçili stil referansıyla üretilir. Logo 16:9 üretilip ortadan kare kırpılır (1024×1024); banner YouTube ölçüsüne (2560×1440) getirilir."
          >
            <div className="space-y-5">
              {!data.assets.style && <p className="text-[12px] text-warning">Önce 2. adımda kanal stilini seç.</p>}
              <div className="space-y-3">
                <Label>Logo promptu</Label>
                <Textarea rows={3} value={draft.prompts.logo} onChange={(e) => edit({ prompts: { ...draft.prompts, logo: e.target.value } })} />
                <Button loading={busy === "gen-logo"} disabled={Boolean(jobBusy) || busy !== null || !data.assets.style} onClick={() => void generate("logo")}>
                  <Sparkles className="h-4 w-4" /> {CHANNEL_CANDIDATE_COUNT.logo} logo üret
                </Button>
                <AssetBlock kind="logo" square />
              </div>
              <div className="space-y-3 border-t border-border pt-4">
                <Label>Banner promptu</Label>
                <Textarea rows={3} value={draft.prompts.banner} onChange={(e) => edit({ prompts: { ...draft.prompts, banner: e.target.value } })} />
                <Button loading={busy === "gen-banner"} disabled={Boolean(jobBusy) || busy !== null || !data.assets.style} onClick={() => void generate("banner")}>
                  <Sparkles className="h-4 w-4" /> {CHANNEL_CANDIDATE_COUNT.banner} banner üret
                </Button>
                <AssetBlock kind="banner" />
              </div>
            </div>
          </FormSection>
        </div>

        <div id="adim-4">
          <FormSection step={4} title="Kanal varsayılanları" description="Bu kanalda açılan her yeni anlatı bunları kendiliğinden alır: stil, ses dili ve tempo, abone cümleleri.">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-4 rounded-[12px] border border-border bg-surface px-3 py-3">
                <div>
                  <Label>Stil referansını yeni anlatılara koy</Label>
                  <p className="mt-1 text-[11px] text-muted leading-relaxed">
                    Kanal stili ve stil notu, yeni anlatının &quot;Flow (kendi promptlarım)&quot; stil referansı olur. Anlatıda zaten
                    bir referans varsa ona dokunulmaz.
                  </p>
                </div>
                <Switch checked={draft.defaults.applyStyleRef} onCheckedChange={(applyStyleRef) => edit({ defaults: { applyStyleRef } })} />
              </div>
              <div className="rounded-[12px] border border-border bg-surface px-3 py-3">
                <Label>Seslendirme</Label>
                <p className="mt-1 text-[11px] text-muted leading-relaxed">
                  Kanalın <strong>ilk</strong> anlatısı sesi buradan alır: dil, tempo, aşağıdaki Chatterbox ayarları ve dilin referans sesi
                  (Ses sayfasında o dil için seçilen ses). Sonraki anlatılar kanalın son anlatısının sesini devralır; ses dili her zaman kanalın dili olur.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="col-span-2 sm:col-span-1">
                    <Label>Ses dili</Label>
                    <Select value={draft.voiceLanguage} onValueChange={(v) => edit({ voiceLanguage: v as ChannelLanguage })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CHANNEL_LANGUAGES.map((l) => (
                          <SelectItem key={l} value={l}>
                            {CHANNEL_LANGUAGE_LABEL[l]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <Label>Tempo</Label>
                    <Input
                      type="number"
                      step={0.05}
                      min={0.5}
                      max={2}
                      value={draft.voiceTempo}
                      onChange={(e) => edit({ voiceTempo: Number(e.target.value) || 1 })}
                    />
                  </div>
                  {VOICE_NUMBER_FIELDS.map((f) => (
                    <div key={f.key}>
                      <Label>{f.label}</Label>
                      <Input
                        type="number"
                        step={f.step}
                        value={draft.voiceSettings[f.key] ?? ""}
                        placeholder="dilin ayarı"
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const voiceSettings = { ...draft.voiceSettings };
                          if (raw === "" || !Number.isFinite(Number(raw))) delete voiceSettings[f.key];
                          else voiceSettings[f.key] = Number(raw);
                          setDraft((d) => (d ? { ...d, voiceSettings } : d));
                          setDirty(true);
                        }}
                      />
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-muted">{VOICE_TEMPO_HINT}</p>
              </div>
              <div className="rounded-[12px] border border-border bg-surface px-3 py-3">
                <Label>Beğen / abone ol cümleleri</Label>
                <p className="mt-1 text-[11px] text-muted">Senaryo yazarken öneri: erken çağrı ikinci sahneye, kapanış son sahneye.</p>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div>
                    <Label>Erken abone çağrısı</Label>
                    <Textarea rows={2} value={draft.ctaEarly} onChange={(e) => edit({ ctaEarly: e.target.value })} />
                  </div>
                  <div>
                    <Label>Kapanış (beğen, abone ol, yorum)</Label>
                    <Textarea rows={2} value={draft.ctaClosing} onChange={(e) => edit({ ctaClosing: e.target.value })} />
                  </div>
                </div>
              </div>
              <div className="rounded-[12px] border border-border bg-surface-2 px-3 py-3 text-[12px] text-muted leading-relaxed">
                Görsel hareketi, müzik, alt yazı, render ve intro/outro/filigran ayarları <strong>bu kanalın son anlatısından</strong> gelir.
                Kanalda henüz anlatı yoksa son uzun form anlatıdan gelir. Bunları değiştirmek için kanalın son anlatısının Stüdyo sekmesini düzenle.
              </div>
            </div>
          </FormSection>
        </div>
      </div>

      <div className="sticky bottom-0 z-20 -mx-4 mt-5 border-t border-border surface-glass shadow-raise sm:-mx-6 lg:-mx-10">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-10">
          <p className="text-[12px] text-muted">{dirty ? "Kaydedilmemiş değişiklik var" : "Tüm değişiklikler kayıtlı"}</p>
          <Button onClick={() => void save()} loading={busy === "save"} disabled={!dirty || busy !== null}>
            <Save className="h-4 w-4" /> Kaydet
          </Button>
        </div>
      </div>
    </div>
  );
}
