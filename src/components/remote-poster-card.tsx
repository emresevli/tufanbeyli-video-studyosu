"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, Copy, RefreshCw, Server } from "lucide-react";
import { api, postJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";

/**
 * Bilgisayar kapalıyken paylaşım (25.10.2026): uzak paylaşım sunucusu (cPanel Node.js + cron, uzak-paylasim/) bağlantısı.
 * Kurulum rehberi: uzak-paylasim/KURULUM.md. Panel önümüzdeki 48 saatin gönderilerini sunucuya yükler, sunucu saatinde gönderir.
 */
interface Status {
  url: string;
  enabled: boolean;
  hasSecret: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  queue: Array<{ id: string; platform: string; kind: string; publishAt: string; status: string; error?: string | null }> | null;
}

export function RemotePosterCard() {
  const [s, setS] = React.useState<Status | null>(null);
  const [url, setUrl] = React.useState("");
  const [secret, setSecret] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const r = await api<Status>("/api/social/remote?kuyruk=1", { silent: true });
    setS(r);
    setUrl((u) => u || r.url);
  }, []);
  React.useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    try {
      await fn();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const bekleyen = s?.queue?.filter((q) => q.status === "planned") ?? [];

  return (
    <Card className="mt-5">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[15px]">
          <Server className="h-4 w-4 text-muted" /> Bilgisayar kapalıyken paylaşım
          {s?.enabled ? <Badge variant="success" dot>Açık</Badge> : <Badge dot>Kapalı</Badge>}
        </CardTitle>
        <CardDescription>
          Panel önümüzdeki 48 saatin Reels, hikâye ve TikTok gönderilerini kendi sunucuna (ör. yulee.com.tr) önceden yükler; sunucu
          saati gelince gönderir. Bilgisayarın açık olması gerekmez. Kurulum: <code>uzak-paylasim/KURULUM.md</code>.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-[13px]">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <Label>Sunucu adresi</Label>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://paylas.yulee.com.tr" />
          </div>
          <Button
            variant="outline"
            loading={busy === "save"}
            onClick={() =>
              run("save", async () => {
                await postJson("/api/social/remote", { action: "save", url });
                toast.success("Adres kaydedildi");
                await load();
              })
            }
          >
            Kaydet
          </Button>
        </div>

        <div className="rounded-[10px] border border-border bg-surface-2 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">Gizli anahtar</span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                loading={busy === "secret"}
                onClick={() =>
                  run("secret", async () => {
                    const r = await postJson<{ secret: string }>("/api/social/remote", { action: "secret" });
                    setSecret(r.secret);
                  })
                }
              >
                Anahtarı göster
              </Button>
              {secret && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    void navigator.clipboard.writeText(secret);
                    toast.success("Anahtar kopyalandı");
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> Kopyala
                </Button>
              )}
            </div>
          </div>
          {secret ? (
            <code className="mt-2 block break-all rounded-[6px] bg-surface px-2 py-1.5 font-mono text-[12px]">{secret}</code>
          ) : (
            <p className="mt-1 text-[12.5px] text-muted">cPanel › Setup Node.js App › ortam değişkeni <code>UZAK_ANAHTAR</code> olarak yapıştırılır.</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2">
            <Switch
              checked={Boolean(s?.enabled)}
              disabled={busy === "toggle" || !s}
              onCheckedChange={(v) =>
                run("toggle", async () => {
                  await postJson("/api/social/remote", { action: "save", enabled: v });
                  toast.success(v ? "Uzak paylaşım açıldı" : "Uzak paylaşım kapatıldı (panel yeniden kendisi gönderir)");
                  await load();
                })
              }
            />
            Gönderimleri sunucu yapsın
          </label>
          <Button
            size="sm"
            variant="outline"
            loading={busy === "test"}
            onClick={() =>
              run("test", async () => {
                const r = await postJson<{ message: string }>("/api/social/remote", { action: "test" });
                toast.success(r.message);
              })
            }
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> Bağlantıyı dene
          </Button>
          {s?.enabled && (
            <Button
              size="sm"
              variant="ghost"
              loading={busy === "sync"}
              onClick={() =>
                run("sync", async () => {
                  const r = await postJson<{ result: { uploaded: number; finished: number; failed: number } | null }>("/api/social/remote", { action: "sync" });
                  toast.success(r.result ? `Eşitlendi: ${r.result.uploaded} yüklendi, ${r.result.finished} gönderilmiş` : "Eşitleme sürüyor");
                  await load();
                })
              }
            >
              <RefreshCw className="h-3.5 w-3.5" /> Şimdi eşitle
            </Button>
          )}
        </div>

        {s && (
          <div className="space-y-1 text-[12.5px] text-muted">
            {s.lastSyncAt && <div>Son eşitleme: {formatDate(s.lastSyncAt)}</div>}
            {s.lastError && <div className="text-danger">Son hata: {s.lastError}</div>}
            {s.queue && (
              <div>
                Sunucuda bekleyen: <span className="font-medium text-foreground">{bekleyen.length}</span>
                {bekleyen[0] && <> · sıradaki {formatDate(bekleyen[0].publishAt)} ({bekleyen[0].platform} {bekleyen[0].kind})</>}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
