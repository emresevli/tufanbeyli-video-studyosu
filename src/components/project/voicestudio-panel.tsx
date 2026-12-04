"use client";

import * as React from "react";
import { toast } from "sonner";
import { FileAudio, PlugZap } from "lucide-react";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { LongformSettings, VoiceStudioSettings } from "@/lib/longform-catalog";

interface VoiceStudioInfo {
  profiles: Array<{ id: string; name: string; language: string }>;
  engines: string[];
  activeEngine: string;
}

const SAME_VOICE = "__same__";

/**
 * Chatterbox ses sunucusu (chatterbox-sunucu.bat, 127.0.0.1:3901): referans sesler sunucunun sesler/ klasorunden okunur.
 * Ana ses tum anlatimi okur; [H] satirlari secilirse ayri referansla okunur.
 */
export function VoiceStudioPanel({
  settings,
  faceAudio,
  disabled,
  onChangeSettings,
}: {
  settings: LongformSettings;
  faceAudio: string[];
  disabled?: boolean;
  onChangeSettings: (next: LongformSettings) => Promise<void>;
}) {
  const vs = settings.voiceStudio;
  const [info, setInfo] = React.useState<VoiceStudioInfo | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [checking, setChecking] = React.useState(false);

  const save = React.useCallback(
    (patch: Partial<VoiceStudioSettings>) => onChangeSettings({ ...settings, voiceStudio: { ...vs, ...patch } }),
    [onChangeSettings, settings, vs]
  );

  const connect = React.useCallback(
    async (target: string, quiet = false) => {
      setChecking(true);
      setError(null);
      try {
        const data = await api<VoiceStudioInfo>(`/api/voicestudio?url=${encodeURIComponent(target)}`, { silent: true });
        setInfo(data);
        if (!quiet) toast.success(`Chatterbox bağlı · ${data.profiles.length} referans ses`);
      } catch (err) {
        setInfo(null);
        setError(err instanceof Error ? err.message : "Chatterbox sunucusuna ulaşılamadı");
      } finally {
        setChecking(false);
      }
    },
    []
  );

  React.useEffect(() => {
    void connect(vs.url, true);
    // yalnizca ilk acilista otomatik dene
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const profiles = info?.profiles ?? [];
  // Sunucu kapaliyken de secili referans listede gorunsun (secim silinmesin).
  const options = [...profiles];
  for (const [id, name] of [
    [vs.profileId, vs.profileName],
    [vs.sadProfileId, vs.sadProfileName],
  ]) {
    if (id && !options.some((p) => p.id === id)) options.push({ id, name: name || id, language: "" });
  }

  const fileRef = React.useRef<HTMLInputElement>(null);
  const [voiceName, setVoiceName] = React.useState("emre-anlatim");
  const [uploading, setUploading] = React.useState(false);
  const uploadVoice = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("name", voiceName);
      form.append("url", vs.url);
      const data = await api<VoiceStudioInfo>("/api/voicestudio/upload", { method: "POST", body: form });
      setInfo(data);
      const p = data.profiles.find((x) => x.id === voiceName);
      if (p) await save({ profileId: p.id, profileName: p.name });
      toast.success(`Referans ses yüklendi ve seçildi: ${voiceName}`);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="rounded-[12px] border border-border bg-surface-2 px-3 py-3 space-y-3">
      <VoiceServersRow disabled={disabled} onChatterboxReady={() => void connect(vs.url, true)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" loading={checking} disabled={disabled} onClick={() => void connect(vs.url)}>
          <PlugZap className="h-3.5 w-3.5" /> Referans sesleri yenile
        </Button>
        {error ? null : info ? <span className="text-[11px] text-success">Chatterbox bağlı · {profiles.length} referans ses</span> : null}
      </div>
      {error && (
        <p className="text-[11px] text-warning leading-relaxed">
          {error} Yukarıdan Chatterbox&apos;ı başlatın (Chatterbox&apos;ın kendi arayüzü kapalı olmalı; ikisi aynı anda belleğe sığmaz).
        </p>
      )}
      <div className="rounded-[10px] border border-border bg-surface px-3 py-2.5 space-y-2">
        <p className="text-[11px] text-muted leading-relaxed">
          Chatterbox, referans sesin yalnızca <b>ilk 10 saniyesini</b> kullanır: sakin, temiz (müziksiz, yankısız), anlatım tonunda, İngilizce
          konuşulan 10–15 sn yeterli. Sesi değiştirdiysen <b>yeni bir adla</b> yükle; aynı adla yüklenen ses eski kayıtlı cümleleri kullanır.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-[180px]">
            <Label>Referans adı</Label>
            <Input value={voiceName} onChange={(e) => setVoiceName(e.target.value.replace(/[^A-Za-z0-9_-]/g, ""))} />
          </div>
          <Button size="sm" variant="secondary" loading={uploading} disabled={disabled || !voiceName} onClick={() => fileRef.current?.click()}>
            <FileAudio className="h-3.5 w-3.5" /> Referans ses yükle
          </Button>
          <input ref={fileRef} type="file" accept="audio/wav,audio/mpeg,audio/flac,.wav,.mp3,.flac" className="hidden" onChange={(e) => e.target.files?.[0] && void uploadVoice(e.target.files[0])} />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <Label>Ana ses (anlatım)</Label>
          <Select
            value={vs.profileId || undefined}
            disabled={disabled || options.length === 0}
            onValueChange={(id) => void save({ profileId: id, profileName: options.find((p) => p.id === id)?.name ?? "" })}
          >
            <SelectTrigger>
              <SelectValue placeholder={vs.profileName || "Referans ses seç"} />
            </SelectTrigger>
            <SelectContent>
              {options.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} {p.language ? `· ${p.language}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label>[H] satırları (hüzün)</Label>
          <Select
            value={vs.sadProfileId || SAME_VOICE}
            disabled={disabled || options.length === 0}
            onValueChange={(id) =>
              void save(
                id === SAME_VOICE
                  ? { sadProfileId: "", sadProfileName: "" }
                  : { sadProfileId: id, sadProfileName: options.find((p) => p.id === id)?.name ?? "" }
              )
            }
          >
            <SelectTrigger>
              <SelectValue placeholder={vs.sadProfileName || "Ana sesle aynı"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SAME_VOICE}>Ana sesle aynı</SelectItem>
              {options.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} {p.language ? `· ${p.language}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label>Dil kodu</Label>
          <Input
            defaultValue={vs.language}
            key={vs.language}
            disabled={disabled}
            onBlur={(e) => e.target.value.trim() !== vs.language && void save({ language: e.target.value.trim() || "en" })}
          />
        </div>
        <SliderField
          label="Exaggeration (duygu)"
          value={vs.exaggeration ?? 0.5}
          min={0.25}
          max={2}
          step={0.05}
          disabled={disabled}
          format={(v) => v.toFixed(2)}
          onCommit={(exaggeration) => void save({ exaggeration })}
        />
        <SliderField
          label="CFG / Pace"
          value={vs.cfgWeight ?? 0.5}
          min={0}
          max={1}
          step={0.05}
          disabled={disabled}
          format={(v) => v.toFixed(2)}
          onCommit={(cfgWeight) => void save({ cfgWeight })}
        />
        <SliderField
          label="Temperature"
          value={vs.temperature ?? 0.7}
          min={0.05}
          max={2}
          step={0.05}
          disabled={disabled}
          format={(v) => v.toFixed(2)}
          onCommit={(temperature) => void save({ temperature })}
        />
        <div>
          <Label>Seed (0 = rastgele)</Label>
          <Input
            type="number"
            min={0}
            defaultValue={vs.seed ?? 0}
            key={`seed-${vs.seed ?? 0}`}
            disabled={disabled}
            onBlur={(e) => {
              const seed = Math.max(0, Math.round(Number(e.target.value) || 0));
              if (seed !== (vs.seed ?? 0)) void save({ seed });
            }}
          />
        </div>
        <p className="sm:col-span-2 text-[10.5px] text-muted leading-relaxed">
          Bu ayarlar değişince cümleler yeniden okunur. Sabit bir seed (ör. 12345) aynı cümlenin her üretimde aynı çıkmasını
          sağlar. Konuşma hızını Tempo ile ayarlayın.
        </p>
        <SliderField
          label="Tempo (hızlandır)"
          value={vs.tempo ?? 1}
          min={0.8}
          max={1.5}
          step={0.05}
          disabled={disabled}
          format={(v) => (Math.abs(v - 1) < 0.001 ? "1.00 (kapalı)" : `${v.toFixed(2)}×`)}
          onCommit={(tempo) => void save({ tempo })}
        />
        <SliderField
          label="Cümle arası es"
          value={vs.sentencePause}
          min={0}
          max={2}
          step={0.05}
          disabled={disabled}
          format={(v) => `${v.toFixed(2)} sn`}
          onCommit={(sentencePause) => void save({ sentencePause })}
        />
        <SliderField
          label="Sahne sonu es"
          value={vs.scenePause}
          min={0}
          max={4}
          step={0.1}
          disabled={disabled}
          format={(v) => `${v.toFixed(1)} sn`}
          onCommit={(scenePause) => void save({ scenePause })}
        />
      </div>
      <div className="rounded-[10px] border border-border bg-surface px-3 py-2.5 space-y-3">
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={vs.accentFix}
            disabled={disabled}
            onChange={(e) => void save({ accentFix: e.target.checked })}
          />
          <span>
            <span className="text-[12px] font-medium">Aksan düzeltme (Seed-VC)</span>
            <span className="block text-[11px] text-muted leading-relaxed">
              Chatterbox cümleyi kendi anadili İngilizce sesiyle okur, Seed-VC sesin rengini seçtiğin referans sese çevirir: ses senin
              sesin olur, telaffuz ve tonlama doğal kalır. Seed-VC sunucusu açık olmalı. Cümle başına birkaç saniye daha sürer.
            </span>
          </span>
        </label>
        {vs.accentFix && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SliderField
              label="Kalite adımı (difüzyon)"
              value={vs.vcSteps}
              min={4}
              max={100}
              step={1}
              disabled={disabled}
              format={(v) => String(Math.round(v))}
              onCommit={(vcSteps) => void save({ vcSteps: Math.round(vcSteps) })}
            />
            <SliderField
              label="Referansa benzerlik"
              value={vs.vcSimilarityCfg}
              min={0}
              max={1}
              step={0.05}
              disabled={disabled}
              format={(v) => v.toFixed(2)}
              onCommit={(vcSimilarityCfg) => void save({ vcSimilarityCfg })}
            />
            <SliderField
              label="Anlaşılırlık"
              value={vs.vcIntelligibilityCfg}
              min={0}
              max={1}
              step={0.05}
              disabled={disabled}
              format={(v) => v.toFixed(2)}
              onCommit={(vcIntelligibilityCfg) => void save({ vcIntelligibilityCfg })}
            />
            <SliderField
              label="Uzunluk (1 = aynı, >1 yavaş)"
              value={vs.vcLengthAdjust}
              min={0.5}
              max={2}
              step={0.05}
              disabled={disabled}
              format={(v) => `${v.toFixed(2)}×`}
              onCommit={(vcLengthAdjust) => void save({ vcLengthAdjust })}
            />
            <label className="sm:col-span-2 flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={vs.vcConvertStyle}
                disabled={disabled}
                onChange={(e) => void save({ vcConvertStyle: e.target.checked })}
              />
              <span className="text-[11px] text-muted leading-relaxed">
                <b className="text-foreground">Aksanı ve tonlamayı da referanstan al.</b> Referans sesin aksanlıysa aksanı geri getirir;
                genelde kapalı bırak. Açıkken aşağıdaki üç ayar devreye girer.
              </span>
            </label>
            {vs.vcConvertStyle && (
              <>
                <SliderField
                  label="Top-p"
                  value={vs.vcTopP}
                  min={0.1}
                  max={1}
                  step={0.05}
                  disabled={disabled}
                  format={(v) => v.toFixed(2)}
                  onCommit={(vcTopP) => void save({ vcTopP })}
                />
                <SliderField
                  label="Temperature (Seed-VC)"
                  value={vs.vcTemperature}
                  min={0.1}
                  max={2}
                  step={0.05}
                  disabled={disabled}
                  format={(v) => v.toFixed(2)}
                  onCommit={(vcTemperature) => void save({ vcTemperature })}
                />
                <SliderField
                  label="Tekrar cezası"
                  value={vs.vcRepetitionPenalty}
                  min={1}
                  max={3}
                  step={0.05}
                  disabled={disabled}
                  format={(v) => v.toFixed(2)}
                  onCommit={(vcRepetitionPenalty) => void save({ vcRepetitionPenalty })}
                />
              </>
            )}
            <p className="sm:col-span-2 text-[10.5px] text-muted leading-relaxed">
              Bu ayarlar değişince yalnız Seed-VC dönüşümü yenilenir; Chatterbox&apos;ın okuduğu ham cümleler saklı kalır. Exaggeration / CFG /
              Temperature / Seed yukarıda Chatterbox&apos;ın kendi sesini etkiler.
            </p>
          </div>
        )}
      </div>

      <div>
        <Label>Telaffuz listesi</Label>
        <Textarea
          defaultValue={vs.pronunciations}
          key={vs.pronunciations}
          disabled={disabled}
          rows={4}
          spellCheck={false}
          placeholder={"Croesus = Krisus\nLydia = Liddia"}
          className="mt-1 font-mono text-[12px]"
          onBlur={(e) => e.target.value !== vs.pronunciations && void save({ pronunciations: e.target.value })}
        />
        <p className="mt-1 text-[11px] text-muted leading-relaxed">
          Her satır: <code>isim = okunuş</code>. Yalnızca sese gider; senaryo ve altyazıda doğru yazım kalır. Listeyi
          değiştirince yalnızca o isimlerin geçtiği cümleler yeniden okunur.
        </p>
      </div>

      <p className="text-[11px] text-muted leading-relaxed">
        Bot senaryoyu cümle cümle Chatterbox&apos;a okutur. Her cümle saklanır: senaryoda bir cümleyi düzeltip yeniden
        üretirsen yalnızca o cümle tekrar okunur. Üretim sırasında Chatterbox ses sunucusu açık kalmalı.
      </p>
      {faceAudio.length > 0 && (
        <div className="rounded-[10px] border border-border bg-surface px-3 py-2">
          <p className="text-[11.5px] font-medium">Yüz sesleri (LatentSync için hazır)</p>
          <p className="mt-0.5 text-[11px] text-muted leading-relaxed">
            Her [Y] bölümünün sesi ayrı dosya. LatentSync&apos;e ver; çıkan videoyu aynı adla .mp4 olarak yükle
            (S01-Y1.wav → S01-Y1.mp4). Dosyalar: proje klasörü › longform › yuz-sesleri
          </p>
          <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted">
            {faceAudio.map((name) => (
              <li key={name} className="inline-flex items-center gap-1">
                <FileAudio className="h-3 w-3" /> {name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

interface VoiceServerStatus {
  id: "chatterbox" | "seedvc";
  title: string;
  running: boolean;
  installed: boolean;
  device?: string;
}

/** Ses sunuculari: durum + panelden baslatma (Chatterbox / Seed-VC'nin kendi programini acmaya gerek yok). */
export function VoiceServersRow({ disabled, onChatterboxReady }: { disabled?: boolean; onChatterboxReady: () => void }) {
  const [servers, setServers] = React.useState<VoiceServerStatus[] | null>(null);
  const [starting, setStarting] = React.useState<string | null>(null);
  const wasRunning = React.useRef(false);
  const onReady = React.useRef(onChatterboxReady);
  onReady.current = onChatterboxReady;

  const refresh = React.useCallback(async () => {
    try {
      const data = await api<{ servers: VoiceServerStatus[] }>("/api/system/voice-servers", { silent: true });
      setServers(data.servers);
      const cb = data.servers.find((s) => s.id === "chatterbox")?.running ?? false;
      // Chatterbox sonradan acilinca referans ses listesi kendiliginden yenilensin.
      if (cb && !wasRunning.current) onReady.current();
      wasRunning.current = cb;
    } catch {
      setServers(null);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
    // Baslatilan sunucu model yuklerken durum kendiliginden guncellensin.
    const timer = setInterval(() => void refresh(), starting ? 4000 : 15000);
    return () => clearInterval(timer);
  }, [refresh, starting]);

  const start = async (id: VoiceServerStatus["id"]) => {
    setStarting(id);
    try {
      const res = await api<{ detail: string; servers: VoiceServerStatus[] }>("/api/system/voice-servers", {
        method: "POST",
        body: JSON.stringify({ server: id }),
        headers: { "Content-Type": "application/json" },
      });
      setServers(res.servers);
      toast.success(res.detail);
    } catch {
      setStarting(null);
    }
  };

  React.useEffect(() => {
    if (starting && servers?.find((s) => s.id === starting)?.running) setStarting(null);
  }, [servers, starting]);

  if (!servers) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {servers.map((s) => (
        <div key={s.id} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1">
          <span className={`h-2 w-2 rounded-full ${s.running ? "bg-success" : "bg-muted-2"}`} />
          <span className="text-[11.5px]">
            {s.id === "chatterbox" ? "Chatterbox" : "Seed-VC"}
            {s.running ? ` · açık${s.device ? ` (${s.device})` : ""}` : starting === s.id ? " · açılıyor…" : s.installed ? " · kapalı" : " · kurulu değil"}
          </span>
          {!s.running && s.installed && (
            <Button size="sm" variant="ghost" className="h-6 px-2" loading={starting === s.id} disabled={disabled} onClick={() => void start(s.id)}>
              Başlat
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

export function SliderField({
  label,
  value,
  min,
  max,
  step,
  disabled,
  format,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  format: (v: number) => string;
  onCommit: (v: number) => void;
}) {
  const [v, setV] = React.useState(value);
  React.useEffect(() => setV(value), [value]);
  // Fare surgunun disinda birakilinca mouseup gelmiyordu: ekranda yeni deger, kayitta eskisi kaliyordu.
  // Pointer olaylari surukleme boyunca surgude kalir; odak kaybinda da kaydedilir.
  const commit = (next: number) => {
    if (next !== value) onCommit(next);
  };
  return (
    <div>
      <Label>
        {label} ({format(v)})
      </Label>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        disabled={disabled}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={(e) => commit(Number(e.currentTarget.value))}
        onKeyUp={(e) => commit(Number(e.currentTarget.value))}
        onBlur={(e) => commit(Number(e.currentTarget.value))}
        className="mt-3 w-full"
      />
    </div>
  );
}
