"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, Check, CircleDashed, RefreshCw, SkipForward, Undo2, X } from "lucide-react";
import { api, postJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared";
import { useExtraFeatures } from "@/components/extra-features-provider";
import { cn } from "@/lib/utils";
import { SETUP_POLL_STEPS, type SetupStep, type SetupStepId } from "@/lib/setup-wizard";

interface WizardData {
  steps: SetupStep[];
  skipped: SetupStepId[];
  ready: boolean;
  doneRequired: number;
  totalRequired: number;
  current: SetupStepId | null;
  remaining: number;
}

/** Masaustu uygulamasinin (Electron) panele actigi kopru: masaustu/src/panel-preload.js. Tarayicida yok. */
declare global {
  interface Window {
    tufanbeyliMasaustu?: { sesAraclariniKur?: () => void; modelleriIndir?: () => void };
  }
}

const POLL_MS = 5_000;

/**
 * Kurulum sihirbazi: sistem, ses araclari, Flow girisi, Flow secicileri, Chatterbox, kanal; istege bagli kanal basina
 * YouTube izni, kanal ayarlarini YouTube'a gonderme ve LatentSync. OpenAI adimi yalniz Ek ozellikler > "OpenAI ile yazdirma"
 * acikken gorunur. Eksik adimlar otomatik bulunur; her adimda tek dugme ve "Atla". Giris / izin / kurulum beklenen
 * adimlarda sayfa 5 sn'de bir kendisi yoklar ve tamamlaninca siradakine gecer. Masaustu uygulamasi ilk acilista
 * /setup?ilk=1 acar; "Bitir" kaydi (wizardDoneAt) sonraki acilislarda sihirbazi kapatir.
 */
export default function SetupPage() {
  const router = useRouter();
  const { features } = useExtraFeatures();
  const [data, setData] = React.useState<WizardData | null>(null);
  const [checking, setChecking] = React.useState(false);
  const [firstRun, setFirstRun] = React.useState(false);
  const [finishing, setFinishing] = React.useState(false);
  const [busy, setBusy] = React.useState<SetupStepId | null>(null);
  const [vsUrl, setVsUrl] = React.useState("");
  const [apiKey, setApiKey] = React.useState("");
  const [storageMode, setStorageMode] = React.useState<"memory" | "encrypted">("encrypted");

  const load = React.useCallback(async (quiet = false) => {
    if (!quiet) setChecking(true);
    try {
      const next = await api<WizardData>("/api/setup/wizard", quiet ? { silent: true } : undefined);
      setData((prev) => {
        // Bekleyen adim kendiliginden tamamlandiysa (giris, izin, kurulum) haber ver; sayfa siradakine gecer
        if (prev?.current && prev.current !== next.current) {
          const was = next.steps.find((s) => s.id === prev.current);
          if (was?.status === "done") {
            const following = next.steps.find((s) => s.id === next.current);
            toast.success(`${was.title} tamam`, { description: following ? `Sıradaki: ${following.title}` : "Tüm adımlar tamam." });
          }
        }
        return next;
      });
      const vs = next.steps.find((s) => s.id === "voicestudio");
      setVsUrl((prev) => prev || vs?.value || "");
    } finally {
      if (!quiet) setChecking(false);
    }
  }, []);

  React.useEffect(() => {
    setFirstRun(new URLSearchParams(window.location.search).get("ilk") === "1");
    void load().catch(() => {});
  }, [load]);

  // Giris / izin / kurulum beklenen adimda kendiliginden yokla (sekme gorunurken)
  const pollCurrent = data?.current && SETUP_POLL_STEPS.includes(data.current) ? data.current : null;
  React.useEffect(() => {
    if (!pollCurrent) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true).catch(() => {});
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [pollCurrent, load]);

  const finish = React.useCallback(async () => {
    setFinishing(true);
    try {
      await postJson("/api/setup/wizard", { action: "finish" });
      router.push("/");
    } catch {
      // hata mesajini postJson gosterdi
    } finally {
      setFinishing(false);
    }
  }, [router]);

  // Ilk acilis: hicbir adim beklemiyorsa "Hazir" gosterip panele gec
  const allSettled = data?.remaining === 0;
  React.useEffect(() => {
    if (!firstRun || !allSettled) return;
    const timer = window.setTimeout(() => void finish(), 3_000);
    return () => window.clearTimeout(timer);
  }, [firstRun, allSettled, finish]);

  async function act(step: SetupStep, primary = true) {
    setBusy(step.id);
    try {
      if (!primary) {
        await postJson("/api/setup/wizard", { action: step.status === "skipped" ? "unskip" : "skip", step: step.id });
      } else if (step.action === "recheck") {
        // yalnizca yeniden kontrol
      } else if (step.action === "copy-ffmpeg") {
        await navigator.clipboard.writeText(step.value || "");
        toast.success("Komut kopyalandı", { description: "PowerShell'e yapıştırıp çalıştırın, sonra paneli BASLAT ile yeniden açın." });
        return;
      } else if (step.action === "flow-open") {
        await postJson("/api/setup/wizard", { action: "flow-open" });
        toast.success("Flow açıldı", { description: "Giriş ekranı geldiyse Chrome'da Google hesabınıza bir kez elle giriş yapın." });
      } else if (step.action === "calibrate") {
        toast.info("Otomatik kalibrasyon başladı: Flow açılıyor, proje editörüne giriliyor…", { duration: 8_000 });
        const result = await postJson<{ session: { status: string }; results: Array<{ found: boolean }> }>("/api/setup/wizard", {
          action: "calibrate",
        });
        if (result.session.status === "needs_login") toast.warning("Önce Flow girişi: Chrome'da Google hesabınıza giriş yapın.");
        else toast.success(`Kalibrasyon bitti: ${result.results.filter((r) => r.found).length}/${result.results.length} öğe bulundu`);
      } else if (step.action === "voicestudio-connect") {
        await postJson("/api/setup/wizard", { action: "voicestudio", url: vsUrl.trim() || step.value });
        toast.success("Chatterbox bağlandı");
      } else if (step.action === "youtube-configure") {
        router.push(step.href || "/settings/youtube");
        return;
      } else if (step.action === "youtube-connect") {
        if (!step.href) {
          toast.error("Bağlantı adresi alınamadı; Yeniden kontrol edin");
          return;
        }
        // Masaustu uygulamasinda Google izin sayfasi sistem tarayicisinda acilir (pencere.js)
        window.open(step.href, "_blank", "noopener");
        toast.info("Google izin sayfası tarayıcıda açıldı", {
          description: "Doğru hesabı ve YouTube kanalını seçip izin verin. Sihirbaz izni kendisi algılayıp devam eder.",
          duration: 10_000,
        });
        return;
      } else if (step.action === "voice-tools-install") {
        const bridge = window.tufanbeyliMasaustu?.sesAraclariniKur;
        if (bridge) {
          bridge();
          toast.info("Ses araçlarını kur penceresi açıldı", { description: "Her adımı orada seçip onaylayın; bitince sihirbaz kendisi devam eder." });
        } else {
          toast.info("Ses araçları bu pencereden kurulamıyor", {
            description: "Masaüstü uygulamasında Uygulama › Ses araçlarını kur, ya da panel klasöründeki KUR.cmd.",
            duration: 10_000,
          });
        }
        return;
      } else if (step.action === "open-url") {
        // Masaustu uygulamasinda dis adres sistem tarayicisinda acilir (pencere.js)
        if (step.href) window.open(step.href, "_blank", "noopener");
        toast.info("Kurduktan sonra Yeniden kontrol edin");
        return;
      } else if (step.action === "voice-models-download") {
        const bridge = window.tufanbeyliMasaustu?.modelleriIndir;
        if (bridge) {
          bridge();
          toast.info("Ses modelleri iniyor", { description: "İlerleme ayrı pencerede. Bitince ses sunucuları açılır ve sihirbaz kendisi devam eder." });
        } else {
          toast.info("Modeller yalnız masaüstü uygulamasından indirilir", { duration: 8_000 });
        }
        return;
      } else if (step.action === "open-channel-youtube") {
        router.push(step.href || "/kanallar");
        return;
      } else if (step.action === "open-channel") {
        router.push(step.href || "/kanallar");
        return;
      } else if (step.action === "openai-key") {
        if (!apiKey.trim()) {
          toast.error("Anahtarı girin ya da adımı atlayın");
          return;
        }
        await postJson("/api/settings/openai", { apiKey: apiKey.trim(), storageMode });
        setApiKey("");
        const test = await postJson<{ ok: boolean; message: string }>("/api/settings/openai/test");
        if (test.ok) toast.success("OpenAI anahtarı kaydedildi ve çalışıyor");
        else toast.error(test.message);
      } else if (step.action === "skip") {
        await postJson("/api/setup/wizard", { action: "skip", step: step.id });
      }
      await load();
    } catch {
      // hata mesajini api() gosterdi
    } finally {
      setBusy(null);
    }
  }

  if (!data) {
    return (
      <div className="max-w-4xl">
        <Skeleton className="mb-6 h-32 rounded-[22px]" />
        <Skeleton className="h-96 rounded-[18px]" />
      </div>
    );
  }

  const steps = data.steps.filter((s) => s.id !== "openai" || features.openAi);
  const current = steps.find((s) => s.id === data.current) ?? null;
  const needsInput = current && (current.action === "openai-key" || current.action === "voicestudio-connect");

  return (
    <div className="max-w-4xl pb-16">
      <PageHeader
        eyebrow="Kurulum"
        title="Kurulum"
        description="Eksik adımlar otomatik bulunur. Her adımda tek düğme var; istemediğin adımı atlayabilirsin. Girişleri ve izinleri sen yaparsın, sihirbaz tamamlandığını kendisi görüp sıradakine geçer."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void load()} loading={checking}>
              <RefreshCw className="h-3.5 w-3.5" /> Yeniden kontrol et
            </Button>
            {!allSettled && (
              <Button variant="ghost" size="sm" onClick={() => void finish()} loading={finishing}>
                Şimdilik bitir
              </Button>
            )}
          </>
        }
      />

      <div
        className={cn(
          "mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[18px] border px-5 py-4",
          data.ready ? "border-success/30 bg-success-soft/50" : "border-primary/25 bg-primary-soft/40"
        )}
      >
        <div>
          <div className={cn("text-[17px] font-extrabold", data.ready ? "text-success" : "text-primary-strong")}>
            {data.ready ? "Hazır" : `${data.doneRequired}/${data.totalRequired} zorunlu adım tamam`}
          </div>
          <p className="mt-0.5 text-[12px] text-muted">
            {allSettled
              ? data.ready
                ? `Tüm adımlar tamam ya da atlandı.${firstRun ? " Panele geçiliyor…" : ""}`
                : "Bekleyen adım yok; atlanan zorunlu adımları sonra buradan tamamlayabilirsin."
              : `Sıradaki: ${current?.title ?? "—"}${pollCurrent ? " · tamamlanınca kendiliğinden devam eder" : ""}`}
          </p>
        </div>
        {allSettled && (
          <Button loading={finishing} onClick={() => void finish()}>
            Panele geç <ArrowRight className="h-4 w-4" />
          </Button>
        )}
        {current && !allSettled && (
          <Button
            loading={busy === current.id}
            disabled={busy !== null}
            onClick={() => {
              if (needsInput) document.getElementById(`adim-${current.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
              else void act(current);
            }}
          >
            {needsInput ? "Sıradaki adıma git" : current.actionLabel} <ArrowRight className="h-4 w-4" />
          </Button>
        )}
      </div>

      <ol className="space-y-3">
        {steps.map((step, index) => {
          const isCurrent = step.id === data.current;
          const done = step.status === "done";
          const skipped = step.status === "skipped";
          return (
            <li
              key={step.id}
              id={`adim-${step.id}`}
              className={cn(
                "rounded-[16px] border bg-surface px-4 py-3.5 card-shadow",
                isCurrent ? "border-primary/40 ring-2 ring-primary/20" : "border-border",
                (done || skipped) && !isCurrent && "opacity-90"
              )}
            >
              <div className="flex flex-wrap items-start gap-3">
                <span
                  className={cn(
                    "icon-tile h-8 w-8 shrink-0 rounded-[10px] text-[12px] font-extrabold tabular-nums",
                    done ? "icon-tile-success" : skipped ? "icon-tile-neutral" : isCurrent ? "icon-tile-solid" : "icon-tile-neutral"
                  )}
                >
                  {done ? <Check className="h-4 w-4" /> : skipped ? <SkipForward className="h-3.5 w-3.5" /> : index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-bold">{step.title}</span>
                    {!step.required && <Badge>isteğe bağlı</Badge>}
                    {done && <Badge variant="success">tamam</Badge>}
                    {skipped && <Badge>atlandı</Badge>}
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-muted">{step.detail}</p>

                  {step.checks && (!done || isCurrent) && (
                    <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {step.checks.map((c) => (
                        <li key={c.label} className="flex items-start gap-1.5 text-[11.5px]">
                          {c.ok ? <Check className="mt-0.5 h-3.5 w-3.5 text-success" /> : <X className="mt-0.5 h-3.5 w-3.5 text-danger" />}
                          <span>
                            <span className="font-semibold">{c.label}</span> <span className="text-muted-2">{c.detail}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {step.action === "voicestudio-connect" && (!done || isCurrent) && (
                    <div className="mt-2 max-w-sm">
                      <Input value={vsUrl} onChange={(e) => setVsUrl(e.target.value)} placeholder="http://127.0.0.1:3901" />
                    </div>
                  )}
                  {step.action === "openai-key" && !done && !skipped && (
                    <div className="mt-2 grid max-w-xl grid-cols-1 gap-2 sm:grid-cols-[1fr_190px]">
                      <Input type="password" autoComplete="off" placeholder="sk-..." value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
                      <Select value={storageMode} onValueChange={(v) => setStorageMode(v as "memory" | "encrypted")}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="encrypted">Şifreli sakla</SelectItem>
                          <SelectItem value="memory">Yalnızca bu oturum</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {skipped ? (
                    <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void act(step, false)}>
                      <Undo2 className="h-3.5 w-3.5" /> Geri al
                    </Button>
                  ) : (
                    <>
                      {!done && step.action !== "skip" && (
                        <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void act(step, false)}>
                          Atla
                        </Button>
                      )}
                      {(!done || step.action === "open-channel" || step.action === "voicestudio-connect" || step.action === "youtube-connect") && (
                        <Button
                          size="sm"
                          variant={isCurrent ? "default" : done ? "outline" : "secondary"}
                          loading={busy === step.id}
                          disabled={busy !== null}
                          onClick={() => void act(step)}
                        >
                          {step.actionLabel}
                        </Button>
                      )}
                      {done && step.action !== "open-channel" && step.action !== "voicestudio-connect" && step.action !== "youtube-connect" && (
                        <span className="inline-flex items-center gap-1 text-[11.5px] text-success">
                          <Check className="h-3.5 w-3.5" /> Bitti
                        </span>
                      )}
                      {!done && step.required && !isCurrent && <CircleDashed className="h-4 w-4 text-muted-2" />}
                    </>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
