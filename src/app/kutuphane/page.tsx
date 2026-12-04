"use client";

import * as React from "react";
import { toast } from "sonner";
import { Clapperboard, Download, FolderInput, FolderOutput, RefreshCw, Upload } from "lucide-react";
import { api, mediaDownloadUrl, mediaUrl, postJson } from "@/lib/client-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { PageHeader } from "@/components/shared";
import { cn, formatBytes, formatDate } from "@/lib/utils";

/**
 * Video Kütüphanesi (04.11): bilgisayardan video içe aktar (seç ya da sürükle), VIDEO-GELEN klasörüne bırakılanlar
 * kendiliğinden gelir (Görev Zamanlayıcı 5 dk + sayfa açılışı), her video indirilebilir ya da VIDEO-GIDEN'e aktarılabilir.
 * "Shorts yap": videodan kanal Shorts'u kuyruğa girer (kes → eleştirmen → göz → yayın kapısı); yükleme kararı ana ajanda.
 */
type VideoItem = { name: string; path: string; size: number; modifiedAt: string; source: "library" | "project"; project?: string };
type ShortsJob = {
  id: string; video: string; kanal: "ka" | "en" | "yok"; kanalAd: string; createdAt: string;
  state: "sirada" | "calisiyor" | "hazir" | "hata" | "iptal"; step?: string; error?: string; bant?: string; notes?: string[]; output?: string; ahead?: string[];
};
type LibraryData = {
  inbox: { gelen: string; tasinan: string[]; hata: string[] };
  exportDir: string;
  library: VideoItem[];
  projects: VideoItem[];
  shorts: ShortsJob[];
  shortsVar?: boolean;
};

const ACCEPT = ".mp4,.mov,.webm,.mkv,.m4v,video/*";
const STATE: Record<ShortsJob["state"], { label: string; variant: "default" | "info" | "success" | "danger" | "warning" }> = {
  sirada: { label: "Kuyrukta sırada", variant: "default" },
  calisiyor: { label: "Hazırlanıyor", variant: "info" },
  hazir: { label: "Hazır, kapılardan geçti", variant: "success" },
  hata: { label: "Düştü", variant: "danger" },
  iptal: { label: "İptal", variant: "warning" },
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

const fmtSec = (s: number) => (Math.round(s * 10) / 10).toString();

function ShortsForm({ v, videoRef, onDone }: { v: VideoItem; videoRef: React.RefObject<HTMLVideoElement | null>; onDone: () => void }) {
  const [kanal, setKanal] = React.useState<"ka" | "en" | "yok">("ka");
  const [dil, setDil] = React.useState<"tr" | "en">("tr");
  const [bas, setBas] = React.useState("");
  const [bit, setBit] = React.useState("");
  const [bant, setBant] = React.useState("");
  const [sablon, setSablon] = React.useState<"otomatik" | "yok">("otomatik");
  const [busy, setBusy] = React.useState(false);
  const now = () => (videoRef.current ? fmtSec(videoRef.current.currentTime) : "");

  async function submit() {
    setBusy(true);
    try {
      await postJson("/api/kutuphane", { action: "shorts", path: v.path, kanal, dil, bas, bit, bant, sablon });
      toast.success("Shorts işi kuyruğa girdi; hazır olunca aşağıdaki listede görünür");
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 w-full space-y-3 rounded-md border border-border/60 bg-surface-2 p-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Kanal:</span>
        {(["ka", "en", "yok"] as const).map((k) => (
          <Button key={k} size="sm" variant={kanal === k ? "default" : "outline"} onClick={() => setKanal(k)}>
            {k === "ka" ? "Türkçe kanal" : k === "en" ? "İngilizce kanal" : "Yerelde tut"}
          </Button>
        ))}
      </div>
      {kanal === "yok" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted">Videonun dili:</span>
          {(["tr", "en"] as const).map((d) => (
            <Button key={d} size="sm" variant={dil === d ? "default" : "outline"} onClick={() => setDil(d)}>
              {d === "tr" ? "Türkçe" : "İngilizce"}
            </Button>
          ))}
          <span className="text-[12px] text-muted">Kanal kapanış kartı eklenmez, hiçbir yere yüklenmez; hazır olunca Yerel Kanal bölümüne düşer.</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Aralık (sn):</span>
        <Input className="w-24" inputMode="decimal" placeholder="başlangıç" value={bas} onChange={(e) => setBas(e.target.value)} />
        <Button size="sm" variant="outline" onClick={() => setBas(now())}>Şu an</Button>
        <Input className="w-24" inputMode="decimal" placeholder="bitiş" value={bit} onChange={(e) => setBit(e.target.value)} />
        <Button size="sm" variant="outline" onClick={() => setBit(now())}>Şu an</Button>
      </div>
      <p className="text-[12px] text-muted">
        Aralığı boş bırakırsan konuşmadan en güçlü 20-55 sn'lik bölüm (rakam, isim, soru ile açılan) kendiliğinden seçilir. Elle seçimde 12-59 sn.
        Videonun dili kanalın diliyle aynı olmalı; altyazı ve bant o dilde çıkar.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Üst bant:</span>
        <Input className="min-w-0 flex-1" placeholder="boşsa ilk cümleden; satırları | ile ayır (satır ≤22 harf)" value={bant} onChange={(e) => setBant(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Düzen:</span>
        {(["otomatik", "yok"] as const).map((s) => (
          <Button key={s} size="sm" variant={sablon === s ? "default" : "outline"} onClick={() => setSablon(s)}>
            {s === "otomatik" ? "Şablonu kendisi bulsun" : "Normal Shorts"}
          </Button>
        ))}
        <span className="text-[12px] text-muted">
          Canlı yayın kaydında kameralar üste, oyun ortaya alınır (sohbet sahnesinde iki kamera alt alta). Tanınmayan videoda normal düzen.
        </span>
      </div>
      <div className="flex justify-end">
        <Button size="sm" onClick={() => void submit()} disabled={busy}>
          <Clapperboard className="h-4 w-4" /> Kuyruğa koy
        </Button>
      </div>
    </div>
  );
}

function VideoRow({ v, onQueued, shortsVar }: { v: VideoItem; onQueued: () => void; shortsVar?: boolean }) {
  const [open, setOpen] = React.useState<"none" | "preview" | "shorts">("none");
  const videoRef = React.useRef<HTMLVideoElement>(null);

  async function exportToFolder() {
    const res = await postJson<{ exported: string }>("/api/kutuphane", { action: "disa-aktar", path: v.path });
    toast.success(`Dışa aktarıldı: ${res.exported}`);
  }

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border/60 py-2.5 last:border-0">
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === "none" ? "preview" : "none")}>
        <div className="truncate text-[13.5px] font-medium">{v.project ?? v.name}</div>
        <div className="text-[12px] text-muted">
          {formatBytes(v.size)} · {formatDate(v.modifiedAt)}
        </div>
      </button>
      {shortsVar && (
        <Button size="sm" variant={open === "shorts" ? "default" : "outline"} onClick={() => setOpen(open === "shorts" ? "preview" : "shorts")}>
          <Clapperboard className="h-4 w-4" /> Shorts yap
        </Button>
      )}
      <a className="inline-flex" href={mediaDownloadUrl(v.path)} download>
        <Button size="sm" variant="outline"><Download className="h-4 w-4" /> İndir</Button>
      </a>
      <Button size="sm" variant="outline" onClick={() => void exportToFolder()}>
        <FolderOutput className="h-4 w-4" /> Klasöre aktar
      </Button>
      {open !== "none" && (
        <div className="w-full">
          <video ref={videoRef} className="mt-2 w-full max-w-xl rounded-md" src={mediaUrl(v.path)} controls preload="metadata" />
          {open === "shorts" && <ShortsForm v={v} videoRef={videoRef} onDone={() => { setOpen("none"); onQueued(); }} />}
        </div>
      )}
    </div>
  );
}

function ShortsRow({ s }: { s: ShortsJob }) {
  const [play, setPlay] = React.useState(false);
  const st = STATE[s.state];
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border/60 py-2.5 last:border-0">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-medium">{s.bant || s.video.split(/[\\/]/).pop()}</div>
        <div className="text-[12px] text-muted">
          {s.kanalAd} · {formatDate(s.createdAt)}{s.step ? ` · ${s.step}` : ""}
        </div>
        {!!s.ahead?.length && (
          <div className="text-[12px] text-muted">Önünde {s.ahead.length} iş: {s.ahead.slice(0, 3).join(", ")}{s.ahead.length > 3 ? " …" : ""}</div>
        )}
        {s.error && <div className="text-[12px] text-danger">{s.error}</div>}
        {s.notes?.map((n) => <div key={n} className="text-[12px] text-muted">{n}</div>)}
      </div>
      <Badge variant={st.variant} dot pulse={s.state === "calisiyor"}>{st.label}</Badge>
      {s.output && (
        <>
          <Button size="sm" variant="outline" onClick={() => setPlay(!play)}>İzle</Button>
          <a className="inline-flex" href={mediaDownloadUrl(s.output)} download>
            <Button size="sm" variant="outline"><Download className="h-4 w-4" /> İndir</Button>
          </a>
        </>
      )}
      {play && s.output && <video className="mt-2 h-[480px] rounded-md" src={mediaUrl(s.output)} controls preload="metadata" />}
    </div>
  );
}

export default function VideoLibraryPage() {
  const [data, setData] = React.useState<LibraryData | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [upload, setUpload] = React.useState<{ name: string; pct: number } | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const load = React.useCallback(async (silent = false) => {
    setLoading(true);
    try {
      const next = await api<LibraryData>("/api/kutuphane", { silent });
      setData(next);
      if (next.inbox.tasinan.length) toast.success(`${next.inbox.tasinan.length} video gelen kutusundan çekildi`);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
    // 04.11 hız: 60 sn, yalnız sekme görünürken
    const t = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void load(true);
    }, 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  async function importFiles(files: FileList | File[]) {
    for (const file of Array.from(files)) {
      setUpload({ name: file.name, pct: 0 });
      try {
        await uploadFile(file, (pct) => setUpload({ name: file.name, pct }));
        toast.success(`${file.name} içe aktarıldı`);
      } catch (e) {
        toast.error(`${file.name}: ${(e as Error).message}`);
      }
    }
    setUpload(null);
    void load(true);
  }

  const reload = () => void load(true);

  return (
    <div>
      <PageHeader
        title="Video Kütüphanesi"
        description="Video içe ve dışa aktar, videodan Shorts çıkar. Uygulama klasöründeki data/video-gelen klasörüne bıraktığın her video birkaç dakika içinde buraya kendiliğinden gelir."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} /> Yenile
            </Button>
            <Button onClick={() => inputRef.current?.click()} disabled={!!upload}>
              <Upload className="h-4 w-4" /> Video içe aktar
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

      <Card
        className={cn("mb-6 border-dashed p-6 text-center transition-colors", dragging && "border-primary bg-primary/5")}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length) void importFiles(e.dataTransfer.files);
        }}
      >
        <FolderInput className="mx-auto mb-2 h-6 w-6 text-muted" />
        <div className="text-[13.5px]">Videoyu buraya sürükle ya da “Video içe aktar”a bas</div>
        {data && (
          <div className="mt-1 text-[12px] text-muted">
            Otomatik gelen kutusu: <code>{data.inbox.gelen}</code> · Klasöre aktarılanlar: <code>{data.exportDir}</code>
          </div>
        )}
        {upload && (
          <div className="mx-auto mt-4 max-w-md text-left">
            <div className="mb-1 truncate text-[12px]">{upload.name} · %{upload.pct}</div>
            <Progress value={upload.pct} />
          </div>
        )}
      </Card>

      {!!data?.shorts.length && (
        <>
          <h2 className="mb-1 text-[15px] font-semibold">Shorts işleri</h2>
          <p className="mb-2 text-[12px] text-muted">Hazır olan Shorts'u ajan kontrol edip kanalın Shorts sırasına göre yükler (günde en çok 2 video, aralarında 3 saat).</p>
          <Card className="mb-6 px-4 py-1">
            {data.shorts.map((s) => <ShortsRow key={s.id} s={s} />)}
          </Card>
        </>
      )}

      <h2 className="mb-2 text-[15px] font-semibold">İçe aktarılan videolar</h2>
      <Card className="mb-6 px-4 py-1">
        {data?.library.length ? data.library.map((v) => <VideoRow key={v.path} v={v} onQueued={reload} shortsVar={data?.shortsVar} />) : (
          <p className="py-4 text-[13px] text-muted">Henüz video yok. Yükle ya da gelen kutusu klasörüne bırak.</p>
        )}
      </Card>

      {!!data?.projects.length && (
        <>
          <h2 className="mb-2 text-[15px] font-semibold">Stüdyoda hazırlanan videolar</h2>
          <Card className="px-4 py-1">
            {data.projects.map((v) => <VideoRow key={v.path} v={v} onQueued={reload} shortsVar={data?.shortsVar} />)}
          </Card>
        </>
      )}
    </div>
  );
}
