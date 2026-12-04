"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { api } from "@/lib/client-api";
import { cn } from "@/lib/utils";

interface Snapshot {
  story: { hasText: boolean } | null;
  beats: Array<{ sceneImagePath: string | null }>;
  voiceReady: boolean;
  finalReady: boolean;
  job: { phase: string; finishedAt: string | null } | null;
}

interface PublishState {
  saved: { uploads?: Array<unknown> };
}

interface ShortsState {
  shorts: Array<{ slug: string }>;
  uploads: Record<string, unknown>;
}

export type StepTab = "studio" | "youtube" | "shorts";

/**
 * Anlatinin nerede oldugu tek bakista: Senaryo → Ses → Gorseller → Video → YouTube → Shorts.
 * Her adima tiklayinca ilgili sekme acilir.
 */
export function ProjectStepper({ projectId, refreshKey, onOpen }: { projectId: string; refreshKey: unknown; onOpen: (tab: StepTab) => void }) {
  const [snap, setSnap] = React.useState<Snapshot | null>(null);
  const [publish, setPublish] = React.useState<PublishState | null>(null);
  const [shorts, setShorts] = React.useState<ShortsState | null>(null);

  React.useEffect(() => {
    void api<Snapshot>(`/api/projects/${projectId}/longform`, { silent: true }).then(setSnap).catch(() => {});
    void api<PublishState>(`/api/projects/${projectId}/longform/publish`, { silent: true }).then(setPublish).catch(() => {});
    void api<ShortsState>(`/api/projects/${projectId}/longform/shorts`, { silent: true }).then(setShorts).catch(() => {});
  }, [projectId, refreshKey]);

  if (!snap) return null;
  const total = snap.beats.length;
  const images = snap.beats.filter((b) => b.sceneImagePath).length;
  const running = snap.job && !snap.job.finishedAt ? snap.job.phase : null;
  const shortsUploaded = shorts ? shorts.shorts.filter((s) => shorts.uploads[s.slug]).length : 0;
  const steps: Array<{ label: string; detail: string; done: boolean; active: boolean; tab: StepTab }> = [
    { label: "Senaryo", detail: snap.story?.hasText ? "hazır" : "yok", done: Boolean(snap.story?.hasText), active: running === "story", tab: "studio" },
    { label: "Ses", detail: snap.voiceReady ? "hazır" : running === "tts" ? "okunuyor" : "bekliyor", done: snap.voiceReady, active: running === "tts", tab: "studio" },
    {
      label: "Görseller",
      detail: total ? `${images}/${total}` : "bekliyor",
      done: total > 0 && images === total,
      active: running === "stills",
      tab: "studio",
    },
    { label: "Video", detail: snap.finalReady ? "hazır" : running === "mix" ? "birleşiyor" : "bekliyor", done: snap.finalReady, active: running === "mix", tab: "studio" },
    {
      label: "YouTube",
      detail: publish?.saved.uploads?.length ? "yüklendi" : snap.finalReady ? "yüklenebilir" : "video bekleniyor",
      done: Boolean(publish?.saved.uploads?.length),
      active: false,
      tab: "youtube",
    },
    {
      label: "Shorts",
      detail: shorts?.shorts.length ? `${shortsUploaded}/${shorts.shorts.length} yüklendi` : snap.finalReady ? "seçilebilir" : "video bekleniyor",
      done: Boolean(shorts?.shorts.length) && shortsUploaded === shorts?.shorts.length,
      active: false,
      tab: "shorts",
    },
  ];
  const next = steps.findIndex((s) => !s.done);

  return (
    <ol className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {steps.map((s, k) => (
        <li key={s.label}>
          <button
            type="button"
            onClick={() => onOpen(s.tab)}
            className={cn(
              "flex w-full items-center gap-2 rounded-[12px] border px-3 py-2 text-left transition-colors hover:bg-surface-2",
              s.done ? "border-success/40 bg-success-soft/30" : k === next ? "border-primary bg-primary-soft/30" : "border-border bg-surface"
            )}
          >
            <span
              className={cn(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                s.done ? "bg-success text-white" : k === next ? "bg-primary text-white" : "bg-surface-3 text-muted"
              )}
            >
              {s.done ? <Check className="h-3.5 w-3.5" /> : k + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-[12.5px] font-semibold leading-tight">{s.label}</span>
              <span className={cn("block truncate text-[11px]", s.active ? "text-primary-strong" : "text-muted")}>{s.detail}</span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}
