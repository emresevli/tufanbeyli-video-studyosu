"use client";

import * as React from "react";
import { toast } from "sonner";
import { api, del } from "@/lib/client-api";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { LongformSettings } from "@/lib/longform-catalog";
import { FilePickButton } from "@/components/project/longform-own-assets";

interface BrandSummary {
  intro: string | null;
  outro: string | null;
  watermark: string | null;
  fonts: string[];
  titleFont: string | null;
}

type BrandFileKind = "intro" | "outro" | "watermark" | "font";

/** Kanal kimligi: intro/outro karti, filigran, bolum kartlari. Dosyalar tum projelerde ortak (brand/). */
export function BrandingCard({
  settings,
  disabled,
  onChangeSettings,
}: {
  settings: LongformSettings;
  disabled?: boolean;
  onChangeSettings: (next: LongformSettings) => Promise<void>;
}) {
  const [summary, setSummary] = React.useState<BrandSummary | null>(null);
  const [busy, setBusy] = React.useState<BrandFileKind | null>(null);
  const b = settings.branding;

  React.useEffect(() => {
    api<BrandSummary>("/api/brand", { silent: true })
      .then(setSummary)
      .catch(() => {});
  }, []);

  function setBranding(patch: Partial<LongformSettings["branding"]>) {
    void onChangeSettings({ ...settings, branding: { ...b, ...patch } });
  }

  // Surgu birakildiginda (fare surgunun disinda olsa da) ya da odak kaybinda kaydedilir; degismediyse yazilmaz.
  function commitOpacity(value: number) {
    if (value !== b.watermarkOpacity) setBranding({ watermarkOpacity: value });
  }

  async function upload(kind: BrandFileKind, file: File) {
    const formData = new FormData();
    formData.append("kind", kind);
    formData.append("file", file);
    setBusy(kind);
    try {
      setSummary(await api<BrandSummary>("/api/brand", { method: "POST", body: formData }));
      toast.success("Kanal dosyası kaydedildi");
    } finally {
      setBusy(null);
    }
  }

  async function remove(kind: BrandFileKind, name?: string) {
    setBusy(kind);
    try {
      setSummary(await del<BrandSummary>(`/api/brand?kind=${kind}${name ? `&name=${encodeURIComponent(name)}` : ""}`));
    } finally {
      setBusy(null);
    }
  }

  const rows: Array<{
    kind: "intro" | "outro" | "watermark";
    title: string;
    hint: string;
    accept: string;
    file: string | null | undefined;
    enabled: boolean;
    toggle: (v: boolean) => void;
    extra: React.ReactNode;
  }> = [
    {
      kind: "intro",
      title: "Intro",
      hint: "Açılış kartı: görsel yavaşça yaklaşır, siyahtan açılır. Anlatım intro bitince başlar.",
      accept: ".png,.jpg,.jpeg,.webp,.mp4,image/*,video/mp4",
      file: summary?.intro,
      enabled: b.intro,
      toggle: (v) => setBranding({ intro: v }),
      extra: (
        <SecondsInput value={b.introSeconds} min={1} max={20} disabled={disabled} onCommit={(v) => setBranding({ introSeconds: v })} />
      ),
    },
    {
      kind: "outro",
      title: "Outro",
      hint: "Kapanış kartı (abone ol / bitiş ekranı için). Müzik sürer, sonda kısılır.",
      accept: ".png,.jpg,.jpeg,.webp,.mp4,image/*,video/mp4",
      file: summary?.outro,
      enabled: b.outro,
      toggle: (v) => setBranding({ outro: v }),
      extra: (
        <SecondsInput value={b.outroSeconds} min={3} max={30} disabled={disabled} onCommit={(v) => setBranding({ outroSeconds: v })} />
      ),
    },
    {
      kind: "watermark",
      title: "Filigran",
      hint: "Saydam PNG logo, anlatım boyunca sağ altta.",
      accept: ".png,image/png",
      file: summary?.watermark,
      enabled: b.watermark,
      toggle: (v) => setBranding({ watermark: v }),
      extra: (
        <label className="inline-flex items-center gap-2 text-[11px] text-muted">
          Opaklık
          <input
            key={b.watermarkOpacity}
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            defaultValue={b.watermarkOpacity}
            disabled={disabled}
            onPointerUp={(e) => commitOpacity(Number(e.currentTarget.value))}
            onKeyUp={(e) => commitOpacity(Number(e.currentTarget.value))}
            onBlur={(e) => commitOpacity(Number(e.currentTarget.value))}
          />
          <span className="tabular-nums">{Math.round(b.watermarkOpacity * 100)}%</span>
        </label>
      ),
    },
  ];

  return (
    <div className="rounded-[12px] border border-border bg-surface px-3 py-3 space-y-3">
      <div>
        <Label>Kanal kimliği</Label>
        <p className="mt-1 text-[11px] text-muted leading-relaxed">
          Dosyalar bir kez yüklenir, tüm projelerde kullanılır. Her proje için aşağıdan aç / kapat.
        </p>
      </div>
      {rows.map((row) => (
        <div key={row.kind} className="flex flex-col gap-2 rounded-[10px] border border-border bg-surface-2 px-3 py-2.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[12.5px] font-semibold">{row.title}</div>
              <p className="text-[11px] text-muted leading-snug">{row.hint}</p>
            </div>
            <Switch checked={row.enabled} disabled={disabled} onCheckedChange={row.toggle} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <FilePickButton
              accept={row.accept}
              label={row.file ? "Değiştir" : "Yükle"}
              variant="outline"
              loading={busy === row.kind}
              disabled={disabled || busy !== null}
              onFiles={(files) => void upload(row.kind, files[0])}
            />
            {row.file ? (
              <>
                <span className="text-[11.5px] text-muted">{row.file}</span>
                <button
                  type="button"
                  className="text-[11px] text-danger hover:underline disabled:opacity-40"
                  disabled={disabled || busy !== null}
                  onClick={() => void remove(row.kind)}
                >
                  sil
                </button>
              </>
            ) : (
              <span className={cn("text-[11px]", row.enabled ? "text-warning" : "text-muted-2")}>
                {row.enabled ? "Dosya yok, render sırasında atlanır" : "Dosya yok"}
              </span>
            )}
            <span className="ml-auto">{row.extra}</span>
          </div>
        </div>
      ))}
      <div className="flex items-start justify-between gap-3 rounded-[10px] border border-border bg-surface-2 px-3 py-2.5">
        <div>
          <div className="text-[12.5px] font-semibold">Abone ol uyarısı</div>
          <p className="text-[11px] text-muted leading-snug">
            Videoda 3 kez (başta, ortada, sona doğru) 6 sn &quot;abone ol&quot; kartı soldan kayarak gelir. Kart kanalın
            <code> marka/abone.png</code> dosyası; yoksa kanal diline göre Türkçe ya da İngilizce varsayılan.
          </p>
        </div>
        <Switch checked={b.subscribeReminder} disabled={disabled} onCheckedChange={(v) => setBranding({ subscribeReminder: v })} />
      </div>
      <div className="flex flex-col gap-2 rounded-[10px] border border-border bg-surface-2 px-3 py-2.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[12.5px] font-semibold">Bölüm kartları</div>
            <p className="text-[11px] text-muted leading-snug">
              Sahne başlığı <code>Chapter I: …</code>, <code>Bölüm 2 - …</code> veya <code>Epilogue: …</code> ise o sahne
              başlarken ekran hafifçe kararır; &quot;CHAPTER I&quot; ve bölüm adı 3 sn görünür.
            </p>
          </div>
          <Switch checked={b.chapterCards} disabled={disabled} onCheckedChange={(v) => setBranding({ chapterCards: v })} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FilePickButton
            accept=".ttf,.otf"
            label="Yazı tipi yükle"
            variant="outline"
            loading={busy === "font"}
            disabled={disabled || busy !== null}
            onFiles={(files) => void upload("font", files[0])}
          />
          <span className="text-[11.5px] text-muted">
            {summary?.titleFont ? `Kullanılan: ${summary.titleFont}` : "Yazı tipi yok, Georgia kullanılır"}
          </span>
          {(summary?.fonts || []).map((name) => (
            <button
              key={name}
              type="button"
              className="text-[11px] text-muted-2 hover:text-danger"
              disabled={disabled || busy !== null}
              title="Sil"
              onClick={() => void remove("font", name)}
            >
              {name} ×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function SecondsInput({
  value,
  min,
  max,
  disabled,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onCommit: (v: number) => void;
}) {
  const [text, setText] = React.useState(String(value));
  React.useEffect(() => setText(String(value)), [value]);
  return (
    <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
      <input
        type="number"
        min={min}
        max={max}
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const n = Math.min(max, Math.max(min, Number(text) || value));
          setText(String(n));
          if (n !== value) onCommit(n);
        }}
        className="w-14 rounded-[8px] border border-border bg-surface px-2 py-1 text-[12px] tabular-nums"
      />
      sn
    </label>
  );
}
