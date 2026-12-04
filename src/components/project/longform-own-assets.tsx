"use client";

import * as React from "react";
import { toast } from "sonner";
import { Check, FileAudio, ImagePlus, Trash2, Upload } from "lucide-react";
import { api, del, patchJson, putJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { LongformSettings } from "@/lib/longform-catalog";
import { VoiceStudioPanel } from "@/components/project/voicestudio-panel";
import { useExtraFeatures } from "@/components/extra-features-provider";

interface ImageAssignment {
  assigned: number;
  missing: Array<{ index: number; expected: string }>;
  unused: string[];
}

/** Kendi senaryom: hazir metni yapistir. [S01] sahne isaretleri ve "Kaynak:" satirlari tanınır. */
export function OwnScriptCard({
  projectId,
  projectTopic,
  fullText,
  sceneCount,
  disabled,
  onSaved,
}: {
  projectId: string;
  projectTopic: string;
  fullText: string;
  sceneCount: number;
  disabled?: boolean;
  onSaved: () => Promise<unknown>;
}) {
  const [text, setText] = React.useState(fullText);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => setText(fullText), [fullText]);
  const dirty = text !== fullText;

  async function save() {
    if (!text.trim()) {
      toast.error("Senaryo bos olamaz");
      return;
    }
    setSaving(true);
    try {
      const firstHeading = /^\s*#\s+(.+)$/m.exec(text)?.[1]?.trim();
      await putJson(`/api/projects/${projectId}/story`, {
        fullStory: text,
        ...(firstHeading ? { title: firstHeading } : {}),
      });
      // Uretim bos konuyla baslamaz; kendi senaryonda konu = baslik.
      if (!projectTopic.trim()) {
        await patchJson(`/api/projects/${projectId}`, { topic: firstHeading || text.trim().slice(0, 120) });
      }
      await onSaved();
      toast.success("Senaryo kaydedildi — bot bu metni okur, yeniden yazmaz");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <CardTitle>Kendi senaryom</CardTitle>
            <CardDescription>
              Hazır metnini yapıştır; bot senaryo yazmaz, bu metni kullanır. <code>## [S01] Başlık</code> sahne
              işaretleri varsa her sahne kendi görseline bağlanır. <code>Kaynak:</code> satırları ve <code>[Y]</code>,{" "}
              <code>[H]</code> etiketleri okunmaz.
            </CardDescription>
          </div>
          <Button size="sm" loading={saving} disabled={!dirty || saving || disabled} onClick={() => void save()}>
            <Check className="h-3.5 w-3.5" /> Kaydet
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={10}
          disabled={disabled}
          className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 font-mono text-[12px] leading-relaxed"
          placeholder={"## [S01] Opening\nFirst sentence. Second sentence.\nKaynak: Herodotus 1.1\n\n## [S02] ..."}
        />
        <p className="mt-1.5 text-[11px] text-muted">
          {fullText.trim()
            ? sceneCount > 0
              ? `${sceneCount} sahne bulundu.`
              : "Sahne işareti yok: metin cümle sınırında, seçili görsel aralığına göre bölünür."
            : "Henüz senaryo yok. Boş bırakırsan bot konudan kendisi yazar."}
          {dirty ? " Kaydedilmemiş değişiklik var." : ""}
        </p>
      </CardContent>
    </Card>
  );
}

export function FilePickButton({
  accept,
  multiple,
  label,
  loading,
  disabled,
  onFiles,
  variant = "secondary",
}: {
  accept: string;
  multiple?: boolean;
  label: string;
  loading?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  variant?: "secondary" | "outline";
}) {
  const ref = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <Button size="sm" variant={variant} loading={loading} disabled={disabled} onClick={() => ref.current?.click()}>
        <Upload className="h-3.5 w-3.5" /> {label}
      </Button>
    </>
  );
}

/** Seslendirme kaynagi: bot (TTS) ya da kendi ses dosyalarim. */
export function OwnVoiceCard({
  projectId,
  settings,
  voiceFiles,
  faceAudio = [],
  disabled,
  onChangeSettings,
  onChanged,
}: {
  projectId: string;
  settings: LongformSettings;
  voiceFiles: string[];
  faceAudio?: string[];
  disabled?: boolean;
  onChangeSettings: (next: LongformSettings) => Promise<void>;
  onChanged: () => Promise<unknown>;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const own = settings.voiceSource === "upload";
  const { features } = useExtraFeatures();
  // Bot sesi (TTS) ek ozelliktir: kapaliyken yalnizca zaten seciliyse gorunur
  const voiceOptions = (
    [
      { id: "voicestudio", title: "Chatterbox (klon sesim)", hint: "Senin referans sesinle, bot cümle cümle okutur" },
      { id: "upload", title: "Kendi ses dosyam", hint: "Hazır kaydı yüklersin (voice1.wav …)" },
      { id: "tts", title: "Bot sesi", hint: "Google / ElevenLabs / OpenAI" },
    ] as const
  ).filter((option) => option.id !== "tts" || features.botVoice || settings.voiceSource === "tts");

  async function upload(files: File[]) {
    // Panelde secilen dosyalar ada gore siralanir: voice1, voice2 ... sirasi korunur.
    const ordered = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const formData = new FormData();
    ordered.forEach((file) => formData.append("files", file));
    setBusy("upload");
    try {
      await api(`/api/projects/${projectId}/longform/voice`, { method: "POST", body: formData });
      await onChanged();
      toast.success(`${ordered.length} ses dosyası yüklendi${ordered.length > 1 ? " (ada göre sırayla birleşir)" : ""}`);
    } finally {
      setBusy(null);
    }
  }

  async function clear() {
    if (!window.confirm("Yüklenen ses dosyaları silinsin mi?")) return;
    setBusy("clear");
    try {
      await del(`/api/projects/${projectId}/longform/voice`);
      await onChanged();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-[12px] border border-border bg-surface px-3 py-3 space-y-3 md:col-span-2">
      <div>
        <Label>Seslendirme</Label>
        <div className={cn("mt-1.5 grid grid-cols-1 gap-2", voiceOptions.length > 2 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          {voiceOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              disabled={disabled}
              onClick={() => void onChangeSettings({ ...settings, voiceSource: option.id })}
              className={cn(
                "rounded-[12px] border px-3 py-2.5 text-left disabled:opacity-60",
                settings.voiceSource === option.id
                  ? "border-primary bg-primary-soft/40 ring-1 ring-primary/30"
                  : "border-border bg-surface hover:border-primary/40"
              )}
            >
              <div className="text-[13px] font-semibold">{option.title}</div>
              <div className="mt-0.5 text-[10.5px] text-muted leading-snug">{option.hint}</div>
            </button>
          ))}
        </div>
      </div>
      {settings.voiceSource === "voicestudio" && (
        <VoiceStudioPanel
          settings={settings}
          faceAudio={faceAudio}
          disabled={disabled}
          onChangeSettings={onChangeSettings}
        />
      )}
      {own && (
        <p className="text-[11px] text-muted leading-relaxed">
          Kareler, sesindeki duraklamalara göre cümle bitince değişir. Birden çok dosya yüklersen ada göre sırayla
          birleşir (voice1, voice2 …).
        </p>
      )}
      {own && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <FilePickButton
              accept=".wav,.mp3,.m4a,.aac,.flac,.ogg,audio/*"
              multiple
              label={voiceFiles.length ? "Sesi değiştir" : "Ses dosyası yükle"}
              loading={busy === "upload"}
              disabled={disabled || busy !== null}
              onFiles={(files) => void upload(files)}
            />
            {voiceFiles.length > 0 && (
              <Button size="sm" variant="outline" loading={busy === "clear"} disabled={disabled || busy !== null} onClick={() => void clear()}>
                <Trash2 className="h-3.5 w-3.5" /> Sil
              </Button>
            )}
          </div>
          {voiceFiles.length > 0 ? (
            <ul className="text-[11.5px] text-muted space-y-0.5">
              {voiceFiles.map((name) => (
                <li key={name} className="inline-flex items-center gap-1.5 w-full">
                  <FileAudio className="h-3.5 w-3.5" /> {name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-warning">Henüz ses yüklenmedi.</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Kendi gorsellerim: toplu yukleme + hangi kareye ne dustugu. */
export function OwnImagesPanel({
  projectId,
  imageFiles,
  sceneMode,
  disabled,
  onChanged,
}: {
  projectId: string;
  imageFiles: string[];
  sceneMode: boolean;
  disabled?: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [replace, setReplace] = React.useState(false);
  const [last, setLast] = React.useState<ImageAssignment | null>(null);

  async function upload(files: File[]) {
    const formData = new FormData();
    files.forEach((file) => formData.append("files", file));
    if (replace) formData.append("replace", "1");
    setBusy("upload");
    try {
      const result = await api<{ saved: string[]; skipped: string[]; assignment: ImageAssignment }>(
        `/api/projects/${projectId}/longform/images`,
        { method: "POST", body: formData }
      );
      setLast(result.assignment);
      await onChanged();
      toast.success(
        `${result.saved.length} görsel yüklendi${result.skipped.length ? ` · ${result.skipped.length} atlandı` : ""}`
      );
    } finally {
      setBusy(null);
    }
  }

  async function clear() {
    if (!window.confirm("Yüklenen tüm görseller silinsin mi?")) return;
    setBusy("clear");
    try {
      await del(`/api/projects/${projectId}/longform/images`);
      setLast(null);
      await onChanged();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-[12px] border border-border bg-surface px-3 py-3 space-y-2">
      <p className="text-[11px] text-muted leading-relaxed">
        {sceneMode
          ? "Dosya adı sahneyi söyler: S01.png → [S01]. Bir sahneye birden çok görsel için S01a.png, S01b.png … ver; sahne o kadar parçaya bölünür. [Y] satırlarının yüz videosu: S03-Y.mp4 (sahnedeki 2. [Y] bölümü için S03-Y2.mp4) — o satırlar okunurken video oynar."
          : "Senaryoda sahne işareti yok: görseller (ve videolar) ada göre sırayla 1., 2., 3. kareye konur."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <FilePickButton
          accept=".png,.jpg,.jpeg,.webp,.mp4,.mov,.webm,image/*,video/*"
          multiple
          label="Görsel / video yükle"
          loading={busy === "upload"}
          disabled={disabled || busy !== null}
          onFiles={(files) => void upload(files)}
        />
        <label className="inline-flex items-center gap-1.5 text-[11.5px] text-muted">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          Önce eskileri sil
        </label>
        {imageFiles.length > 0 && (
          <Button size="sm" variant="outline" loading={busy === "clear"} disabled={disabled || busy !== null} onClick={() => void clear()}>
            <Trash2 className="h-3.5 w-3.5" /> Tümünü sil
          </Button>
        )}
        <span className="text-[11.5px] text-muted inline-flex items-center gap-1">
          <ImagePlus className="h-3.5 w-3.5" /> {imageFiles.length} görsel yüklü
        </span>
      </div>
      {last && (
        <div className={cn("text-[11px] leading-relaxed", last.missing.length ? "text-warning" : "text-success")}>
          {last.assigned} kare eşleşti.
          {last.missing.length > 0 &&
            ` Eksik: ${last.missing
              .slice(0, 10)
              .map((m) => `#${m.index} (${m.expected})`)
              .join(", ")}${last.missing.length > 10 ? "…" : ""}.`}
          {last.unused.length > 0 && (
            <span className="text-muted"> Kullanılmayan: {last.unused.slice(0, 8).join(", ")}{last.unused.length > 8 ? "…" : ""}.</span>
          )}
        </div>
      )}
    </div>
  );
}
