"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, ExternalLink, Link2, Unplug } from "lucide-react";
import { api, del, patchJson, postJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared";
import { useChannels } from "@/components/channels-provider";

interface YoutubeAccount {
  key: string;
  youtubeChannelId: string | null;
  youtubeChannelTitle: string | null;
  connectedAt: string | null;
}

interface YoutubeStatus {
  configured: boolean;
  connected: boolean;
  channelTitle: string | null;
  accounts: YoutubeAccount[];
  authUrl: string | null;
  redirectUri: string;
}

/** YouTube baglantisi: kullanicinin kendi Google Cloud OAuth istemcisi + tek tik izin. */
export default function YoutubeSettingsPage() {
  const [status, setStatus] = React.useState<YoutubeStatus | null>(null);
  const [clientId, setClientId] = React.useState("");
  const [clientSecret, setClientSecret] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    setStatus(await api<YoutubeStatus>("/api/youtube/status", { silent: true }).catch(() => null));
  }, []);

  React.useEffect(() => {
    void load();
    const q = new URLSearchParams(window.location.search);
    if (q.get("ok")) toast.success(`YouTube bağlandı${q.get("channel") ? `: ${q.get("channel")}` : ""}`);
    if (q.get("error")) toast.error(`YouTube bağlanamadı: ${q.get("error")}`);
  }, [load]);

  async function saveClient() {
    setBusy(true);
    try {
      setStatus(await postJson<YoutubeStatus>("/api/youtube/config", { clientId, clientSecret }));
      setClientSecret("");
      toast.success("OAuth istemcisi kaydedildi. Şimdi \"YouTube'u bağla\"ya basın.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(key: string) {
    setStatus(await del<YoutubeStatus>(`/api/youtube/config?kanal=${encodeURIComponent(key)}`));
    toast.success("YouTube bağlantısı kesildi");
  }

  async function assign(from: string, to: string) {
    setStatus(await patchJson<YoutubeStatus>("/api/youtube/config", { from, to }));
    toast.success("Bağlantı kanala atandı");
  }

  const { channels } = useChannels();
  const step = !status?.configured ? 1 : !status.connected ? 2 : 3;
  const accountOf = (key: string) => status?.accounts?.find((a) => a.key === key) ?? null;
  const legacy = accountOf("default");

  return (
    <div className="max-w-3xl">
      <PageHeader
        eyebrow="Kurulum"
        title="YouTube bağlantısı"
        description="Videolar ve Shorts panelden doğrudan kanalınıza yüklenir. Bir kez kurulur; sonra her videoda tek tuş."
      />

      <Card className="mb-5">
        <CardHeader>
          <CardTitle className="text-[15px]">1 · Google Cloud'da OAuth istemcisi oluşturun (bir kez, ~10 dk)</CardTitle>
          <CardDescription>Ücretsizdir. Anahtarlar yalnızca bu bilgisayarda (data/youtube.json) durur.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-[12.5px] leading-relaxed">
          <p className="text-[11.5px] text-muted">
            Bağlantıları YouTube kanalının bağlı olduğu Google hesabıyla açın. İlk girişte Google Cloud şartlarını sizin onaylamanız gerekir
            (kart istemez). Her adımda üstteki proje seçicide bu projenin seçili olduğundan emin olun.
          </p>
          <ol className="list-decimal pl-5 space-y-1.5">
            <li>
              <CloudLink href="https://console.cloud.google.com/">Google Cloud konsolu</CloudLink> › üstteki <b>proje seçici</b> › <b>Yeni proje</b> ›
              ad: <b>Tufanbeyli Video Stüdyosu</b> › Oluştur.
            </li>
            <li>
              <CloudLink href="https://console.cloud.google.com/apis/library/youtube.googleapis.com">YouTube Data API v3</CloudLink> ›{" "}
              <b>Etkinleştir</b>.
            </li>
            <li>
              <CloudLink href="https://console.cloud.google.com/auth/overview">Google Auth Platform</CloudLink> (eski adı “OAuth izin ekranı”) ›{" "}
              <b>Başlayın</b>: uygulama adı ve e-postanız, kitle <b>Harici</b>. Sonra <b>Kitle › Test kullanıcıları</b>na kendi Google hesabınızı
              ekleyin (yayınlamanız gerekmez).
            </li>
            <li>
              <CloudLink href="https://console.cloud.google.com/auth/clients">İstemciler</CloudLink> › <b>İstemci oluştur</b> › Uygulama türü{" "}
              <b>Web uygulaması</b>.
            </li>
            <li>
              <b>Yetkili yönlendirme URI'leri</b>ne tam olarak şunu ekleyin:
              <code className="ml-1 rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px]">{status?.redirectUri || "http://localhost:3333/api/youtube/callback"}</code>
            </li>
            <li>Çıkan <b>İstemci kimliği</b> ve <b>İstemci gizli anahtarı</b>nı aşağıya yapıştırın.</li>
          </ol>
          <div className="grid gap-3 pt-2">
            <div>
              <Label>İstemci kimliği (Client ID)</Label>
              <Input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="1234-abc.apps.googleusercontent.com" />
            </div>
            <div>
              <Label>İstemci gizli anahtarı (Client secret)</Label>
              <Input type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} placeholder="GOCSPX-…" />
            </div>
            <div>
              <Button size="sm" loading={busy} disabled={!clientId || !clientSecret} onClick={() => void saveClient()}>
                Kaydet
              </Button>
              {status?.configured ? <span className="ml-2 text-[11.5px] text-success">İstemci kayıtlı</span> : null}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-[15px]">2 · Kanallarınızı bağlayın</CardTitle>
          <CardDescription>
            Paneldeki her kanal kendi YouTube kanalına bağlanır; bir anlatı yüklenirken <b>o anlatının kanalının</b> hesabı kullanılır (yanlış kanala
            yükleme olmaz). Google izin ekranında doğru hesabı / marka kanalını seçin. “Google bu uygulamayı doğrulamadı” uyarısında{" "}
            <b>Gelişmiş › … sayfasına git</b> deyin (uygulama sizin, test modunda). Farklı Google hesaplarını Google Auth Platform › Kitle ›
            Test kullanıcıları&apos;na ekleyin. Bu sayfayı <code>http://localhost:3333</code> adresinden açın. 22.10.2026&apos;dan önce bağlanan
            kanallar yalnız video yükleyebilir; banner, açıklama, filigran ve oynatma listelerini (Kanallar › kanal › YouTube kanalı) göndermek için bir
            kez <b>Yeniden bağla</b> deyin.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {(channels ?? []).map((ch) => {
            const acc = accountOf(ch.id);
            return (
              <div key={ch.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-surface px-3 py-2.5">
                <div className="text-[13px]">
                  <div className="font-medium">{ch.name}</div>
                  <div className="text-[11.5px] text-muted">
                    {acc ? (
                      <span className="inline-flex items-center gap-1 text-success">
                        <CheckCircle2 className="h-3.5 w-3.5" /> YouTube: {acc.youtubeChannelTitle || "bağlı"}
                      </span>
                    ) : (
                      "Bağlı değil"
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {!acc && legacy && (
                    <Button size="sm" variant="ghost" onClick={() => void assign("default", ch.id)}>
                      Mevcut bağlantıyı ata ({legacy.youtubeChannelTitle || "YouTube"})
                    </Button>
                  )}
                  <Button size="sm" variant={acc ? "outline" : "default"} disabled={step < 2} onClick={() => (window.location.href = `/api/youtube/auth?kanal=${encodeURIComponent(ch.id)}`)}>
                    <Link2 className="h-3.5 w-3.5" /> {acc ? "Yeniden bağla" : "Bağla"}
                  </Button>
                  {acc && (
                    <Button size="sm" variant="ghost" onClick={() => void disconnect(ch.id)}>
                      <Unplug className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {legacy && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-dashed border-border px-3 py-2.5 text-[12px]">
              <span>
                Kanala atanmamış bağlantı: <b>{legacy.youtubeChannelTitle || "YouTube kanalı"}</b> — kanala bağlı olmayan anlatılar bunu kullanır.
                Yukarıdan bir kanala atayın.
              </span>
              <Button size="sm" variant="ghost" onClick={() => void disconnect("default")}>
                <Unplug className="h-3.5 w-3.5" /> Kes
              </Button>
            </div>
          )}
          {channels && channels.length === 0 && (
            <Button disabled={step < 2} onClick={() => (window.location.href = "/api/youtube/auth")}>
              <Link2 className="h-4 w-4" /> YouTube&apos;u bağla
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function CloudLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className="text-primary-strong underline" href={href} target="_blank" rel="noopener noreferrer">
      {children} <ExternalLink className="inline h-3 w-3" />
    </a>
  );
}
