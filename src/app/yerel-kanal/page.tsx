"use client";

import * as React from "react";
import { toast } from "sonner";
import { Download, ImagePlus, Save, Trash2, Upload } from "lucide-react";
import { api, mediaDownloadUrl, mediaUrl, postJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared";
import { useChannels } from "@/components/channels-provider";
import { LocalCard, LocalThumb, type LocalChannel, type LocalItem } from "@/components/local-channel";
import { cn } from "@/lib/utils";

/**
 * Yerel Kanal (Emre 04.11): yerel deneme kanalı. Video/Shorts yükle, başlık-açıklama-etiket-kapak ayarla, kanal ve telefon görünümünü önizle,
 * istediğin an gerçek bir kanala bağla (o kanalın sayfasında "Yerel videolar"da görünür). Hiçbir yere yüklenmez.
 */
type Data = { kanal: LocalChannel; ogeler: LocalItem[] };
const NONE = "__yok";

function sendRaw(url: string, file: File, onProgress?: (pct: number) => void): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    if (onProgress) xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let body: { data?: unknown; error?: string } = {};
      try { body = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body.data);
      reject(new Error(body.error || `Yükleme başarısız (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Bağlantı koptu"));
    xhr.send(file);
  });
}

function Editor({ item, onChanged }: { item: LocalItem; onChanged: (next?: LocalItem) => void }) {
  const { channels } = useChannels();
  const [form, setForm] = React.useState({ baslik: item.baslik, aciklama: item.aciklama, etiketler: item.etiketler.join(", "), tur: item.tur, kanalId: item.kanalId ?? NONE });
  const [busy, setBusy] = React.useState(false);
  const coverRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    setForm({ baslik: item.baslik, aciklama: item.aciklama, etiketler: item.etiketler.join(", "), tur: item.tur, kanalId: item.kanalId ?? NONE });
  }, [item]);

  async function save() {
    setBusy(true);
    try {
      const next = await postJson<LocalItem>("/api/yerel-kanal", {
        action: "guncelle", id: item.id, baslik: form.baslik, aciklama: form.aciklama, tur: form.tur,
        etiketler: form.etiketler.split(",").map((x) => x.trim()).filter(Boolean), kanalId: form.kanalId === NONE ? "" : form.kanalId,
      });
      toast.success("Kaydedildi");
      onChanged(next);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Bu öğe yerel kanaldan kaldırılsın mı? (Dosya silinmez, _SILINECEK klasörüne taşınır.)")) return;
    await postJson("/api/yerel-kanal", { action: "kaldir", id: item.id });
    toast.success("Kaldırıldı");
    onChanged();
  }

  const preview: LocalItem = { ...item, baslik: form.baslik, tur: form.tur };
  const shorts = form.tur === "shorts";
  return (
    <Card className="grid gap-5 p-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-3">
        <video key={item.dosya} className={cn("rounded-lg bg-black", shorts ? "mx-auto h-[520px]" : "w-full")} src={mediaUrl(item.dosya)} controls preload="metadata" />
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[12px] text-muted">
            <span>Başlık</span>
            <span className={cn(form.baslik.length > 60 && "text-warning")}>{form.baslik.length}/100{form.baslik.length > 60 ? " · telefonda ~60. karakterden sonra kesilir" : ""}</span>
          </div>
          <Input value={form.baslik} maxLength={100} onChange={(e) => setForm({ ...form, baslik: e.target.value })} />
        </div>
        <div className="space-y-1">
          <div className="text-[12px] text-muted">Açıklama</div>
          <Textarea rows={6} value={form.aciklama} maxLength={5000} onChange={(e) => setForm({ ...form, aciklama: e.target.value })} />
        </div>
        <div className="space-y-1">
          <div className="text-[12px] text-muted">Etiketler (virgülle ayır)</div>
          <Input value={form.etiketler} onChange={(e) => setForm({ ...form, etiketler: e.target.value })} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-muted">Tür:</span>
          {(["video", "shorts"] as const).map((t) => (
            <Button key={t} size="sm" variant={form.tur === t ? "default" : "outline"} onClick={() => setForm({ ...form, tur: t })}>
              {t === "video" ? "Uzun video" : "Shorts"}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-muted">Kanala bağla:</span>
          <div className="min-w-[220px]">
            <Select value={form.kanalId} onValueChange={(v) => setForm({ ...form, kanalId: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Bağlı değil (yalnız yerel)</SelectItem>
                {(channels ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <span className="text-[12px] text-muted">Bağlanan öğe o kanalın sayfasında “Yerel videolar”da görünür; yüklenmez.</span>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button onClick={() => void save()} loading={busy}><Save className="h-4 w-4" /> Kaydet</Button>
          <input
            ref={coverRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const next = (await sendRaw(`/api/yerel-kanal?kapak=${item.id}&ad=${encodeURIComponent(f.name)}`, f)) as LocalItem;
                toast.success("Kapak eklendi");
                onChanged(next);
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          />
          <Button variant="outline" onClick={() => coverRef.current?.click()}><ImagePlus className="h-4 w-4" /> Kapak yükle</Button>
          <a className="inline-flex" href={mediaDownloadUrl(item.dosya)} download>
            <Button variant="outline"><Download className="h-4 w-4" /> İndir</Button>
          </a>
          <Button variant="outline" onClick={() => void remove()}><Trash2 className="h-4 w-4" /> Kaldır</Button>
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <div className="mb-1.5 text-[12px] font-semibold text-muted">Kanal sayfasında</div>
          <div className="w-[260px]"><LocalCard item={preview} /></div>
        </div>
        <div>
          <div className="mb-1.5 text-[12px] font-semibold text-muted">Telefonda (160 px kapak testi)</div>
          <div className="flex w-[300px] gap-2 rounded-lg bg-surface-2 p-2">
            <LocalThumb item={{ ...preview, tur: "video" }} className="w-[160px] shrink-0" />
            <div className="line-clamp-3 text-[12px] font-medium leading-snug">{form.baslik || "(başlıksız)"}</div>
          </div>
        </div>
      </div>
    </Card>
  );
}

export default function LocalChannelPage() {
  const [data, setData] = React.useState<Data | null>(null);
  const [tab, setTab] = React.useState<"video" | "shorts">("video");
  const [selected, setSelected] = React.useState<string | null>(null);
  const [upload, setUpload] = React.useState<{ name: string; pct: number } | null>(null);
  const [uploadKind, setUploadKind] = React.useState<"video" | "shorts">("video");
  const [channelForm, setChannelForm] = React.useState<{ ad: string; aciklama: string } | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const avatarRef = React.useRef<HTMLInputElement>(null);
  const bannerRef = React.useRef<HTMLInputElement>(null);

  const load = React.useCallback(async () => {
    const next = await api<Data>("/api/yerel-kanal", { silent: true });
    setData(next);
    return next;
  }, []);

  React.useEffect(() => {
    void load().then((d) => {
      const id = new URLSearchParams(window.location.search).get("oge");
      const it = id && d.ogeler.find((x) => x.id === id);
      if (it) { setSelected(it.id); setTab(it.tur); }
    });
  }, [load]);

  async function importFiles(files: FileList | File[]) {
    for (const file of Array.from(files)) {
      setUpload({ name: file.name, pct: 0 });
      try {
        const it = (await sendRaw(`/api/yerel-kanal?ad=${encodeURIComponent(file.name)}&tur=${uploadKind}`, file, (pct) => setUpload({ name: file.name, pct }))) as LocalItem;
        toast.success(`${file.name} yerel kanala eklendi`);
        setSelected(it.id);
        setTab(it.tur);
      } catch (e) {
        toast.error(`${file.name}: ${(e as Error).message}`);
      }
    }
    setUpload(null);
    void load();
  }

  async function channelImage(kind: "avatar" | "banner", f?: File) {
    if (!f) return;
    try {
      await sendRaw(`/api/yerel-kanal?kanalGorsel=${kind}&ad=${encodeURIComponent(f.name)}`, f);
      void load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const items = (data?.ogeler ?? []).filter((x) => x.tur === tab);
  const current = data?.ogeler.find((x) => x.id === selected) ?? null;
  const ch = data?.kanal;

  return (
    <div>
      <PageHeader
        title="Yerel Kanal"
        description="Deneme alanı: istediğin videoyu ya da Shorts'u yükle, başlık, açıklama ve kapak ayarla, nasıl görüneceğine bak. Hiçbir yere yüklenmez; istersen gerçek bir kanala bağlarsın."
        actions={
          <>
            {(["video", "shorts"] as const).map((t) => (
              <Button key={t} variant={uploadKind === t ? "default" : "outline"} onClick={() => setUploadKind(t)}>
                {t === "video" ? "Uzun video" : "Shorts"}
              </Button>
            ))}
            <Button onClick={() => fileRef.current?.click()} disabled={!!upload}><Upload className="h-4 w-4" /> Yükle</Button>
          </>
        }
      />
      <input ref={fileRef} type="file" accept=".mp4,.mov,.webm,.mkv,.m4v,video/*" multiple hidden onChange={(e) => { if (e.target.files?.length) void importFiles(e.target.files); e.target.value = ""; }} />
      <input ref={avatarRef} type="file" accept="image/*" hidden onChange={(e) => { void channelImage("avatar", e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={bannerRef} type="file" accept="image/*" hidden onChange={(e) => { void channelImage("banner", e.target.files?.[0]); e.target.value = ""; }} />

      {upload && (
        <Card className="mb-4 p-3">
          <div className="mb-1 truncate text-[12px]">{upload.name} · %{upload.pct}</div>
          <Progress value={upload.pct} />
        </Card>
      )}

      <Card className="mb-5 overflow-hidden" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) void importFiles(e.dataTransfer.files); }}>
        <button type="button" className="block h-28 w-full bg-surface-3 bg-cover bg-center text-[12px] text-muted" style={ch?.banner ? { backgroundImage: `url(${mediaUrl(ch.banner)})` } : undefined} onClick={() => bannerRef.current?.click()}>
          {!ch?.banner && "Kanal kapağı yükle"}
        </button>
        <div className="flex flex-wrap items-center gap-4 p-4">
          <button type="button" className="h-16 w-16 shrink-0 overflow-hidden rounded-full bg-surface-3 text-[11px] text-muted" onClick={() => avatarRef.current?.click()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {ch?.avatar ? <img src={mediaUrl(ch.avatar)} alt="" className="h-full w-full object-cover" /> : "Logo"}
          </button>
          {channelForm ? (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <Input className="max-w-xs" value={channelForm.ad} onChange={(e) => setChannelForm({ ...channelForm, ad: e.target.value })} />
              <Input className="min-w-0 flex-1" placeholder="Kanal açıklaması" value={channelForm.aciklama} onChange={(e) => setChannelForm({ ...channelForm, aciklama: e.target.value })} />
              <Button size="sm" onClick={async () => { await postJson("/api/yerel-kanal", { action: "kanal", ...channelForm }); setChannelForm(null); void load(); }}>Kaydet</Button>
            </div>
          ) : (
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => ch && setChannelForm({ ad: ch.ad, aciklama: ch.aciklama })}>
              <div className="text-[17px] font-semibold">{ch?.ad ?? "…"}</div>
              <div className="text-[12.5px] text-muted">
                {data ? `${data.ogeler.filter((x) => x.tur === "video").length} video · ${data.ogeler.filter((x) => x.tur === "shorts").length} Shorts` : ""}
                {ch?.aciklama ? ` · ${ch.aciklama}` : " · adı ve açıklamayı değiştirmek için tıkla"}
              </div>
            </button>
          )}
        </div>
        <div className="flex gap-1 border-t border-border/60 px-4">
          {(["video", "shorts"] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} className={cn("border-b-2 px-3 py-2 text-[13px] font-medium", tab === t ? "border-primary" : "border-transparent text-muted")}>
              {t === "video" ? "Videolar" : "Shorts"}
            </button>
          ))}
        </div>
      </Card>

      {current && <div className="mb-5"><Editor item={current} onChanged={(next) => { if (!next) setSelected(null); void load(); }} /></div>}

      {items.length ? (
        <div className={cn("grid gap-4", tab === "shorts" ? "grid-cols-2 sm:grid-cols-4 lg:grid-cols-6" : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4")}>
          {items.map((it) => <LocalCard key={it.id} item={it} active={it.id === selected} onClick={() => setSelected(it.id === selected ? null : it.id)} />)}
        </div>
      ) : (
        <p className="py-6 text-center text-[13px] text-muted">
          {tab === "video" ? "Henüz video yok." : "Henüz Shorts yok."} Yükle ya da buraya sürükle; Video Kütüphanesi'nde “Yerelde tut” ile kesilen Shorts da buraya düşer.
        </p>
      )}
    </div>
  );
}
