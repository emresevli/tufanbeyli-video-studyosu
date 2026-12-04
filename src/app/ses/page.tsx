"use client";

import * as React from "react";
import { toast } from "sonner";
import { ChevronDown, FileAudio, Languages, Mic, Play, Save, Server, Sparkles, Trash2, Wand2 } from "lucide-react";
import { api, patchJson, putJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/shared";
import { SliderField, VoiceServersRow } from "@/components/project/voicestudio-panel";
import { DEFAULT_VOICESTUDIO, type VoiceStudioSettings } from "@/lib/longform-catalog";

type Lang = "en" | "tr";

interface ReferenceVoice {
  id: string;
  file: string;
  bytes: number;
  seconds: number | null;
  updatedAt: string;
}

interface LanguageVoice {
  voice: string;
  settings: Partial<VoiceStudioSettings>;
  updatedAt: string;
}

interface TestResult {
  id: number;
  url: string;
  label: string;
  seconds: number;
  wpm: number;
}

interface ProjectItem {
  id: string;
  name: string;
  templateType: string;
}

const LANG_LABEL: Record<Lang, string> = { en: "İngilizce", tr: "Türkçe" };

const SAMPLE_TEXT: Record<Lang, string> = {
  en: "In the year 1957, a team of archaeologists began to dig a tunnel into a hill in the middle of Anatolia. It was not a natural hill.",
  tr: "Maçın ilk yarısında Galatasaray topa daha çok sahip oldu ama net pozisyon üretmekte zorlandı. Asıl kırılma, altmış yedinci dakikadaki değişiklikle geldi.",
};

/** Dile gore baslangic ayarlari: belgesel Ingilizce yavas ve sakin, Turkce yorum daha canli. */
const LANG_DEFAULTS: Record<Lang, Partial<VoiceStudioSettings>> = {
  en: { tempo: 0.85, cfgWeight: 0.3, exaggeration: 0.5, temperature: 0.7, seed: 12345, sentencePause: 0.5, scenePause: 1.2 },
  tr: { tempo: 1, cfgWeight: 0.5, exaggeration: 0.65, temperature: 0.7, seed: 12345, sentencePause: 0.35, scenePause: 0.8 },
};

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

async function uploadReference(name: string, blob: Blob, fileName = `${name}.wav`): Promise<ReferenceVoice[]> {
  const form = new FormData();
  form.append("file", new File([blob], fileName));
  form.append("name", name);
  const res = await api<{ voices: ReferenceVoice[] }>("/api/voice/references", { method: "POST", body: form });
  return res.voices;
}

/**
 * Ses Stüdyosu: dil başına tek ses (İngilizce / Türkçe), ses düzeltme (Seed-VC), eski kayıtlar ve sunucular.
 * Chatterbox ve Seed-VC'nin kendi programlarını açmaya gerek yok; bütün ayarları burada.
 */
export default function VoiceStudioPage() {
  const [voices, setVoices] = React.useState<ReferenceVoice[]>([]);
  const [voicesError, setVoicesError] = React.useState<string | null>(null);
  const [languages, setLanguages] = React.useState<Partial<Record<Lang, LanguageVoice>>>({});
  const [projects, setProjects] = React.useState<ProjectItem[]>([]);
  const [tab, setTab] = React.useState<string>("en");

  const loadVoices = React.useCallback(async () => {
    try {
      const data = await api<{ voices: ReferenceVoice[] }>("/api/voice/references", { silent: true });
      setVoices(data.voices);
      setVoicesError(null);
    } catch (err) {
      setVoicesError(err instanceof Error ? err.message : "Referans sesler okunamadı");
    }
  }, []);

  const loadLanguages = React.useCallback(async () => {
    const data = await api<{ languages: Partial<Record<Lang, LanguageVoice>> }>("/api/voice/profiles", { silent: true }).catch(() => null);
    if (data) setLanguages(data.languages);
  }, []);

  React.useEffect(() => {
    void loadVoices();
    void loadLanguages();
    void api<ProjectItem[]>("/api/projects?studyo=1", { silent: true })
      .then((list) => setProjects(list.filter((p) => p.templateType === "longform")))
      .catch(() => {});
  }, [loadVoices, loadLanguages]);

  async function setLanguageVoice(lang: Lang, voice: string, settings?: Partial<VoiceStudioSettings>) {
    const data = await putJson<{ languages: Partial<Record<Lang, LanguageVoice>> }>("/api/voice/profiles", { language: lang, voice, settings });
    setLanguages(data.languages);
  }

  return (
    <div className="max-w-[1100px] space-y-5">
      <PageHeader
        eyebrow="Ses"
        title="Ses Stüdyosu"
        description="Her dil için tek sesin var. Deneme oku, ayarla, beğenince bir anlatıya uygula. Aksanı düzeltmek için Seed-VC sekmesini kullan."
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="en">
            <Languages className="h-3.5 w-3.5" /> İngilizce sesim
          </TabsTrigger>
          <TabsTrigger value="tr">
            <Languages className="h-3.5 w-3.5" /> Türkçe sesim
          </TabsTrigger>
          <TabsTrigger value="fix">
            <Wand2 className="h-3.5 w-3.5" /> Ses düzeltme (Seed-VC)
          </TabsTrigger>
          <TabsTrigger value="more">
            <Server className="h-3.5 w-3.5" /> Eski kayıtlar · sunucular
          </TabsTrigger>
        </TabsList>

        {(["en", "tr"] as const).map((lang) => (
          <TabsContent key={lang} value={lang}>
            <LanguageVoiceTab
              lang={lang}
              current={languages[lang]}
              voices={voices}
              projects={projects}
              onUploaded={async (name, settings) => {
                await loadVoices();
                await setLanguageVoice(lang, name, settings);
              }}
              onSaveSettings={(settings) => setLanguageVoice(lang, languages[lang]?.voice ?? "", settings)}
              onGoFix={() => setTab("fix")}
            />
          </TabsContent>
        ))}

        <TabsContent value="fix">
          <VoiceFixTab
            voices={voices}
            onUse={async (lang, blob) => {
              const name = `emre-${lang}-duzeltilmis-${stamp()}`;
              await uploadReference(name, blob);
              await loadVoices();
              await setLanguageVoice(lang, name, languages[lang]?.settings ?? LANG_DEFAULTS[lang]);
              toast.success(`${LANG_LABEL[lang]} sesin artık bu: ${name}`);
              setTab(lang);
            }}
          />
        </TabsContent>

        <TabsContent value="more">
          <div className="space-y-5">
            <Card>
              <CardHeader>
                <CardTitle className="text-[15px]">Ses sunucuları</CardTitle>
                <CardDescription>
                  Chatterbox okur, Seed-VC sesi düzeltir. Panel açılırken ikisi de kendiliğinden başlar; kapalıysa buradan başlatın.
                  Chatterbox&apos;ın kendi arayüzü açıkken sunucu belleğe sığmaz.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <VoiceServersRow onChatterboxReady={() => void loadVoices()} />
              </CardContent>
            </Card>
            <ArchiveCard voices={voices} error={voicesError} languages={languages} onChanged={loadVoices} />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function LanguageVoiceTab({
  lang,
  current,
  voices,
  projects,
  onUploaded,
  onSaveSettings,
  onGoFix,
}: {
  lang: Lang;
  current: LanguageVoice | undefined;
  voices: ReferenceVoice[];
  projects: ProjectItem[];
  onUploaded: (name: string, settings: Partial<VoiceStudioSettings>) => Promise<void>;
  onSaveSettings: (settings: Partial<VoiceStudioSettings>) => Promise<void>;
  onGoFix: () => void;
}) {
  const ref = current ? voices.find((v) => v.id === current.voice) : undefined;
  const base = React.useMemo<VoiceStudioSettings>(
    () => ({ ...DEFAULT_VOICESTUDIO, ...LANG_DEFAULTS[lang], ...(current?.settings ?? {}), language: lang }) as VoiceStudioSettings,
    [lang, current]
  );
  const [vs, setVs] = React.useState<VoiceStudioSettings>(base);
  React.useEffect(() => setVs(base), [base]);
  const dirty = JSON.stringify(vs) !== JSON.stringify(base);
  const [text, setText] = React.useState(SAMPLE_TEXT[lang]);
  const [testing, setTesting] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [results, setResults] = React.useState<TestResult[]>([]);
  const [target, setTarget] = React.useState("");
  const fileRef = React.useRef<HTMLInputElement>(null);
  const counter = React.useRef(0);
  const patch = (p: Partial<VoiceStudioSettings>) => setVs((c) => ({ ...c, ...p }));

  async function upload(file: File) {
    setBusy("upload");
    try {
      const name = `emre-${lang}-${stamp()}`;
      await uploadReference(name, file, file.name);
      await onUploaded(name, vs);
      toast.success(`Yeni ${LANG_LABEL[lang]} sesin yüklendi (${name})`);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function clean() {
    if (!current) return;
    setBusy("clean");
    try {
      const res = await api<{ id: string }>("/api/voice/references/clean", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: current.voice, name: `emre-${lang}-temiz-${stamp()}` }),
      });
      await onUploaded(res.id, vs);
      toast.success("Temizlendi ve bu dilin sesi yapıldı");
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    if (!current) return;
    setTesting(true);
    try {
      const res = await fetch("/api/voice/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice: current.voice, settings: vs }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || `Deneme okunamadı (${res.status})`);
      }
      const seconds = Number(res.headers.get("X-Seconds")) || 0;
      const words = Number(res.headers.get("X-Words")) || 0;
      const url = URL.createObjectURL(await res.blob());
      counter.current += 1;
      const label = [
        vs.accentFix ? "aksan düzeltmeli" : "doğrudan",
        `tempo ${vs.tempo}`,
        `exag ${vs.exaggeration}`,
        `cfg ${vs.cfgWeight}`,
        `temp ${vs.temperature}`,
        vs.accentFix ? `adım ${vs.vcSteps}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      setResults((cur) => [{ id: counter.current, url, label, seconds, wpm: seconds ? Math.round(words / (seconds / 60)) : 0 }, ...cur].slice(0, 8));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Deneme okunamadı");
    } finally {
      setTesting(false);
    }
  }

  async function saveSettings() {
    setBusy("save");
    try {
      await onSaveSettings(vs);
      toast.success(`${LANG_LABEL[lang]} ses ayarları kaydedildi`);
    } finally {
      setBusy(null);
    }
  }

  async function applyToProject() {
    if (!target || !current) return;
    await patchJson(`/api/projects/${target}/longform`, {
      voiceSource: "voicestudio",
      voiceStudio: {
        profileId: current.voice,
        profileName: current.voice,
        sadProfileId: current.voice,
        sadProfileName: current.voice,
        language: lang,
        tempo: vs.tempo,
        exaggeration: vs.exaggeration,
        cfgWeight: vs.cfgWeight,
        temperature: vs.temperature,
        seed: vs.seed,
        cbRepetitionPenalty: vs.cbRepetitionPenalty,
        cbMinP: vs.cbMinP,
        cbTopP: vs.cbTopP,
        sentencePause: vs.sentencePause,
        scenePause: vs.scenePause,
        accentFix: vs.accentFix,
        vcSteps: vs.vcSteps,
        vcSimilarityCfg: vs.vcSimilarityCfg,
        vcIntelligibilityCfg: vs.vcIntelligibilityCfg,
        vcLengthAdjust: vs.vcLengthAdjust,
        vcTopP: vs.vcTopP,
        vcTemperature: vs.vcTemperature,
        vcRepetitionPenalty: vs.vcRepetitionPenalty,
        vcConvertStyle: vs.vcConvertStyle,
        vcAnonymize: vs.vcAnonymize,
      },
    });
    toast.success("Anlatıya uygulandı. Üretim sekmesinde 'Sesi yeniden üret' ile okut.");
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-[15px]">{LANG_LABEL[lang]} sesim</CardTitle>
          <CardDescription>
            {LANG_LABEL[lang]} anlatımlar bu sesle okunur. Chatterbox kaydın yalnız ilk ~10 saniyesini kullanır: sakin, temiz, müziksiz 10–15 sn
            yeterli. Aksanlı bir kaydın varsa önce <button type="button" className="underline text-primary-strong" onClick={onGoFix}>Ses düzeltme</button>{" "}
            sekmesinde düzelt.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {current && ref ? (
            <div className="rounded-[12px] border border-primary/40 bg-primary-soft/20 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Mic className="h-4 w-4 text-primary" />
                <span className="text-[13px] font-semibold">{current.voice}</span>
                <span className="text-[11.5px] text-muted">{ref.seconds ? `${ref.seconds} sn` : ""}</span>
              </div>
              <audio className="mt-2 w-full" controls preload="none" src={`/api/voice/references/audio?id=${encodeURIComponent(ref.id)}&v=${encodeURIComponent(ref.updatedAt)}`} />
            </div>
          ) : (
            <p className="text-[12.5px] text-muted">Henüz {LANG_LABEL[lang]} ses yok. Bir kayıt yükle ya da Ses düzeltme sekmesinde üret.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={current ? "secondary" : "default"} loading={busy === "upload"} onClick={() => fileRef.current?.click()}>
              <FileAudio className="h-3.5 w-3.5" /> {current ? "Yeni kayıtla değiştir" : "Kayıt yükle"}
            </Button>
            {current && (
              <Button size="sm" variant="ghost" loading={busy === "clean"} onClick={() => void clean()}>
                <Wand2 className="h-3.5 w-3.5" /> Gürültüyü temizle
              </Button>
            )}
            <input ref={fileRef} type="file" accept="audio/wav,audio/mpeg,audio/flac,.wav,.mp3,.flac" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
          </div>
          <p className="text-[11px] text-muted">Yeni kayıt otomatik olarak yeni bir adla saklanır (eski anlatıların kayıtlı cümleleri karışmaz); eskiler “Eski kayıtlar” sekmesinde.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-[15px]">Ayarlar ve deneme</CardTitle>
          <CardDescription>Ayarla, oku, dinle, karşılaştır. Beğendiğin ayarı kaydet; bu dilin varsayılanı olur. Hedef hız: belgesel ~150, spor yorumu ~170 kelime/dk.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <VoiceSettingsEditor vs={vs} patch={patch} allowAccentFix={lang === "en"} />

          <div className="space-y-2">
            <Label>Deneme metni</Label>
            <Textarea rows={3} value={text} maxLength={1200} onChange={(e) => setText(e.target.value)} />
            <div className="flex flex-wrap items-center gap-2">
              <Button loading={testing} disabled={!current || !text.trim()} onClick={() => void test()}>
                <Play className="h-4 w-4" /> Oku
              </Button>
              <Button variant="secondary" loading={busy === "save"} disabled={!current || !dirty} onClick={() => void saveSettings()}>
                <Save className="h-4 w-4" /> Bu ayarları kaydet
              </Button>
              {dirty && <span className="text-[11px] text-warning">kaydedilmemiş değişiklik var</span>}
            </div>
          </div>

          {results.length > 0 && (
            <div className="space-y-2">
              {results.map((r) => (
                <div key={r.id} className="rounded-[10px] border border-border bg-surface px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <span className="font-medium">#{r.id} · {r.label}</span>
                    <span className="text-muted tabular-nums">
                      {r.seconds.toFixed(1)} sn · ~{r.wpm} kelime/dk
                    </span>
                  </div>
                  <audio className="mt-1.5 w-full" controls src={r.url} />
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <div className="min-w-[240px] flex-1 sm:flex-none">
              <Label>Bu sesi ve ayarları bir anlatıya uygula</Label>
              <Select value={target || undefined} onValueChange={setTarget}>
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
            <Button variant="secondary" disabled={!target || !current} onClick={() => void applyToProject()}>
              <Sparkles className="h-4 w-4" /> Uygula
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/** Chatterbox + Seed-VC ayarlarinin tamami (programlardaki her ayar). */
function VoiceSettingsEditor({
  vs,
  patch,
  allowAccentFix,
}: {
  vs: VoiceStudioSettings;
  patch: (p: Partial<VoiceStudioSettings>) => void;
  allowAccentFix: boolean;
}) {
  const [advanced, setAdvanced] = React.useState(false);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <SliderField label="Tempo (hız)" value={vs.tempo} min={0.8} max={1.5} step={0.05} format={(v) => `${v.toFixed(2)}×`} onCommit={(tempo) => patch({ tempo })} />
        <SliderField label="Exaggeration (duygu)" value={vs.exaggeration} min={0.25} max={2} step={0.05} format={(v) => v.toFixed(2)} onCommit={(exaggeration) => patch({ exaggeration })} />
        <SliderField label="CFG / Pace" value={vs.cfgWeight} min={0} max={1} step={0.05} format={(v) => v.toFixed(2)} onCommit={(cfgWeight) => patch({ cfgWeight })} />
        <SliderField label="Temperature" value={vs.temperature} min={0.05} max={5} step={0.05} format={(v) => v.toFixed(2)} onCommit={(temperature) => patch({ temperature })} />
        <SliderField label="Cümle arası es" value={vs.sentencePause} min={0} max={2} step={0.05} format={(v) => `${v.toFixed(2)} sn`} onCommit={(sentencePause) => patch({ sentencePause })} />
        <SliderField label="Sahne sonu es" value={vs.scenePause} min={0} max={4} step={0.1} format={(v) => `${v.toFixed(1)} sn`} onCommit={(scenePause) => patch({ scenePause })} />
        <div>
          <Label>Seed (0 = rastgele)</Label>
          <Input type="number" min={0} value={vs.seed} onChange={(e) => patch({ seed: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
        </div>
      </div>

      <button type="button" className="inline-flex items-center gap-1 text-[12px] text-muted underline" onClick={() => setAdvanced((v) => !v)}>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${advanced ? "rotate-180" : ""}`} /> Gelişmiş Chatterbox ayarları
      </button>
      {advanced && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <SliderField label="Repetition penalty" value={vs.cbRepetitionPenalty} min={0.5} max={3} step={0.05} format={(v) => v.toFixed(2)} onCommit={(cbRepetitionPenalty) => patch({ cbRepetitionPenalty })} />
          <SliderField label="Min P" value={vs.cbMinP} min={0} max={1} step={0.01} format={(v) => v.toFixed(2)} onCommit={(cbMinP) => patch({ cbMinP })} />
          <SliderField label="Top P" value={vs.cbTopP} min={0} max={1} step={0.01} format={(v) => v.toFixed(2)} onCommit={(cbTopP) => patch({ cbTopP })} />
        </div>
      )}

      {allowAccentFix && (
        <div className="rounded-[10px] border border-border bg-surface-2 px-3 py-2.5 space-y-3">
          <label className="flex items-start gap-2 cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={vs.accentFix} onChange={(e) => patch({ accentFix: e.target.checked })} />
            <span>
              <span className="text-[12px] font-medium">Her cümlede aksan düzeltme (Seed-VC)</span>
              <span className="block text-[11px] text-muted leading-relaxed">
                Chatterbox anadili İngilizce kendi sesiyle okur, Seed-VC rengi senin sesine çevirir. Sesin zaten düzeltilmiş bir kayıtsa gerekmez.
              </span>
            </span>
          </label>
          {vs.accentFix && <SeedVcFields vs={vs} patch={patch} />}
        </div>
      )}
    </div>
  );
}

function SeedVcFields({ vs, patch }: { vs: VoiceStudioSettings; patch: (p: Partial<VoiceStudioSettings>) => void }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <SliderField
        label="Kalite adımı (difüzyon; 30–50 yeterli, süre adımla doğru orantılı)"
        value={Math.min(vs.vcSteps, 100)}
        min={4}
        max={100}
        step={1}
        format={(v) => `${Math.round(v)} · 30 sn ses ≈ ${Math.max(5, Math.round((20 * Math.round(v)) / 30))} sn`}
        onCommit={(v) => patch({ vcSteps: Math.round(v) })}
      />
      <SliderField label="Referansa benzerlik" value={vs.vcSimilarityCfg} min={0} max={1} step={0.05} format={(v) => v.toFixed(2)} onCommit={(vcSimilarityCfg) => patch({ vcSimilarityCfg })} />
      <SliderField label="Anlaşılırlık" value={vs.vcIntelligibilityCfg} min={0} max={1} step={0.05} format={(v) => v.toFixed(2)} onCommit={(vcIntelligibilityCfg) => patch({ vcIntelligibilityCfg })} />
      <SliderField label="Uzunluk (<1 hızlı, >1 yavaş)" value={vs.vcLengthAdjust} min={0.5} max={2} step={0.05} format={(v) => `${v.toFixed(2)}×`} onCommit={(vcLengthAdjust) => patch({ vcLengthAdjust })} />
      <SliderField label="Top-p" value={vs.vcTopP} min={0.1} max={1} step={0.05} format={(v) => v.toFixed(2)} onCommit={(vcTopP) => patch({ vcTopP })} />
      <SliderField label="Temperature (Seed-VC)" value={vs.vcTemperature} min={0.1} max={2} step={0.05} format={(v) => v.toFixed(2)} onCommit={(vcTemperature) => patch({ vcTemperature })} />
      <SliderField label="Tekrar cezası" value={vs.vcRepetitionPenalty} min={1} max={3} step={0.05} format={(v) => v.toFixed(2)} onCommit={(vcRepetitionPenalty) => patch({ vcRepetitionPenalty })} />
      <div className="space-y-1.5 text-[11px] text-muted">
        <label className="flex items-start gap-2 cursor-pointer">
          <input type="checkbox" className="mt-0.5" checked={vs.vcConvertStyle} onChange={(e) => patch({ vcConvertStyle: e.target.checked })} />
          Aksanı / duyguyu da hedeften al
        </label>
        <label className="flex items-start gap-2 cursor-pointer">
          <input type="checkbox" className="mt-0.5" checked={vs.vcAnonymize} onChange={(e) => patch({ vcAnonymize: e.target.checked })} />
          Yalnız anonimleştir
        </label>
      </div>
      <p className="sm:col-span-2 lg:col-span-4 text-[10.5px] text-muted">
        Kalite adımı: 30 hızlı, 50–100 en iyi; 100 üstü çok yavaşlar, fark azdır. Top-p / temperature / tekrar cezası yalnız “aksanı da al” açıkken etkili.
      </p>
    </div>
  );
}

function VoiceFixTab({ voices, onUse }: { voices: ReferenceVoice[]; onUse: (lang: Lang, blob: Blob) => Promise<void> }) {
  const [source, setSource] = React.useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = React.useState<string | null>(null);
  const [target, setTarget] = React.useState("");
  const [vs, setVs] = React.useState<VoiceStudioSettings>({ ...DEFAULT_VOICESTUDIO, vcSteps: 40, vcSimilarityCfg: 0.7, vcIntelligibilityCfg: 0.7 });
  const [busy, setBusy] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<{ url: string; blob: Blob; seconds: number } | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const patch = (p: Partial<VoiceStudioSettings>) => setVs((c) => ({ ...c, ...p }));

  React.useEffect(() => {
    if (!target && voices.length) setTarget(voices.find((v) => v.id === "emre")?.id ?? voices[0].id);
  }, [voices, target]);

  function pick(file: File) {
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    setSource(file);
    setSourceUrl(URL.createObjectURL(file));
    setResult(null);
  }

  async function convert() {
    if (!source || !target) return;
    setBusy("convert");
    try {
      const form = new FormData();
      form.append("source", source);
      form.append("target", target);
      form.append("settings", JSON.stringify(vs));
      const res = await fetch("/api/voice/convert", { method: "POST", body: form });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || `Dönüştürülemedi (${res.status})`);
      }
      const blob = await res.blob();
      if (result) URL.revokeObjectURL(result.url);
      setResult({ url: URL.createObjectURL(blob), blob, seconds: Number(res.headers.get("X-Seconds")) || 0 });
      toast.success("Dönüştürüldü. Dinle, beğenirsen sesin yap.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Dönüştürülemedi");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-[15px]">Ses düzeltme (Seed-VC)</CardTitle>
          <CardDescription>
            Telaffuzu / aksanı doğru olan bir kayıt (ör. ttsmp3.com&apos;da okutulmuş İngilizce metin ya da senin temiz okuman) + kendi ham sesin →
            senin sesinle, doğru telaffuzlu kayıt. Çıkan kaydı tek tuşla İngilizce ya da Türkçe sesin yap. Midas&apos;taki sesini de böyle yapmıştın.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 rounded-[12px] border border-border p-3">
              <div className="text-[12.5px] font-semibold">1 · Kaynak (doğru telaffuz)</div>
              <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
                <FileAudio className="h-3.5 w-3.5" /> {source ? "Başka kayıt seç" : "Kayıt seç"}
              </Button>
              <input ref={fileRef} type="file" accept="audio/wav,audio/mpeg,audio/flac,.wav,.mp3,.flac" className="hidden" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
              {source && (
                <>
                  <div className="text-[11.5px] text-muted truncate">{source.name}</div>
                  {sourceUrl && <audio className="w-full" controls src={sourceUrl} />}
                </>
              )}
            </div>
            <div className="space-y-2 rounded-[12px] border border-border p-3">
              <div className="text-[12.5px] font-semibold">2 · Hedef (senin sesin)</div>
              <Select value={target || undefined} onValueChange={setTarget}>
                <SelectTrigger>
                  <SelectValue placeholder="Ses seç" />
                </SelectTrigger>
                <SelectContent>
                  {voices.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.id} {v.seconds ? `· ${v.seconds} sn` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {target && <audio className="w-full" controls preload="none" src={`/api/voice/references/audio?id=${encodeURIComponent(target)}`} />}
              <p className="text-[11px] text-muted">Ham kaydın listede yoksa “Eski kayıtlar” sekmesinden yükle.</p>
            </div>
          </div>

          <div className="rounded-[12px] border border-border p-3 space-y-3">
            <div className="text-[12.5px] font-semibold">3 · Ayarlar</div>
            <SeedVcFields vs={vs} patch={patch} />
          </div>

          <Button loading={busy === "convert"} disabled={!source || !target} onClick={() => void convert()}>
            <Wand2 className="h-4 w-4" /> Dönüştür
          </Button>

          {result && (
            <div className="rounded-[12px] border border-primary/40 bg-primary-soft/20 p-3 space-y-2">
              <div className="text-[12.5px] font-semibold">Sonuç · {result.seconds.toFixed(1)} sn</div>
              <audio className="w-full" controls src={result.url} />
              <div className="flex flex-wrap gap-2">
                {(["en", "tr"] as const).map((lang) => (
                  <Button
                    key={lang}
                    size="sm"
                    variant={lang === "en" ? "default" : "secondary"}
                    loading={busy === `use-${lang}`}
                    onClick={async () => {
                      setBusy(`use-${lang}`);
                      try {
                        await onUse(lang, result.blob);
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    <Mic className="h-3.5 w-3.5" /> {LANG_LABEL[lang]} sesim yap
                  </Button>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ArchiveCard({
  voices,
  error,
  languages,
  onChanged,
}: {
  voices: ReferenceVoice[];
  error: string | null;
  languages: Partial<Record<Lang, LanguageVoice>>;
  onChanged: () => Promise<void>;
}) {
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const inUse = (id: string) => (["en", "tr"] as const).filter((l) => languages[l]?.voice === id);

  async function upload(file: File) {
    const id = name || file.name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "-");
    setBusy("upload");
    try {
      await uploadReference(id, file, file.name);
      setName("");
      await onChanged();
      toast.success(`Kayıt eklendi: ${id}`);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove(id: string) {
    if (!window.confirm(`"${id}" silinsin mi? Bu sesi kullanan eski anlatılar yeniden okunamaz.`)) return;
    setBusy(`del-${id}`);
    try {
      await api(`/api/voice/references?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      await onChanged();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-[15px]">Tüm kayıtlar</CardTitle>
        <CardDescription>Ham kayıtların ve eski sesler. Ses düzeltmede hedef olarak kullanılabilir. Kullanımdakiler işaretli.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-[200px]">
            <Label>Ad (isteğe bağlı)</Label>
            <Input value={name} placeholder="emre-ham" onChange={(e) => setName(e.target.value.replace(/[^A-Za-z0-9_-]/g, ""))} />
          </div>
          <Button size="sm" variant="secondary" loading={busy === "upload"} onClick={() => fileRef.current?.click()}>
            <FileAudio className="h-3.5 w-3.5" /> Kayıt ekle
          </Button>
          <input ref={fileRef} type="file" accept="audio/wav,audio/mpeg,audio/flac,.wav,.mp3,.flac" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
        </div>
        {error && <p className="text-[11.5px] text-warning">{error}</p>}
        <div className="space-y-2">
          {voices.map((v) => {
            const used = inUse(v.id);
            return (
              <div key={v.id} className="rounded-[10px] border border-border bg-surface px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12.5px] font-medium">{v.id}</span>
                  <span className="text-[11px] text-muted">{v.seconds ? `${v.seconds} sn` : "?"}</span>
                  {used.map((l) => (
                    <span key={l} className="rounded-full bg-primary-soft px-2 py-0.5 text-[10.5px] text-primary-strong">
                      {LANG_LABEL[l]} sesim
                    </span>
                  ))}
                  <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-danger" disabled={used.length > 0} loading={busy === `del-${v.id}`} onClick={() => void remove(v.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <audio className="mt-1.5 w-full" controls preload="none" src={`/api/voice/references/audio?id=${encodeURIComponent(v.id)}&v=${encodeURIComponent(v.updatedAt)}`} />
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
