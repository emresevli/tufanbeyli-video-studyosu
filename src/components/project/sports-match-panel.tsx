"use client";

import * as React from "react";
import { toast } from "sonner";
import { FileText, ImageIcon, RotateCcw, TriangleAlert, Trophy } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { api, mediaUrl, postJson } from "@/lib/client-api";
import { parseQuickEntry, QUICK_ENTRY_TEMPLATE, type SportsMatch } from "@/lib/sports-match";
import { cn } from "@/lib/utils";

/**
 * Mac sonu yorum paneli: hizli giris → kartlar (S01.png ...) → senaryo iskeleti.
 * Telif: yalniz metin/sayi/renk; arma, logo, oyuncu fotografi yok.
 */

interface GeneratedCard {
  fileName: string;
  label: string;
  path: string;
  vertical: boolean;
  scene: boolean;
}

interface SportsState {
  match: SportsMatch | null;
  text: string;
  notes: string;
  cards: GeneratedCard[];
  warning?: string;
}

interface ScriptResult {
  script: string;
  saved: boolean;
  placeholders: number;
  conflict?: boolean;
  warnings: string[];
}

const NOTES_HINT = [
  "Giriş: Tek cümlelik hükmün",
  "Taktik: Orta saha neden koptu?",
  "Kritik: 67. dakikadaki değişiklik maçı çevirdi",
  "Notlar: Sınıfta kalan …",
  "Son: Kapanış cümlen",
].join("\n");

export function SportsMatchPanel({ projectId, onChanged }: { projectId: string; onChanged?: () => void | Promise<unknown> }) {
  const [text, setText] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [cards, setCards] = React.useState<GeneratedCard[]>([]);
  const [serverWarning, setServerWarning] = React.useState<string | undefined>();
  const [lastWarnings, setLastWarnings] = React.useState<string[]>([]);
  const [script, setScript] = React.useState<ScriptResult | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [rendering, setRendering] = React.useState(false);
  const [writing, setWriting] = React.useState(false);
  const [stamp, setStamp] = React.useState(() => Date.now());

  React.useEffect(() => {
    let alive = true;
    setLoading(true);
    setScript(null);
    api<SportsState>(`/api/projects/${projectId}/sports`, { silent: true })
      .then((s) => {
        if (!alive) return;
        setText(s.text || "");
        setNotes(s.notes || "");
        setCards(s.cards || []);
        setServerWarning(s.warning);
      })
      .catch(() => {
        if (alive) setCards([]);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [projectId]);

  const preview = React.useMemo(() => (text.trim() ? parseQuickEntry(text) : null), [text]);
  const match = preview?.match ?? null;

  async function renderGraphics() {
    setRendering(true);
    try {
      const res = await postJson<{ cards: GeneratedCard[]; warnings: string[]; saved: string[] }>(
        `/api/projects/${projectId}/sports/graphics`,
        { text, notes }
      );
      setCards(res.cards);
      setLastWarnings(res.warnings);
      setStamp(Date.now());
      toast.success(`${res.cards.length} kart üretildi, ${res.saved.length} sahne görseli kaydedildi`);
      await onChanged?.();
    } catch {
      /* toast api() icinde */
    } finally {
      setRendering(false);
    }
  }

  async function writeScript(force = false) {
    setWriting(true);
    try {
      const res = await postJson<ScriptResult>(`/api/projects/${projectId}/sports/script`, { text, notes, force });
      if (res.conflict) {
        setScript(res);
        if (window.confirm("Bu projede zaten bir senaryo var. Maç sonu iskeletiyle değiştirilsin mi? (Eski metin silinir)")) {
          await writeScript(true);
        } else {
          toast.message("Senaryo kaydedilmedi; iskelet aşağıda, kopyalayabilirsin");
        }
        return;
      }
      setScript(res);
      if (res.saved) {
        toast.success(`Senaryo iskeleti kaydedildi · ${res.placeholders} [YORUM] yer tutucusu dolduracak`);
        await onChanged?.();
      }
    } catch {
      /* toast api() icinde */
    } finally {
      setWriting(false);
    }
  }

  const sceneCards = cards.filter((c) => c.scene);
  const extraCards = cards.filter((c) => !c.scene);

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-primary" /> Maç verisi
              </CardTitle>
              <CardDescription>
                Her satır <code>Anahtar: değer</code>, öğeler <code>|</code> ile ayrılır. İlk satır skor. Dizilişte kaleci önce,
                sonra her hat <b>sağdan sola</b>; hatları <code>;</code> ile ayır. Arma, logo, oyuncu fotoğrafı kullanılmaz:
                kartlar yalnız yazı, sayı ve takım renkleriyle çizilir.
              </CardDescription>
            </div>
            {!text.trim() && (
              <Button size="sm" variant="outline" onClick={() => setText(QUICK_ENTRY_TEMPLATE)}>
                <RotateCcw className="h-3.5 w-3.5" /> Örnek şablonu koy
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={14}
            disabled={loading}
            spellCheck={false}
            className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 font-mono text-[12px] leading-relaxed"
            placeholder={QUICK_ENTRY_TEMPLATE}
          />

          {match && <MatchSummary match={match} />}
          {preview && preview.warnings.length > 0 && <WarningList items={preview.warnings} />}

          <div>
            <label className="mb-1 block text-[12.5px] font-semibold">Yorum notlarım (isteğe bağlı)</label>
            <p className="mb-2 text-[12px] text-muted">
              <code>Taktik: …</code>, <code>Kritik: …</code>, <code>Notlar: …</code>, <code>Son: …</code> gibi satırlar ilgili bölümün
              [YORUM] yerine yazılır; anahtarsız satırlar senaryonun başına not olarak düşer (okunmaz).
            </p>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={4}
              disabled={loading}
              className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-[13px] leading-relaxed"
              placeholder={NOTES_HINT}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button loading={rendering} disabled={!match || writing || loading} onClick={() => void renderGraphics()}>
              <ImageIcon className="h-4 w-4" /> Grafikleri üret
            </Button>
            <Button variant="secondary" loading={writing} disabled={!match || rendering || loading} onClick={() => void writeScript()}>
              <FileText className="h-4 w-4" /> Senaryo iskeletini yaz
            </Button>
          </div>
          {serverWarning && <WarningList items={[serverWarning]} />}
          {lastWarnings.length > 0 && <WarningList items={lastWarnings} />}
        </CardContent>
      </Card>

      {cards.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Üretilen kartlar</CardTitle>
            <CardDescription>
              Sahne kartları <code>longform/my-images</code> içine sahne koduyla yazıldı (S01.png, S12a.png …) ve montajda o sahneye
              düşer. Bölüm kartları ve dikey (Shorts) sürümler <code>longform/spor-grafikleri</code> klasöründe.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <ThumbGrid cards={sceneCards} stamp={stamp} />
            {extraCards.length > 0 && (
              <>
                <div className="text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">Ek kartlar</div>
                <ThumbGrid cards={extraCards} stamp={stamp} />
              </>
            )}
          </CardContent>
        </Card>
      )}

      {script && (
        <Card>
          <CardHeader>
            <CardTitle>Senaryo iskeleti</CardTitle>
            <CardDescription>
              {script.saved
                ? "Kaydedildi: Stüdyo › Kendi senaryom'da düzenleyebilirsin."
                : "Kaydedilmedi (projede başka senaryo var). Metni buradan kopyalayabilirsin."}{" "}
              {script.placeholders > 0 && (
                <b className="text-warning">
                  {script.placeholders} adet [YORUM: …] yer tutucusu var; seslendirmeden önce kendi sözlerinle değiştir.
                </b>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <textarea
              readOnly
              value={script.script}
              rows={16}
              className="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 font-mono text-[12px] leading-relaxed"
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function MatchSummary({ match }: { match: SportsMatch }) {
  const chips: [string, number][] = [
    ["gol", match.goals.length],
    ["kart", match.cards.length],
    ["istatistik", match.stats.length],
    ["ilk 11", (match.lineups.home ? 1 : 0) + (match.lineups.away ? 1 : 0)],
    ["değişiklik", match.substitutions.length],
    ["not", match.ratings.length],
    ["kritik an", match.moments.length],
    ["puan satırı", match.standings.length],
  ];
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-surface-2 px-3 py-2 text-[12.5px]">
      <span className="inline-flex items-center gap-1.5 font-semibold">
        <span className="h-3 w-3 rounded-sm" style={{ background: match.home.primary }} />
        {match.home.name}
        <span className="px-1 font-bold text-primary">
          {match.score.home}-{match.score.away}
        </span>
        {match.away.name}
        <span className="h-3 w-3 rounded-sm" style={{ background: match.away.primary }} />
      </span>
      {chips.map(([label, n]) => (
        <span
          key={label}
          className={cn("rounded-full px-2 py-0.5", n > 0 ? "bg-success-soft text-success" : "bg-surface-3 text-muted")}
        >
          {n} {label}
        </span>
      ))}
    </div>
  );
}

function WarningList({ items }: { items: string[] }) {
  return (
    <div className="rounded-[12px] border border-warning/25 bg-warning-soft px-3 py-2 text-[12.5px] text-warning">
      {items.map((w, i) => (
        <div key={i} className="flex gap-2">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 break-words">{w}</span>
        </div>
      ))}
    </div>
  );
}

function ThumbGrid({ cards, stamp }: { cards: GeneratedCard[]; stamp: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
      {cards.map((c) => {
        const src = `${mediaUrl(c.path)}&t=${stamp}`;
        return (
          <a
            key={c.fileName}
            href={src}
            target="_blank"
            rel="noreferrer"
            className="group overflow-hidden rounded-[12px] border border-border bg-surface-2 transition hover:border-primary/40"
          >
            <div className={cn("bg-black", c.vertical ? "mx-auto aspect-[9/16] max-h-56" : "aspect-video")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={c.label} loading="lazy" className="h-full w-full object-contain" />
            </div>
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[12px]">
              <span className="font-mono font-semibold">{c.fileName.replace(/\.png$/, "")}</span>
              <span className="truncate text-muted">{c.label}</span>
            </div>
          </a>
        );
      })}
    </div>
  );
}
