"use client";

import * as React from "react";
import { toast } from "sonner";
import { CalendarClock, ChevronLeft, ChevronRight, Clapperboard, Download, Play, Plus, RefreshCw, Sparkles, Trash2, Upload, X } from "lucide-react";
import { api, mediaDownloadUrl, mediaUrl, postJson } from "@/lib/client-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { PageHeader } from "@/components/shared";
import { cn, formatBytes, formatDate } from "@/lib/utils";

/**
 * AtiveÜmit Shorts Alanı (04.11 Emre): bir videodan 3-30 otomatik Shorts (PC dökümü + ses tepeleri + yerel model ile komik/güçlü anları bulur)
 * ve/veya elle seçilen anlar; hepsi tek kuyruk işinde, her biri canlı yayın şablonu + birebir altyazı ile. Çıkanlar burada ve
 * Yerel Kanal'da (aTi ve Ümit kanalına bağlı) görünür. Betik: scripts/ativeumit/ativeumit.cjs. scripts/ativeumit/ativeumit.cjs.
 * v2 (05.11): oyun adı + kategori + kanal; PC önce aday listesi çıkarır (render yok), burada onay ekranında oynatıp kaydırarak düzeltilir,
 * yalnız onaylananlar render edilir; her Shorts için başlık/açıklama/etiket otomatik dolar, düzenlenir, "Planla ve yükle" günde 2 yuvaya
 * (15:00 ve 21:00 TR) yerleştirir; sunucu yükleyicisi 24 saat kala gizli+planlı yükler (ativeumit-yayin.ts).
 */
type Video = { name: string; path: string; size: number; modifiedAt: string };
type Moment = { bas: number; bit: number; not?: string };
type Yayin = {
  baslik: string; aciklama: string; etiketler: string[]; kategori: string; durum: "taslak" | "planli" | "yukleniyor" | "yuklendi" | "kontrol";
  kanal?: string; publishAt?: string; url?: string; sonHata?: string; kaynak?: string;
};
type ShortItem = {
  no: number; state: "sirada" | "calisiyor" | "hazir" | "hata"; s: number; e: number; kaynak: "oto" | "elle";
  baslik?: string; neden?: string; model?: number | null; output?: string; error?: string; sablon?: string; yayin?: Yayin | null;
};
type Aday = { no: number; bas: number; bit: number; puan: number | null; neden: string; baslikOnerisi: string; elle: boolean };
type Batch = {
  id: string; video: string; adet: number; elle: number; dil: string; createdAt: string;
  state: "sirada" | "calisiyor" | "bitti" | "hata" | "iptal" | "onay-bekliyor"; step?: string; error?: string; ahead: number; shorts: ShortItem[];
  oyun: string; kategori: string; kanal: string | null; onayAkis: boolean; sure: number; adaylar: Aday[]; onaylandi: boolean;
};
type Kanal = { id: string; name: string; connected: boolean; youtube: string | null };
type PlanKaydi = { id: string; no: number; kanal: string; publishAt: string; baslik: string; durum: Yayin["durum"]; url?: string; sonHata?: string };
type Data = { videolar: Video[]; isler: Batch[]; kanallar: Kanal[]; kategoriler: Array<[string, string]>; plan: PlanKaydi[] };

const trZaman = (iso: string) => new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "long", weekday: "short", hour: "2-digit", minute: "2-digit" });
const YAYIN_DURUM: Record<Yayin["durum"], { label: string; variant: "default" | "info" | "success" | "danger" | "warning" }> = {
  taslak: { label: "Taslak", variant: "default" }, planli: { label: "Planlı", variant: "info" }, yukleniyor: { label: "Yükleniyor", variant: "warning" },
  yuklendi: { label: "YouTube'a yüklendi", variant: "success" }, kontrol: { label: "YouTube'da kontrol et", variant: "danger" },
};

const ACCEPT = ".mp4,.mov,.webm,.mkv,.m4v,video/*";
const BATCH_STATE: Record<Batch["state"], { label: string; variant: "default" | "info" | "success" | "danger" | "warning" }> = {
  "onay-bekliyor": { label: "Onay bekliyor", variant: "warning" },
  sirada: { label: "Kuyrukta sırada", variant: "default" },
  calisiyor: { label: "Çalışıyor", variant: "info" },
  bitti: { label: "Bitti", variant: "success" },
  hata: { label: "Düştü", variant: "danger" },
  iptal: { label: "İptal", variant: "warning" },
};

const fmt = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};
/** "1:02:03", "12:30" ya da "750" → saniye */
const parseTime = (v: string): number | null => {
  const p = v.trim().split(":").map(Number);
  if (!p.length || p.some((x) => !Number.isFinite(x) || x < 0)) return null;
  return p.reduce((t, x) => t * 60 + x, 0);
};

function uploadFile(file: File, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/kutuphane?ad=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `Yükleme başarısız (${xhr.status})`;
      try { msg = (JSON.parse(xhr.responseText) as { error?: string }).error || msg; } catch {}
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("Bağlantı koptu"));
    xhr.send(file);
  });
}

function Toggle<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <>
      {options.map(([k, label]) => (
        <Button key={k} size="sm" variant={value === k ? "default" : "outline"} onClick={() => onChange(k)}>{label}</Button>
      ))}
    </>
  );
}

function NewBatch({ videos, kanallar, kategoriler, onQueued }: { videos: Video[]; kanallar: Kanal[]; kategoriler: Array<[string, string]>; onQueued: () => void }) {
  const [videoPath, setVideoPath] = React.useState("");
  const [oyun, setOyun] = React.useState("");
  const [kategori, setKategori] = React.useState("20");
  const [kanal, setKanal] = React.useState("");
  const [onaysiz, setOnaysiz] = React.useState(false);
  const [oto, setOto] = React.useState(true);
  const [adet, setAdet] = React.useState(10);
  const [anlar, setAnlar] = React.useState<Moment[]>([]);
  const [bas, setBas] = React.useState("");
  const [bit, setBit] = React.useState("");
  const [not, setNot] = React.useState("");
  const [dil, setDil] = React.useState<"tr" | "en">("tr");
  const [sablon, setSablon] = React.useState<"otomatik" | "yok">("otomatik");
  const [goz, setGoz] = React.useState<"kapali" | "acik">("kapali");
  const [busy, setBusy] = React.useState(false);
  const ref = React.useRef<HTMLVideoElement>(null);

  React.useEffect(() => {
    if (!videoPath && videos[0]) setVideoPath(videos[0].path);
  }, [videos, videoPath]);
  React.useEffect(() => setAnlar([]), [videoPath]);

  const now = () => (ref.current ? fmt(ref.current.currentTime) : "");
  const seek = (s: number) => {
    if (!ref.current) return;
    ref.current.currentTime = s;
    void ref.current.play().catch(() => {});
  };

  function addMoment() {
    const a = parseTime(bas), b = parseTime(bit);
    if (a === null || b === null) return toast.error("Başlangıç ve bitişi dk:sn biçiminde gir (ya da “Şu an”a bas)");
    if (b - a < 12 || b - a > 59) return toast.error(`An ${Math.round(b - a)} sn; 12-59 sn olmalı`);
    if (anlar.some((m) => a < m.bit && m.bas < b)) return toast.error("Bu an eklediğin başka bir anla çakışıyor");
    setAnlar([...anlar, { bas: a, bit: b, not: not.trim() || undefined }].sort((x, y) => x.bas - y.bas));
    setBas(""); setBit(""); setNot("");
  }

  const toplam = (oto ? adet : 0) + anlar.length;

  async function submit() {
    if (!oyun.trim()) return toast.error("Oyun adını yaz (başlık, açıklama ve etiketlerde kullanılır)");
    setBusy(true);
    try {
      const r = await postJson<{ queued: string; toplam: number; onayAkis: boolean }>("/api/ativeumit", { action: "olustur", path: videoPath, oyun: oyun.trim(), kategori, kanal: kanal || undefined, onaysiz, adet: oto ? adet : 0, anlar, dil, sablon, goz: goz === "acik" });
      toast.success(r.onayAkis ? `${r.toplam} an aranacak; adaylar hazır olunca onayına gelir` : `${r.toplam} Shorts kuyruğa girdi; ilerleme aşağıda`);
      setAnlar([]);
      onQueued();
    } finally {
      setBusy(false);
    }
  }

  if (!videos.length) {
    return <Card className="p-6 text-center text-[13.5px] text-muted">Henüz video yok. Sağ üstten “Video yükle” ile ekle; Video Kütüphanesi’ndekiler de burada görünür.</Card>;
  }

  return (
    <Card className="space-y-4 p-4 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Video:</span>
        <select
          className="focus-ring h-9 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-[13px]"
          value={videoPath}
          onChange={(e) => setVideoPath(e.target.value)}
        >
          {videos.map((v) => <option key={v.path} value={v.path}>{v.name} · {formatBytes(v.size)}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Oyun:</span>
        <Input className="w-56" placeholder="oyun adı (zorunlu)" value={oyun} onChange={(e) => setOyun(e.target.value)} />
        <span className="ml-3 text-muted">Kategori:</span>
        <select className="focus-ring h-9 rounded-md border border-border bg-surface px-2 text-[13px]" value={kategori} onChange={(e) => setKategori(e.target.value)}>
          {kategoriler.map(([k, ad]) => <option key={k} value={k}>{ad}</option>)}
        </select>
        <span className="ml-3 text-muted">Kanal:</span>
        <select className="focus-ring h-9 rounded-md border border-border bg-surface px-2 text-[13px]" value={kanal} onChange={(e) => setKanal(e.target.value)}>
          <option value="">Yüklerken seç</option>
          {kanallar.map((k) => <option key={k.id} value={k.id} disabled={!k.connected}>{k.name}{k.connected ? "" : " (bağlı değil)"}</option>)}
        </select>
      </div>
      {videoPath && <video ref={ref} className="w-full max-w-3xl rounded-md" src={mediaUrl(videoPath)} controls preload="metadata" />}

      <div className="space-y-2 rounded-md border border-border/60 bg-surface-2 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <span className="font-medium">Otomatik anlar</span>
          <Toggle value={oto ? "acik" : "kapali"} options={[["acik", "Açık"], ["kapali", "Kapalı"]]} onChange={(v) => setOto(v === "acik")} />
        </div>
        {oto && (
          <div className="flex flex-wrap items-center gap-3">
            <input type="range" min={3} max={30} value={adet} onChange={(e) => setAdet(Number(e.target.value))} className="w-64 accent-[var(--color-primary)]" />
            <span className="w-24 font-semibold">{adet} Shorts</span>
            <span className="text-[12px] text-muted">
              PC videonun tamamını yazıya döker, kahkaha/bağırma tepelerini ve konuşmayı puanlar, yerel yapay zekâ komik ve tek başına anlaşılır anları seçer.
            </span>
          </div>
        )}
      </div>

      <div className="space-y-2 rounded-md border border-border/60 bg-surface-2 p-3">
        <div className="flex items-center gap-2">
          <Clapperboard className="h-4 w-4 text-primary" />
          <span className="font-medium">Kendi seçtiğin anlar</span>
          <span className="text-[12px] text-muted">(her biri 12-59 sn; videoyu oynat, “Şu an” ile işaretle)</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input className="w-24" placeholder="başlangıç" value={bas} onChange={(e) => setBas(e.target.value)} />
          <Button size="sm" variant="outline" onClick={() => setBas(now())}>Şu an</Button>
          <Input className="w-24" placeholder="bitiş" value={bit} onChange={(e) => setBit(e.target.value)} />
          <Button size="sm" variant="outline" onClick={() => setBit(now())}>Şu an</Button>
          <Input className="min-w-0 flex-1" placeholder="not (isteğe bağlı, başlık olur)" value={not} onChange={(e) => setNot(e.target.value)} />
          <Button size="sm" onClick={addMoment}><Plus className="h-4 w-4" /> Anı ekle</Button>
        </div>
        {!!anlar.length && (
          <div className="flex flex-wrap gap-2">
            {anlar.map((m, i) => (
              <span key={`${m.bas}-${m.bit}`} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[12px]">
                <button type="button" className="inline-flex items-center gap-1" onClick={() => seek(m.bas)} title="Bu anı oynat">
                  <Play className="h-3 w-3" /> {fmt(m.bas)}-{fmt(m.bit)} ({Math.round(m.bit - m.bas)} sn){m.not ? ` · ${m.not}` : ""}
                </button>
                <button type="button" aria-label="Anı kaldır" onClick={() => setAnlar(anlar.filter((_, x) => x !== i))}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Dil:</span>
        <Toggle value={dil} options={[["tr", "Türkçe"], ["en", "İngilizce"]]} onChange={setDil} />
        <span className="ml-3 text-muted">Düzen:</span>
        <Toggle value={sablon} options={[["otomatik", "Yayın şablonu (kendisi bulsun)"], ["yok", "Normal Shorts"]]} onChange={setSablon} />
        <span className="ml-3 text-muted">Göz kontrolü:</span>
        <Toggle value={goz} options={[["kapali", "Kapalı"], ["acik", "Açık (Claude, token harcar)"]]} onChange={setGoz} />
        <label className="ml-3 inline-flex items-center gap-1.5 text-muted">
          <input type="checkbox" checked={onaysiz} onChange={(e) => setOnaysiz(e.target.checked)} /> Onay beklemeden render et
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
        <span className="text-muted">
          Toplam <b className="text-foreground">{toplam}</b> {onaysiz ? "Shorts" : "aday"} · {onaysiz ? "aynı işte sırayla kesilir" : "önce aday listesi çıkar, sen onaylayınca render edilir"}. YouTube'a yükleme ayrı adımda, planlı.
        </span>
        <Button onClick={() => void submit()} disabled={busy || !videoPath || !toplam}>
          <Clapperboard className="h-4 w-4" /> Kuyruğa koy
        </Button>
      </div>
    </Card>
  );
}

type Satir = { no: number; bas: number; bit: number; secili: boolean; not: string };

/** Onay ekranı: kaynak videoyu oynat, aday pencerelerini kaydır/uzat, onayla → yalnız onaylılar render edilir. */
function OnayEkrani({ b, onChanged }: { b: Batch; onChanged: () => void }) {
  const [satirlar, setSatirlar] = React.useState<Satir[]>(() => b.adaylar.map((a) => ({ no: a.no, bas: a.bas, bit: a.bit, secili: true, not: a.baslikOnerisi || "" })));
  const [sure, setSure] = React.useState(b.sure || 0);
  const [busy, setBusy] = React.useState(false);
  const ref = React.useRef<HTMLVideoElement>(null);
  const durdur = React.useRef<number | null>(null);
  const sinir = (bas: number, bit: number) => bit - bas >= 12 && bit - bas <= 59 && bas >= 0 && (!sure || bit <= sure);
  const oynat = (bas: number, bit: number) => {
    const v = ref.current;
    if (!v) return;
    durdur.current = bit;
    v.currentTime = bas;
    void v.play().catch(() => {});
  };
  const guncelle = (no: number, bas: number, bit: number, goster = true) => {
    if (!sinir(bas, bit)) return toast.error(`Pencere 12-59 sn olmalı ve video süresi içinde kalmalı (${Math.round(bit - bas)} sn)`);
    setSatirlar((l) => l.map((x) => (x.no === no ? { ...x, bas: Math.round(bas * 100) / 100, bit: Math.round(bit * 100) / 100 } : x)));
    if (goster) oynat(bas, bit);
  };
  const secilen = satirlar.filter((x) => x.secili);

  async function onayla() {
    setBusy(true);
    try {
      const r = await postJson<{ toplam: number }>("/api/ativeumit", { eylem: "onayla", id: b.id, anlar: secilen.map(({ no, bas, bit, not }) => ({ no, bas, bit, not })) });
      toast.success(`${r.toplam} Shorts render kuyruğuna girdi`);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <video
        ref={ref} className="w-full max-w-3xl rounded-md" src={`/api/ativeumit?video=${encodeURIComponent(b.id)}`} controls preload="metadata"
        onLoadedMetadata={(e) => setSure(Math.floor(e.currentTarget.duration) || b.sure)}
        onTimeUpdate={(e) => { if (durdur.current !== null && e.currentTarget.currentTime >= durdur.current) { e.currentTarget.pause(); durdur.current = null; } }}
        onPause={() => { if (ref.current && durdur.current !== null && ref.current.currentTime < durdur.current - 0.5) durdur.current = null; }}
      />
      <div className="space-y-2">
        {satirlar.map((x) => {
          const a = b.adaylar.find((y) => y.no === x.no);
          return (
            <div key={x.no} className={cn("space-y-1.5 rounded-md border border-border/60 p-2.5 text-[12.5px]", !x.secili && "opacity-50")}>
              <div className="flex flex-wrap items-center gap-2">
                <input type="checkbox" checked={x.secili} onChange={(e) => setSatirlar((l) => l.map((y) => (y.no === x.no ? { ...y, secili: e.target.checked } : y)))} aria-label="Onayla" />
                <span className="font-semibold">#{x.no}</span>
                <Badge variant={a?.elle ? "warning" : "info"}>{a?.elle ? "Senin" : `Puan ${a?.puan ?? "-"}`}</Badge>
                <span>{fmt(x.bas)} - {fmt(x.bit)}</span>
                <span className={cn("text-muted", !sinir(x.bas, x.bit) && "text-danger")}>({Math.round(x.bit - x.bas)} sn)</span>
                <Button size="sm" variant="outline" onClick={() => oynat(x.bas, x.bit)}><Play className="h-3.5 w-3.5" /> Oynat</Button>
                <span className="ml-2 inline-flex items-center gap-1" title="Pencereyi bütün olarak kaydır (Shift: 1 sn)">
                  <Button size="sm" variant="outline" aria-label="Geri kaydır" onClick={(e) => { const d = e.shiftKey ? 1 : 5; guncelle(x.no, x.bas - d, x.bit - d); }}><ChevronLeft className="h-3.5 w-3.5" /></Button>
                  <span className="text-[11px] text-muted">kaydır</span>
                  <Button size="sm" variant="outline" aria-label="İleri kaydır" onClick={(e) => { const d = e.shiftKey ? 1 : 5; guncelle(x.no, x.bas + d, x.bit + d); }}><ChevronRight className="h-3.5 w-3.5" /></Button>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="text-[11px] text-muted">baş</span>
                  <Button size="sm" variant="outline" onClick={() => guncelle(x.no, x.bas - 1, x.bit)}>-1</Button>
                  <Button size="sm" variant="outline" onClick={() => guncelle(x.no, x.bas + 1, x.bit)}>+1</Button>
                  <span className="ml-1 text-[11px] text-muted">son</span>
                  <Button size="sm" variant="outline" onClick={() => guncelle(x.no, x.bas, x.bit - 1, false)}>-1</Button>
                  <Button size="sm" variant="outline" onClick={() => guncelle(x.no, x.bas, x.bit + 1, false)}>+1</Button>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input className="min-w-0 flex-1" placeholder="not / başlık önerisi" value={x.not} onChange={(e) => setSatirlar((l) => l.map((y) => (y.no === x.no ? { ...y, not: e.target.value } : y)))} />
                {a?.neden && <span className="text-[11.5px] text-muted">{a.neden}</span>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
        <span className="text-muted">{secilen.length}/{satirlar.length} an onaylı. Yalnız onaylananlar render edilir.</span>
        <Button onClick={() => void onayla()} disabled={busy || !secilen.length}><Clapperboard className="h-4 w-4" /> Onayla ve render et</Button>
      </div>
    </div>
  );
}

type Taslak = { baslik: string; aciklama: string; etiketler: string; kategori: string };

/** Yayın ekranı: hazır Shorts'un başlık/açıklama/etiket/kategori düzenlemesi, kanal seçimi, "Planla ve yükle". */
function YayinPaneli({ b, kanallar, kategoriler, onChanged }: { b: Batch; kanallar: Kanal[]; kategoriler: Array<[string, string]>; onChanged: () => void }) {
  const hazir = b.shorts.filter((s) => s.state === "hazir" && s.yayin);
  const [kanal, setKanal] = React.useState(b.kanal && kanallar.find((k) => k.id === b.kanal)?.connected ? b.kanal : "");
  const [taslak, setTaslak] = React.useState<Record<number, Taslak>>({});
  const [sec, setSec] = React.useState<Record<number, boolean>>({});
  const [busy, setBusy] = React.useState(false);
  if (!hazir.length) return null;
  const al = (s: ShortItem): Taslak => taslak[s.no] ?? { baslik: s.yayin!.baslik, aciklama: s.yayin!.aciklama, etiketler: s.yayin!.etiketler.join(", "), kategori: s.yayin!.kategori };
  const yaz = (s: ShortItem, p: Partial<Taslak>) => setTaslak((t) => ({ ...t, [s.no]: { ...al(s), ...p } }));
  const taslaklar = hazir.filter((s) => s.yayin!.durum === "taslak");
  const isaretli = taslaklar.filter((s) => sec[s.no] ?? true);

  async function planla() {
    if (!kanal) return toast.error("Yükleyeceğin kanalı seç");
    setBusy(true);
    try {
      await postJson("/api/ativeumit", { eylem: "planla", id: b.id, kanal, ogeler: isaretli.map((s) => ({ no: s.no, ...al(s), etiketler: al(s).etiketler.split(",").map((x) => x.trim()).filter(Boolean) })) });
      toast.success(`${isaretli.length} Shorts günde 2 yuvaya planlandı`);
      setTaslak({});
      onChanged();
    } finally {
      setBusy(false);
    }
  }
  async function kaldir(no: number) {
    await postJson("/api/ativeumit", { eylem: "planKaldir", id: b.id, no });
    toast.success("Plan kaldırıldı");
    onChanged();
  }

  return (
    <div className="space-y-3 border-t border-border/60 pt-3">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <CalendarClock className="h-4 w-4 text-primary" />
        <span className="font-medium">Yayın bilgisi ve plan</span>
        <span className="ml-2 text-muted">Kanal:</span>
        <select className="focus-ring h-9 rounded-md border border-border bg-surface px-2 text-[13px]" value={kanal} onChange={(e) => setKanal(e.target.value)}>
          <option value="">Seç…</option>
          {kanallar.map((k) => <option key={k.id} value={k.id} disabled={!k.connected}>{k.name}{k.connected ? (k.youtube ? ` · ${k.youtube}` : "") : " (bağlı değil)"}</option>)}
        </select>
        {!kanallar.some((k) => k.connected) && <span className="text-[12px] text-danger">Hiçbir kanal YouTube'a bağlı değil; Kanallar sayfasından bağla.</span>}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {hazir.map((s) => {
          const y = s.yayin!, d = al(s), kilit = y.durum !== "taslak", st = YAYIN_DURUM[y.durum];
          return (
            <div key={s.no} className="flex gap-3 rounded-md border border-border/60 p-2.5">
              <video className="aspect-[9/16] w-28 shrink-0 rounded-md bg-surface-2 object-cover" src={`${mediaUrl(s.output!)}#t=1`} controls preload="metadata" />
              <div className="min-w-0 flex-1 space-y-1.5 text-[12.5px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {!kilit && <input type="checkbox" checked={sec[s.no] ?? true} onChange={(e) => setSec((m) => ({ ...m, [s.no]: e.target.checked }))} aria-label="Planla" />}
                  <span className="font-semibold">Shorts {s.no}</span>
                  <Badge variant={st.variant}>{st.label}</Badge>
                  {y.kaynak && !kilit && <span className="text-[11px] text-muted">{y.kaynak === "model" ? "yerel yapay zekâ" : "şablon"}</span>}
                </div>
                <Input value={d.baslik} disabled={kilit} maxLength={100} onChange={(e) => yaz(s, { baslik: e.target.value })} placeholder="başlık" />
                <Textarea value={d.aciklama} disabled={kilit} rows={3} onChange={(e) => yaz(s, { aciklama: e.target.value })} placeholder="açıklama" />
                <Input value={d.etiketler} disabled={kilit} onChange={(e) => yaz(s, { etiketler: e.target.value })} placeholder="etiketler (virgülle)" />
                <select className="focus-ring h-9 w-full rounded-md border border-border bg-surface px-2 text-[13px] disabled:opacity-60" value={d.kategori} disabled={kilit} onChange={(e) => yaz(s, { kategori: e.target.value })}>
                  {kategoriler.map(([k, ad]) => <option key={k} value={k}>{ad}</option>)}
                </select>
                {y.publishAt && <div className="text-[12px] text-muted">Yayın: <b className="text-foreground">{trZaman(y.publishAt)}</b></div>}
                {y.durum === "yuklendi" && y.url && <a className="text-[12px] text-primary underline" href={y.url} target="_blank" rel="noreferrer">{y.url}</a>}
                {y.durum === "kontrol" && <div className="text-[12px] text-danger">YouTube'da kontrol et: {y.sonHata} Çift yükleme olmasın diye yeniden denenmiyor.</div>}
                {y.durum === "planli" && y.sonHata && <div className="text-[12px] text-danger">Son deneme düştü, 30 dk sonra yeniden: {y.sonHata}</div>}
                {y.durum === "planli" && <Button size="sm" variant="outline" onClick={() => void kaldir(s.no)}><Trash2 className="h-3.5 w-3.5" /> Planı kaldır</Button>}
              </div>
            </div>
          );
        })}
      </div>
      {!!taslaklar.length && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] text-muted">Günde 2 Shorts: 15:00 ve 21:00 (Türkiye saati); şimdiden en az 2 saat sonraki ilk boş yuvadan başlar. Gizli yüklenir, saatinde herkese açılır.</span>
          <Button onClick={() => void planla()} disabled={busy || !kanal || !isaretli.length}><CalendarClock className="h-4 w-4" /> Planla ve yükle ({isaretli.length})</Button>
        </div>
      )}
    </div>
  );
}

function PlanTakvimi({ plan, isler, onChanged }: { plan: PlanKaydi[]; isler: Batch[]; onChanged: () => void }) {
  if (!plan.length) return null;
  const kanalAd = (id: string) => id;
  async function kaldir(p: PlanKaydi) {
    await postJson("/api/ativeumit", { eylem: "planKaldir", id: p.id, no: p.no });
    toast.success("Plan kaldırıldı");
    onChanged();
  }
  return (
    <Card className="mt-6 space-y-2 p-4 text-[13px]">
      <div className="flex items-center gap-2"><CalendarClock className="h-4 w-4 text-primary" /><span className="font-medium">Plan takvimi</span></div>
      {plan.map((p) => {
        const st = YAYIN_DURUM[p.durum], oyun = isler.find((i) => i.id === p.id)?.oyun;
        return (
          <div key={`${p.id}-${p.no}`} className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
            <span className="w-52 shrink-0 font-medium">{trZaman(p.publishAt)}</span>
            <Badge variant={st.variant}>{st.label}</Badge>
            <span className="min-w-0 flex-1 truncate">{oyun ? `${oyun} · ` : ""}Shorts {p.no}: {p.baslik}</span>
            <span className="text-[11.5px] text-muted">{kanalAd(p.kanal)}</span>
            {p.durum === "planli" && <Button size="sm" variant="outline" onClick={() => void kaldir(p)}><Trash2 className="h-3.5 w-3.5" /> Planı kaldır</Button>}
            {p.url && <a className="text-[12px] text-primary underline" href={p.url} target="_blank" rel="noreferrer">YouTube</a>}
          </div>
        );
      })}
    </Card>
  );
}

function ShortCard({ s }: { s: ShortItem }) {
  return (
    <div className="space-y-1.5">
      <div className="relative aspect-[9/16] overflow-hidden rounded-md bg-surface-2">
        {s.output ? (
          <video className="h-full w-full object-cover" src={`${mediaUrl(s.output)}#t=1`} controls preload="metadata" />
        ) : (
          <div className="flex h-full items-center justify-center p-2 text-center text-[12px] text-muted">
            {s.state === "hata" ? s.error || "Düştü" : s.state === "calisiyor" ? "Kesiliyor…" : "Sırada"}
          </div>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <Badge variant={s.kaynak === "elle" ? "warning" : "info"}>{s.kaynak === "elle" ? "Senin" : "Otomatik"}</Badge>
        <span className="text-[11.5px] text-muted">{fmt(s.s)}-{fmt(s.e)}</span>
        {s.output && (
          <a className="ml-auto inline-flex" href={mediaDownloadUrl(s.output)} download aria-label="İndir">
            <Download className="h-4 w-4 text-muted hover:text-foreground" />
          </a>
        )}
      </div>
      {(s.yayin?.baslik || s.baslik) && <div className="line-clamp-2 text-[12.5px] font-medium">{s.yayin?.baslik || s.baslik}</div>}
      {s.neden && <div className="line-clamp-2 text-[11.5px] text-muted">{s.neden}</div>}
    </div>
  );
}

function BatchCard({ b, kanallar, kategoriler, onChanged }: { b: Batch; kanallar: Kanal[]; kategoriler: Array<[string, string]>; onChanged: () => void }) {
  const st = BATCH_STATE[b.state];
  const ready = b.shorts.filter((s) => s.state === "hazir").length;
  const total = b.shorts.length || b.adet + b.elle;
  async function remove() {
    if (!window.confirm("Bu iş ve Shorts'ları kaldırılsın mı? Dosyalar silinmez, _SILINECEK klasörüne taşınır.")) return;
    await postJson("/api/ativeumit", { action: "kaldir", id: b.id });
    toast.success("Kaldırıldı");
    onChanged();
  }
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-medium">{b.video.split(/[\\/]/).pop()}</div>
          <div className="text-[12px] text-muted">
            {formatDate(b.createdAt)}{b.oyun ? ` · ${b.oyun}` : ""} · {b.adet} otomatik + {b.elle} senin{b.step ? ` · ${b.step}` : ""}
            {b.state === "sirada" && b.ahead ? ` · önünde ${b.ahead} iş` : ""}
          </div>
          {b.error && <div className="text-[12px] text-danger">{b.error}</div>}
        </div>
        <Badge variant={st.variant} dot pulse={b.state === "calisiyor"}>{st.label}</Badge>
        {b.state !== "calisiyor" && (
          <Button size="sm" variant="outline" onClick={() => void remove()}><Trash2 className="h-4 w-4" /> Kaldır</Button>
        )}
      </div>
      {b.state === "onay-bekliyor" && b.adaylar.length > 0 && <OnayEkrani b={b} onChanged={onChanged} />}
      {!!b.shorts.length && (
        <>
          <div className="flex items-center gap-3 text-[12px] text-muted">
            <Progress value={(ready / Math.max(1, total)) * 100} className="max-w-xs" />
            {ready}/{total} hazır
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {b.shorts.map((s) => <ShortCard key={s.no} s={s} />)}
          </div>
          <YayinPaneli b={b} kanallar={kanallar} kategoriler={kategoriler} onChanged={onChanged} />
        </>
      )}
    </Card>
  );
}

export default function AtiveUmitPage() {
  const [data, setData] = React.useState<Data | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [upload, setUpload] = React.useState<{ name: string; pct: number } | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const load = React.useCallback(async (silent = false) => {
    setLoading(true);
    try {
      setData(await api<Data>("/api/ativeumit", { silent }));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
    // 30 sn'de bir; sekme gizliyse sorma
    const t = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void load(true);
    }, 30_000);
    return () => window.clearInterval(t);
  }, [load]);

  async function importFiles(files: FileList) {
    for (const file of Array.from(files)) {
      setUpload({ name: file.name, pct: 0 });
      try {
        await uploadFile(file, (pct) => setUpload({ name: file.name, pct }));
        toast.success(`${file.name} yüklendi`);
      } catch (e) {
        toast.error(`${file.name}: ${(e as Error).message}`);
      }
    }
    setUpload(null);
    void load(true);
  }

  return (
    <div>
      <PageHeader
        title="AtiveÜmit Shorts Alanı"
        description="aTi ve Ümit'e özel: yayın videosundan PC komik anları aday olarak bulur, sen onaylarsın; onaylananlar yayın şablonu ve birebir altyazıyla kesilir, başlık/açıklama otomatik dolar, günde 2 Shorts planlı yüklenir."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} /> Yenile
            </Button>
            <Button onClick={() => inputRef.current?.click()} disabled={!!upload}>
              <Upload className="h-4 w-4" /> Video yükle
            </Button>
          </>
        }
      />
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void importFiles(e.target.files);
          e.target.value = "";
        }}
      />
      {upload && (
        <Card className="mb-4 p-3 text-[13px]">
          <div className="mb-1">{upload.name} yükleniyor… %{upload.pct}</div>
          <Progress value={upload.pct} />
        </Card>
      )}

      {data && <NewBatch videos={data.videolar} kanallar={data.kanallar} kategoriler={data.kategoriler} onQueued={() => void load(true)} />}

      <h2 className="section-label mb-2 mt-6">İşler ve çıkan Shorts'lar</h2>
      {!data?.isler.length ? (
        <Card className="p-6 text-center text-[13px] text-muted">Henüz iş yok. Yukarıdan video seç, kaç Shorts istediğini ya da anlarını belirle, “Kuyruğa koy”.</Card>
      ) : (
        <div className="space-y-4">
          {data.isler.map((b) => <BatchCard key={b.id} b={b} kanallar={data.kanallar} kategoriler={data.kategoriler} onChanged={() => void load(true)} />)}
        </div>
      )}
      {data && <PlanTakvimi plan={data.plan} isler={data.isler} onChanged={() => void load(true)} />}
    </div>
  );
}
