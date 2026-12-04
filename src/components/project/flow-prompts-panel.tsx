"use client";

import * as React from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, RefreshCw, Sparkles, Square } from "lucide-react";
import { api, mediaUrl, patchJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FilePickButton } from "@/components/project/longform-own-assets";

interface FlowPromptItem {
  code: string;
  prompt: string;
  file: string | null;
  filePath: string | null;
  mtimeMs: number | null;
  error: string | null;
}

interface FlowPromptsSummary {
  hasPromptFile: boolean;
  promptText: string;
  warnings: string[];
  styleRef: { name: string; path: string; mtimeMs: number } | null;
  styleNote: string;
  items: FlowPromptItem[];
  missing: string[];
  job: {
    running: boolean;
    current: string | null;
    queue: string[];
    done: string[];
    failed: string[];
    stopRequested: boolean;
    creditsStart?: number | null;
    creditsNow?: number | null;
    spentByCode?: Record<string, number>;
  } | null;
  credits: { value: number; at: string } | null;
}

function fmtCredits(value: number | null | undefined): string {
  return value == null ? "?" : Math.round(value).toLocaleString("tr-TR");
}

/** Kalan Flow kredisi, son gorselin ve bu isin harcamasi. */
function CreditsLine({ data }: { data: FlowPromptsSummary | null }) {
  if (!data) return null;
  const job = data.job;
  const spent = Object.values(job?.spentByCode ?? {});
  const total = spent.reduce((a, b) => a + b, 0);
  const last = spent.length ? spent[spent.length - 1] : null;
  const avg = spent.length ? total / spent.length : null;
  const remaining = data.credits?.value ?? null;
  const left = data.missing.length;
  if (remaining == null && !spent.length) {
    return <p className="text-[11px] text-muted">Flow kredisi: ilk görselden sonra okunur.</p>;
  }
  return (
    <p className="text-[11px] text-muted leading-relaxed">
      Flow kredisi: <span className="text-foreground font-medium">{fmtCredits(remaining)}</span>
      {data.credits?.at ? ` (${new Date(data.credits.at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })})` : ""}
      {last != null ? ` · son görsel: ${fmtCredits(last)}` : ""}
      {spent.length ? ` · bu iş: ${fmtCredits(total)} (${spent.length} görsel)` : ""}
      {avg != null && left > 0 ? ` · kalan ${left} görsel için ~${fmtCredits(avg * left)}` : ""}
    </p>
  );
}

/**
 * Flow (kendi promptlarim): prompts.md'deki her kod (### S05a) Flow'da stil
 * referansiyla uretilir ve my-images/S05a.png olur. Var olan gorselin uzerine
 * yazilmaz; yeniden uretim yalnizca secilen kod icin yapilir.
 */
export function FlowPromptsPanel({
  projectId,
  disabled,
  onChanged,
}: {
  projectId: string;
  disabled?: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const base = `/api/projects/${projectId}/longform/flow-prompts`;
  const [data, setData] = React.useState<FlowPromptsSummary | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [styleNote, setStyleNote] = React.useState("");
  const wasRunning = React.useRef(false);

  const load = React.useCallback(async () => {
    const next = await api<FlowPromptsSummary>(base, { silent: true });
    setData(next);
    return next;
  }, [base]);

  React.useEffect(() => {
    void load().then((next) => setStyleNote(next.styleNote)).catch(() => {});
  }, [load]);

  const running = Boolean(data?.job?.running);
  React.useEffect(() => {
    if (!running) {
      if (wasRunning.current) {
        wasRunning.current = false;
        void onChanged();
      }
      return;
    }
    wasRunning.current = true;
    const timer = window.setInterval(() => void load().catch(() => {}), 3000);
    return () => window.clearInterval(timer);
  }, [running, load, onChanged]);

  async function postForm(field: string, value: File | string, key: string, done: string) {
    const formData = new FormData();
    formData.append(field, value);
    setBusy(key);
    try {
      setData(await api<FlowPromptsSummary>(base, { method: "POST", body: formData }));
      toast.success(done);
    } finally {
      setBusy(null);
    }
  }

  async function generate(body: { codes?: string[]; regenerate?: boolean }, key: string) {
    setBusy(key);
    try {
      setData(await patchJson<FlowPromptsSummary>(base, { action: "generate", ...body }));
    } finally {
      setBusy(null);
    }
  }

  async function stop() {
    setBusy("stop");
    try {
      setData(await patchJson<FlowPromptsSummary>(base, { action: "stop" }));
      toast.message("Sıradaki görselden önce durur");
    } finally {
      setBusy(null);
    }
  }

  const items = data?.items ?? [];
  const failed = items.filter((i) => !i.file && i.error);
  const locked = disabled || busy !== null || running;
  const job = data?.job;

  return (
    <div className="rounded-[12px] border border-border bg-surface px-3 py-3 space-y-3">
      <p className="text-[11px] text-muted leading-relaxed">
        <code>prompts.md</code>: her görsel için <code>### S05a</code> başlığı, altında İngilizce istem. Bot her istemi
        Flow&apos;da stil referansıyla üretir ve <code>S05a.png</code> olarak kendi görsellerine kaydeder; karelere
        eşleşme “Kendi görsellerim” ile aynıdır. Hazır görselin üzerine yazılmaz.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <FilePickButton
          accept=".md,.txt,text/markdown,text/plain"
          label={data?.hasPromptFile ? "Prompt dosyasını değiştir" : "Prompt dosyası yükle"}
          loading={busy === "prompts"}
          disabled={locked}
          onFiles={([file]) => void postForm("promptFile", file, "prompts", "Prompt dosyası kaydedildi")}
        />
        <FilePickButton
          accept=".png,.jpg,.jpeg,.webp,image/*"
          label={data?.styleRef ? "Stil referansını değiştir" : "Stil referansı seç"}
          loading={busy === "style"}
          disabled={locked}
          onFiles={([file]) => void postForm("styleRef", file, "style", "Stil referansı kaydedildi")}
        />
        <span className="text-[11.5px] text-muted">
          {items.length} kod · {items.length - (data?.missing.length ?? 0)} hazır · {data?.missing.length ?? 0} eksik
        </span>
      </div>

      <div className="flex flex-wrap items-start gap-3">
        {data?.styleRef ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`${mediaUrl(data.styleRef.path)}&v=${Math.round(data.styleRef.mtimeMs)}`}
            alt="Stil referansı"
            className="h-20 w-auto rounded-[8px] border border-border"
          />
        ) : (
          <p className="text-[11px] text-warning">Stil referansı seçilmedi.</p>
        )}
        <div className="flex-1 min-w-[220px] space-y-1">
          <label className="text-[11px] text-muted">Her istemin sonuna eklenen stil cümlesi</label>
          <textarea
            value={styleNote}
            onChange={(e) => setStyleNote(e.target.value)}
            rows={2}
            disabled={locked}
            className="w-full rounded-[10px] border border-border bg-surface px-2 py-1.5 text-[11.5px]"
          />
          {data && styleNote !== data.styleNote && (
            <Button
              size="sm"
              variant="outline"
              loading={busy === "note"}
              disabled={locked}
              onClick={() => void postForm("styleNote", styleNote, "note", "Stil cümlesi kaydedildi")}
            >
              <Check className="h-3.5 w-3.5" /> Kaydet
            </Button>
          )}
        </div>
      </div>

      {data?.warnings.length ? (
        <p className="text-[11px] text-warning">Dosya uyarıları: {data.warnings.join(" · ")}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <>
            <span className="text-[11.5px] text-muted inline-flex items-center gap-1.5">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Üretiliyor: {job?.current ?? "…"} ({(job?.done.length ?? 0) + (job?.failed.length ?? 0)}/
              {job?.queue.length ?? 0})
              {job?.stopRequested ? " · durduruluyor" : ""}
            </span>
            <Button size="sm" variant="outline" loading={busy === "stop"} disabled={job?.stopRequested} onClick={() => void stop()}>
              <Square className="h-3.5 w-3.5" /> Durdur
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            loading={busy === "all"}
            disabled={locked || !data?.hasPromptFile || !data?.styleRef || (data?.missing.length ?? 0) === 0}
            onClick={() => void generate({}, "all")}
          >
            <Sparkles className="h-3.5 w-3.5" /> Eksikleri Flow ile üret ({data?.missing.length ?? 0})
          </Button>
        )}
      </div>

      <CreditsLine data={data} />

      {(data?.missing.length ?? 0) > 0 && (
        <p className="text-[11px] text-warning leading-relaxed">Eksik: {data!.missing.join(", ")}</p>
      )}
      {failed.length > 0 && (
        <div className="text-[11px] text-danger space-y-0.5">
          {failed.map((i) => (
            <div key={i.code} className="inline-flex items-start gap-1.5 w-full">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                <b>{i.code}</b> başarısız: {i.error}
              </span>
            </div>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {items.map((item) => {
            const active = job?.running && job.current === item.code;
            return (
              <div
                key={item.code}
                className={cn(
                  "rounded-[10px] border p-1.5 space-y-1",
                  active ? "border-primary ring-1 ring-primary/30" : item.file ? "border-border" : "border-warning/50"
                )}
              >
                <div className="aspect-video rounded-[6px] bg-surface-2 overflow-hidden flex items-center justify-center">
                  {item.filePath ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`${mediaUrl(item.filePath)}&v=${Math.round(item.mtimeMs ?? 0)}`}
                      alt={item.code}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-[10.5px] text-muted">{active ? "üretiliyor…" : item.error ? "başarısız" : "yok"}</span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11.5px] font-semibold">{item.code}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[10.5px]"
                    loading={busy === `one:${item.code}`}
                    disabled={locked || !data?.styleRef}
                    title={item.prompt}
                    onClick={() => {
                      if (item.file && !window.confirm(`${item.code} yeniden üretilsin mi? Eski görsel my-images/_eski klasörüne taşınır.`)) return;
                      void generate({ codes: [item.code], regenerate: Boolean(item.file) }, `one:${item.code}`);
                    }}
                  >
                    <RefreshCw className="h-3 w-3" /> {item.file ? "Yeniden üret" : "Üret"}
                  </Button>
                </div>
                <p className="text-[10px] text-muted line-clamp-2" title={item.prompt}>
                  {item.prompt}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
