"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, ExternalLink, Link2, RefreshCw, Unplug } from "lucide-react";
import { api, del, postJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared";
import { useChannels } from "@/components/channels-provider";
import { RemotePosterCard } from "@/components/remote-poster-card";
import type { SocialAccountSummary, SocialPlatform } from "@/lib/social-links";

interface FbAccount extends SocialAccountSummary {
  pageName: string | null;
}

interface SocialStatus {
  instagram: { accounts: SocialAccountSummary[] };
  facebook: { configured: boolean; appId: string | null; redirectUri: string; accounts: FbAccount[] };
  tiktok: { configured: boolean; clientKey: string | null; redirectUri: string; accounts: SocialAccountSummary[] };
}

/** Instagram ve TikTok bağlantısı (23.10.2026): her panel kanalı kendi hesabına. Yükleme düğmeleri sonraki adım. */
export default function SocialSettingsPage() {
  const [status, setStatus] = React.useState<SocialStatus | null>(null);
  const [igToken, setIgToken] = React.useState<Record<string, string>>({});
  const [clientKey, setClientKey] = React.useState("");
  const [clientSecret, setClientSecret] = React.useState("");
  const [fbAppId, setFbAppId] = React.useState("");
  const [fbSecret, setFbSecret] = React.useState("");
  const [fbBusiness, setFbBusiness] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const { channels } = useChannels();

  const load = React.useCallback(async () => {
    setStatus(await api<SocialStatus>("/api/social", { silent: true }).catch(() => null));
  }, []);

  React.useEffect(() => {
    void load();
    const q = new URLSearchParams(window.location.search);
    if (q.get("ok") === "facebook") toast.success(`Facebook ile bağlandı${q.get("hesap") ? `: ${q.get("hesap")}` : ""}`);
    if (q.get("ok") === "tiktok") toast.success(`TikTok bağlandı${q.get("hesap") ? `: ${q.get("hesap")}` : ""}`);
    if (q.get("error")) toast.error(`Bağlanamadı: ${q.get("error")}`);
  }, [load]);

  async function run(id: string, fn: () => Promise<void>) {
    setBusy(id);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  }

  const igOf = (key: string) => status?.instagram.accounts.find((a) => a.key === key) ?? null;
  const fbOf = (key: string) => status?.facebook?.accounts.find((a) => a.key === key) ?? null;
  const ttOf = (key: string) => status?.tiktok.accounts.find((a) => a.key === key) ?? null;

  const connectIg = (key: string) =>
    run(`ig-${key}`, async () => {
      const r = await postJson<{ account: SocialAccountSummary; status: SocialStatus }>("/api/social", { action: "instagram-token", kanal: key, token: igToken[key] || "" });
      setStatus(r.status);
      setIgToken((t) => ({ ...t, [key]: "" }));
      toast.success(`Instagram bağlandı: @${r.account.username ?? "hesap"}`);
    });

  const test = (platform: SocialPlatform | "facebook", key: string) =>
    run(`test-${platform}-${key}`, async () => {
      const r = await postJson<{ username: string; status: SocialStatus }>("/api/social", { action: "test", platform, kanal: key });
      setStatus(r.status);
      toast.success(`Bağlantı çalışıyor: ${r.username}`);
    });

  const disconnect = (platform: SocialPlatform | "facebook", key: string) =>
    run(`del-${platform}-${key}`, async () => {
      setStatus(await del<SocialStatus>(`/api/social?platform=${platform}&kanal=${encodeURIComponent(key)}`));
      toast.success("Bağlantı kesildi");
    });

  const saveFb = () =>
    run("fb-app", async () => {
      setStatus(await postJson<SocialStatus>("/api/social/facebook/config", { appId: fbAppId, appSecret: fbSecret }));
      setFbSecret("");
      toast.success("Meta uygulaması kaydedildi. Şimdi kanalın yanındaki Facebook ile bağlan düğmesine basın.");
    });

  const saveClient = () =>
    run("tt-client", async () => {
      setStatus(await postJson<SocialStatus>("/api/social/tiktok/config", { clientKey, clientSecret }));
      setClientSecret("");
      toast.success("TikTok uygulaması kaydedildi. Şimdi kanalın yanındaki “Bağla”ya basın.");
    });

  const kanallar = channels ?? [];

  return (
    <div className="max-w-3xl">
      <PageHeader
        eyebrow="Kurulum"
        title="Instagram ve TikTok"
        description="Her panel kanalı kendi Instagram ve TikTok hesabına bağlanır. Anahtarlar yalnız bu bilgisayarda (data/sosyal.json, şifreli) durur."
      />

      <Card className="mb-5">
        <CardHeader>
          <CardTitle className="text-[15px]">Instagram (Reels)</CardTitle>
          <CardDescription>
            Hesap <b>profesyonel</b> olmalı (İşletme ya da İçerik üreticisi). Facebook sayfası gerekmez. Bir kez ~10 dk; sonra panel belirteci
            60 günde bir kendisi yeniler.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-[12.5px] leading-relaxed">
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>
              <Ext href="https://developers.facebook.com/apps/creation/">Meta for Developers › Uygulama oluştur</Ext> › kullanım durumu{" "}
              <b>Instagram ile mesaj ve içerik yönetimi</b> (Instagram API) › ad: <b>Tufanbeyli Video Stüdyosu</b>.
            </li>
            <li>
              Uygulamada <b>Instagram › Instagram girişiyle API kurulumu</b> › <b>1. Erişim belirteçleri oluştur</b> › <b>Hesap ekle</b> ile kanalın
              Instagram hesabına girin (hesap uygulamanın <b>Roller › Instagram test kullanıcıları</b>na eklenip Instagram&apos;dan davet kabul
              edilmeli: Ayarlar › Uygulamalar ve web siteleri › Test kullanıcısı davetleri).
            </li>
            <li>
              İzinlerde <b>instagram_business_basic</b> ve <b>instagram_business_content_publish</b> açık olsun. <b>Belirteç oluştur</b>&apos;un verdiği
              uzun metni aşağıda kanalın satırına yapıştırıp <b>Bağla</b> deyin.
            </li>
          </ol>
          <div className="space-y-2 pt-1">
            {kanallar.map((ch) => {
              const acc = igOf(ch.id);
              return (
                <div key={ch.id} className="rounded-[10px] border border-border bg-surface px-3 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[13px]">
                      <div className="font-medium">{ch.name}</div>
                      <div className="text-[11.5px] text-muted">
                        {acc ? (
                          <span className="inline-flex items-center gap-1 text-success">
                            <CheckCircle2 className="h-3.5 w-3.5" /> @{acc.username || "bağlı"}
                            {acc.expiresAt ? <span className="text-muted"> · belirteç {gun(acc.expiresAt)} gün</span> : null}
                          </span>
                        ) : (
                          "Bağlı değil"
                        )}
                      </div>
                    </div>
                    {acc && (
                      <div className="flex items-center gap-1.5">
                        <Button size="sm" variant="outline" loading={busy === `test-instagram-${ch.id}`} onClick={() => void test("instagram", ch.id)}>
                          <RefreshCw className="h-3.5 w-3.5" /> Dene
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => void disconnect("instagram", ch.id)}>
                          <Unplug className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <Input
                      type="password"
                      value={igToken[ch.id] ?? ""}
                      onChange={(e) => setIgToken((t) => ({ ...t, [ch.id]: e.target.value }))}
                      placeholder={acc ? "Yeni belirteç (değiştirmek için)" : "Instagram erişim belirteci (IGAA…)"}
                    />
                    <Button size="sm" loading={busy === `ig-${ch.id}`} disabled={(igToken[ch.id] ?? "").length < 20} onClick={() => void connectIg(ch.id)}>
                      <Link2 className="h-3.5 w-3.5" /> Bağla
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card className="mb-5">
        <CardHeader>
          <CardTitle className="text-[15px]">Facebook ile bağlan (Reels müziği için)</CardTitle>
          <CardDescription>
            Instagram&apos;ın lisanslı müziğini Reels&apos;e eklemek (Instagram Audio API) yalnız <b>Facebook ile giriş</b> bağlantısında çalışır. Yukarıdaki Instagram bağlantısı
            bozulmaz; müziksiz Reels onunla gider. Hesap <b>İşletme ya da İçerik üreticisi</b> olmalı ve bir <b>Facebook sayfasına bağlı</b> olmalı.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-[12.5px] leading-relaxed">
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>
              <Ext href="https://developers.facebook.com/apps/">Meta for Developers › Uygulamalarım</Ext> › kullanım durumu <b>Instagram içeriğini yönet</b> ve{" "}
              <b>Facebook Login</b> (ürün: <b>Facebook Login for Business</b> değil, klasik <b>Facebook Login</b>).
            </li>
            <li>
              Facebook Login › Ayarlar › <b>Geçerli OAuth Yönlendirme URI&apos;leri</b> alanına tam şunu ekleyin:
              <code className="ml-1 rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px]">{status?.facebook?.redirectUri || "http://localhost:3333/api/social/facebook/callback"}</code>
            </li>
            <li>
              İzinler: <code>instagram_basic</code>, <code>instagram_content_publish</code>, <code>pages_show_list</code>, <code>pages_read_engagement</code>. Uygulama
              geliştirme modunda kalabilir; Facebook hesabınız uygulamada <b>Yönetici/Geliştirici</b> olmalı. Sayfaya Business Manager rolüyle
              erişiyorsanız aşağıdaki kutuyu işaretleyin (<code>business_management</code>).
            </li>
            <li>
              Uygulama ayarları › Temel: <b>App ID</b> ve <b>App Secret</b>&apos;ı aşağıya yapıştırıp kaydedin, sonra kanal için <b>Facebook ile bağlan</b>.
            </li>
          </ol>
          <div className="grid gap-3 pt-1 sm:grid-cols-2">
            <div>
              <Label>App ID</Label>
              <Input value={fbAppId} onChange={(e) => setFbAppId(e.target.value)} placeholder={status?.facebook?.appId || "1234567890123456"} />
            </div>
            <div>
              <Label>App Secret</Label>
              <Input type="password" value={fbSecret} onChange={(e) => setFbSecret(e.target.value)} placeholder="••••••" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" loading={busy === "fb-app"} disabled={!fbAppId || fbSecret.length < 16} onClick={() => void saveFb()}>
              Kaydet
            </Button>
            {status?.facebook?.configured ? <span className="text-[11.5px] text-success">Uygulama kayıtlı</span> : null}
            <label className="inline-flex items-center gap-1.5 text-[11.5px] text-muted">
              <input type="checkbox" checked={fbBusiness} onChange={(e) => setFbBusiness(e.target.checked)} /> Business Manager rolüyle (business_management iste)
            </label>
          </div>
          <div className="space-y-2 pt-1">
            {kanallar.map((ch) => {
              const acc = fbOf(ch.id);
              return (
                <div key={ch.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-surface px-3 py-2.5">
                  <div className="text-[13px]">
                    <div className="font-medium">{ch.name}</div>
                    <div className="text-[11.5px] text-muted">
                      {acc ? (
                        <span className="inline-flex items-center gap-1 text-success">
                          <CheckCircle2 className="h-3.5 w-3.5" /> @{acc.username || "bağlı"}
                          {acc.pageName ? <span className="text-muted"> · sayfa: {acc.pageName}</span> : null}
                          {acc.expiresAt ? <span className="text-muted"> · belirteç {gun(acc.expiresAt)} gün</span> : null}
                        </span>
                      ) : (
                        "Bağlı değil"
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {acc && (
                      <Button size="sm" variant="outline" loading={busy === `test-facebook-${ch.id}`} onClick={() => void test("facebook", ch.id)}>
                        <RefreshCw className="h-3.5 w-3.5" /> Dene
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant={acc ? "outline" : "default"}
                      disabled={!status?.facebook?.configured}
                      onClick={() => (window.location.href = `/api/social/facebook/auth?kanal=${encodeURIComponent(ch.id)}${fbBusiness ? "&business=1" : ""}`)}
                    >
                      <Link2 className="h-3.5 w-3.5" /> {acc ? "Yeniden bağla" : "Facebook ile bağlan"}
                    </Button>
                    {acc && (
                      <Button size="sm" variant="ghost" onClick={() => void disconnect("facebook", ch.id)}>
                        <Unplug className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-[11.5px] text-muted">
            Bu sayfayı <code>http://localhost:3333</code> adresinden açın. Müzik arama: <code>GET /api/social/instagram/audio?channelId=…&amp;q=…</code> (q boşsa trend);
            Reels&apos;e eklemek için <code>POST /api/social/instagram/publish</code> gövdesine <code>type:&quot;reel&quot;</code> + <code>audioId</code>.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-[15px]">TikTok</CardTitle>
          <CardDescription>
            Kendi TikTok geliştirici uygulamanız gerekir (ücretsiz). Denetimden geçmemiş uygulama videoyu <b>yalnız taslak</b> ya da{" "}
            <b>yalnız ben</b> olarak gönderebilir; herkese açık doğrudan paylaşım için TikTok&apos;un uygulama denetimi gerekir (birkaç gün).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-[12.5px] leading-relaxed">
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>
              <Ext href="https://developers.tiktok.com/apps">TikTok for Developers › Manage apps</Ext> › <b>Connect an app</b> (kişisel hesap yeterli).
            </li>
            <li>
              <b>Products</b>: <b>Login Kit</b> ve <b>Content Posting API</b> ekleyin (Content Posting&apos;de <b>Direct Post</b>&apos;u açın). Scopes:{" "}
              <code>user.info.basic</code>, <code>video.upload</code>, <code>video.publish</code>.
            </li>
            <li>
              Login Kit › <b>Redirect URI</b> (Desktop) olarak tam şunu ekleyin:
              <code className="ml-1 rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px]">{status?.tiktok.redirectUri || "http://localhost:3333/api/social/tiktok/callback"}</code>
            </li>
            <li>
              Denetim beklemeden denemek için <b>Sandbox</b> açıp kendi TikTok hesabınızı <b>Target users</b>&apos;a ekleyin. <b>Client key</b> ve{" "}
              <b>Client secret</b>&apos;ı aşağıya yapıştırın.
            </li>
          </ol>
          <div className="grid gap-3 pt-1 sm:grid-cols-2">
            <div>
              <Label>Client key</Label>
              <Input value={clientKey} onChange={(e) => setClientKey(e.target.value)} placeholder={status?.tiktok.clientKey || "aw…"} />
            </div>
            <div>
              <Label>Client secret</Label>
              <Input type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} placeholder="••••••" />
            </div>
          </div>
          <div>
            <Button size="sm" loading={busy === "tt-client"} disabled={!clientKey || !clientSecret} onClick={() => void saveClient()}>
              Kaydet
            </Button>
            {status?.tiktok.configured ? <span className="ml-2 text-[11.5px] text-success">Uygulama kayıtlı</span> : null}
          </div>
          <div className="space-y-2 pt-1">
            {kanallar.map((ch) => {
              const acc = ttOf(ch.id);
              return (
                <div key={ch.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-surface px-3 py-2.5">
                  <div className="text-[13px]">
                    <div className="font-medium">{ch.name}</div>
                    <div className="text-[11.5px] text-muted">
                      {acc ? (
                        <span className="inline-flex items-center gap-1 text-success">
                          <CheckCircle2 className="h-3.5 w-3.5" /> {acc.username || "bağlı"}
                          {acc.scope && !acc.scope.includes("video.publish") ? <span className="text-muted"> · yalnız taslak izni</span> : null}
                        </span>
                      ) : (
                        "Bağlı değil"
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {acc && (
                      <Button size="sm" variant="outline" loading={busy === `test-tiktok-${ch.id}`} onClick={() => void test("tiktok", ch.id)}>
                        <RefreshCw className="h-3.5 w-3.5" /> Dene
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant={acc ? "outline" : "default"}
                      disabled={!status?.tiktok.configured}
                      onClick={() => (window.location.href = `/api/social/tiktok/auth?kanal=${encodeURIComponent(ch.id)}`)}
                    >
                      <Link2 className="h-3.5 w-3.5" /> {acc ? "Yeniden bağla" : "Bağla"}
                    </Button>
                    {acc && (
                      <Button size="sm" variant="ghost" onClick={() => void disconnect("tiktok", ch.id)}>
                        <Unplug className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-[11.5px] text-muted">
            Bu sayfayı <code>http://localhost:3333</code> adresinden açın (TikTok dönüşü localhost&apos;a gelir). TikTok giriş ekranında kanalın hesabını seçin.
          </p>
        </CardContent>
      </Card>

      <RemotePosterCard />
    </div>
  );
}

function gun(expiresAt: number): number {
  return Math.max(0, Math.round((expiresAt - Date.now()) / 86_400_000));
}

function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className="text-primary-strong underline" href={href} target="_blank" rel="noopener noreferrer">
      {children} <ExternalLink className="inline h-3 w-3" />
    </a>
  );
}
