import { socialAccessToken, socialStatus, testSocial } from "@/server/services/social";
import { notify } from "@/server/services/notifications";
import { INSTAGRAM_API_VERSION, INSTAGRAM_GRAPH, type SocialPlatform } from "@/lib/social-links";

/**
 * Gönderim güvenliği (24.10.2026, optimizasyon 2-5-6; örnek: Postiz/Temporal, SQLite kuyrukları — "en az bir kez dene, iki kez paylaşma"):
 * - `instagramPublishedSince`: yarıda kalan (panel çöktü/kapandı) gönderim yeniden denenmeden önce Instagram'a sorulur, yayınlandıysa
 *   tekrar paylaşılmaz.
 * - `instagramQuotaLeft`: Instagram'ın 24 saatlik API paylaşım sınırı (50, Reels + hikâye) dolmadan önce bekletir.
 * - `checkSocialHealth`: bağlantılar günde birkaç kez denenir; bozuksa "yeniden bağla" bildirimi (24 saatte bir).
 */

const api = `${INSTAGRAM_GRAPH}/${INSTAGRAM_API_VERSION}`;

async function igGet(url: string): Promise<Record<string, unknown> | null> {
  try {
    const r = await fetch(url);
    return r.ok ? ((await r.json()) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** since'ten sonra yayınlanmış Reels (kind reel) ya da hikâye (kind story) var mı. Sorulamazsa null (bilinmiyor). */
export async function instagramPublishedSince(accountKey: string, kind: "reel" | "story", since: number): Promise<boolean | null> {
  const t = await socialAccessToken("instagram", accountKey).catch(() => null);
  if (!t) return null;
  const yol = kind === "story" ? "stories" : "media";
  const j = await igGet(`${api}/${t.accountId}/${yol}?fields=id,timestamp&limit=10&access_token=${encodeURIComponent(t.token)}`);
  if (!j || !Array.isArray(j.data)) return null;
  return (j.data as Array<{ timestamp?: string }>).some((m) => m.timestamp && Date.parse(m.timestamp) >= since);
}

/** Kalan API paylaşım hakkı (24 saat). Sorulamazsa null. */
export async function instagramQuotaLeft(accountKey: string): Promise<number | null> {
  const t = await socialAccessToken("instagram", accountKey).catch(() => null);
  if (!t) return null;
  const j = await igGet(`${api}/${t.accountId}/content_publishing_limit?fields=quota_usage,config&access_token=${encodeURIComponent(t.token)}`);
  const d = (j?.data as Array<{ quota_usage?: number; config?: { quota_total?: number } }> | undefined)?.[0];
  if (!d || typeof d.quota_usage !== "number") return null;
  return (d.config?.quota_total ?? 50) - d.quota_usage;
}

const sonUyari = new Map<string, number>();

/** Bağlı hesapları dener (belirteç gerekirse yenilenir); bozuksa 24 saatte bir bildirim. */
export async function checkSocialHealth(): Promise<void> {
  const st = socialStatus();
  const hesaplar: Array<[SocialPlatform, string]> = [
    ...st.instagram.accounts.map((a) => ["instagram", a.key] as [SocialPlatform, string]),
    ...st.tiktok.accounts.map((a) => ["tiktok", a.key] as [SocialPlatform, string]),
  ];
  for (const [platform, key] of hesaplar) {
    try {
      await testSocial(platform, key);
    } catch (err) {
      const k = `${platform}:${key}`;
      if (Date.now() - (sonUyari.get(k) ?? 0) < 24 * 3600_000) continue;
      sonUyari.set(k, Date.now());
      notify({
        platform,
        level: "error",
        title: `${platform === "instagram" ? "Instagram" : "TikTok"} bağlantısı çalışmıyor — yeniden bağla`,
        detail: `${err instanceof Error ? err.message : err} · Planlı gönderimler bu hesapta takılır.`,
        actions: [{ label: "Bağlantı sayfası", href: "/settings/sosyal" }],
      });
    }
  }
}
