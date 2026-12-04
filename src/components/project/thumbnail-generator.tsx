"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, Download, Sparkles } from "lucide-react";
import { api, postJson, mediaUrl, mediaDownloadUrl } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface ThumbState {
  kind: "documentary" | "sports";
  candidates: Array<{ file: string; path: string; label: string; mtimeMs: number }>;
  images: Array<{ name: string; path: string }>;
  suggestions: string[];
  fonts: string[];
  selected: string | null;
}

const AUTO_IMAGE = "__auto__";

/**
 * Kapak uret: adaylar yan yana, tiklanan kapak.jpg olur. Belgeselde arka plan sahne gorsellerinden
 * (otomatik ya da secilen), sporda takim renkleri + skor. Yazi "ANA YAZI | kucuk satir".
 */
export function ThumbnailGenerator({ projectId, onSelected }: { projectId: string; onSelected: () => void }) {
  const [state, setState] = React.useState<ThumbState | null>(null);
  const [text, setText] = React.useState("");
  const [image, setImage] = React.useState(AUTO_IMAGE);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [picked, setPicked] = React.useState<string | null>(null);

  const url = `/api/projects/${projectId}/longform/thumbnails`;

  React.useEffect(() => {
    void api<ThumbState>(url, { silent: true })
      .then(setState)
      .catch(() => null);
  }, [url]);

  async function generate() {
    setBusy("generate");
    try {
      const s = await postJson<ThumbState>(url, {
        text: text.trim() || undefined,
        imageName: image === AUTO_IMAGE ? undefined : image,
        count: 4,
      });
      setState(s);
      setPicked(null);
      toast.success(`${s.candidates.length} kapak hazır; birini seçin`);
    } catch {
      // api() hatayi gosterdi
    } finally {
      setBusy(null);
    }
  }

  async function select(file: string) {
    setBusy(file);
    try {
      setState(await postJson<ThumbState>(url, { action: "select", file }));
      setPicked(file);
      onSelected();
      toast.success("Kapak seçildi");
    } catch {
      // api() hatayi gosterdi
    } finally {
      setBusy(null);
    }
  }

  if (!state) return null;
  const sports = state.kind === "sports";
  const placeholder = state.suggestions[0] ?? (sports ? "FRANSA'DA DÖRT GOL!" : "MIDAS | THE GOLDEN KING");
  const previewImage = image !== AUTO_IMAGE ? state.images.find((i) => i.name === image) : null;

  return (
    <div className="space-y-3 rounded-[14px] border border-border bg-surface-2/40 p-3 sm:p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
        <div>
          <Label>Kapak yazısı (3–5 kelime{sports ? "" : "; küçük satır için | kullanın"})</Label>
          <Input value={text} maxLength={120} placeholder={placeholder} onChange={(e) => setText(e.target.value)} />
        </div>
        {!sports && state.images.length > 0 && (
          <div className="sm:w-[220px]">
            <Label>Arka plan</Label>
            <Select value={image} onValueChange={setImage}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO_IMAGE}>Otomatik (güçlü sahneler)</SelectItem>
                {state.images.map((img) => (
                  <SelectItem key={img.name} value={img.name}>
                    {img.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {state.suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {state.suggestions.slice(0, 6).map((s) => (
            <button
              key={s}
              type="button"
              className={cn(
                "max-w-full truncate rounded-full border px-2.5 py-0.5 text-[11px] hover:text-foreground",
                s === text ? "border-primary/40 bg-primary-soft/50 text-primary-strong" : "border-border text-muted"
              )}
              onClick={() => setText(s)}
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button loading={busy === "generate"} disabled={busy !== null} onClick={() => void generate()}>
          <Sparkles className="h-4 w-4" /> {state.candidates.length ? "Yeniden üret" : "Kapak üret"}
        </Button>
        {previewImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={mediaUrl(previewImage.path)} alt="" className="aspect-video h-12 rounded-[8px] border border-border object-cover" />
        )}
        <span className="text-[11px] text-muted">
          {busy === "generate"
            ? "Kapaklar çiziliyor (10–30 sn)…"
            : state.fonts.length
              ? `Yazı tipleri: ${state.fonts.join(", ")}`
              : "Sistem yazı tipleri (Impact, Arial Black). Daha iyi sonuç için fonts klasörüne Anton / Bebas Neue ekleyin."}
        </span>
      </div>

      {state.candidates.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {state.candidates.map((c) => {
            const active = picked === c.file;
            return (
              <div key={c.file} className="group/kapak relative">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void select(c.file)}
                className={cn(
                  "group relative w-full overflow-hidden rounded-[12px] border text-left transition",
                  active ? "border-primary ring-2 ring-primary/50" : "border-border hover:border-primary/50"
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`${mediaUrl(c.path)}&v=${Math.round(c.mtimeMs)}`} alt={c.label} className="aspect-video w-full object-cover" />
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11.5px]">
                  <span className="truncate text-muted">{c.label}</span>
                  {active ? (
                    <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-success">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Seçili
                    </span>
                  ) : (
                    <span className="shrink-0 text-primary-strong opacity-0 transition group-hover:opacity-100">
                      {busy === c.file ? "Kaydediliyor…" : "Bunu seç"}
                    </span>
                  )}
                </div>
              </button>
              <a
                href={mediaDownloadUrl(c.path)}
                download={c.file}
                title="Bu kapağı indir"
                className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-[8px] bg-black/65 px-2 py-1 text-[11.5px] font-semibold text-white opacity-90 backdrop-blur transition hover:bg-black/80 hover:opacity-100"
              >
                <Download className="h-3.5 w-3.5" /> İndir
              </a>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
