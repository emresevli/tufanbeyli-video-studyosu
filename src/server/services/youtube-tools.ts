import fs from "node:fs";
import path from "node:path";
import { youtubeRequest } from "@/server/services/youtube";

/**
 * YouTube bakim araclari (24.10.2026, Emre: "onerileri gerceklestir"): kanalin videolari/oynatma listeleri, eski videoyu
 * yeniden paketleme (baslik/aciklama/etiket), videoyu oynatma listesine ekleme. Hesap anahtari = panel kanal kimligi.
 * API'de OLMAYANLAR (Studio'dan elle): yorumu sabitleme, Shorts "ilgili video" baglantisi, bitis ekrani, kapak A/B testi.
 */

type Snippet = { title?: string; description?: string; tags?: string[]; categoryId?: string; defaultLanguage?: string; defaultAudioLanguage?: string; [k: string]: unknown };

export async function listChannelVideos(accountKey: string, max = 50) {
  const ch = await youtubeRequest<{ items?: Array<{ contentDetails?: { relatedPlaylists?: { uploads?: string } } }> }>(
    accountKey,
    "https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true"
  );
  const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) return [];
  const pl = await youtubeRequest<{ items?: Array<{ contentDetails?: { videoId?: string } }> }>(
    accountKey,
    `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=${Math.min(max, 50)}&playlistId=${encodeURIComponent(uploads)}`
  );
  const ids = (pl.items ?? []).map((i) => i.contentDetails?.videoId).filter(Boolean) as string[];
  if (!ids.length) return [];
  const v = await youtubeRequest<{ items?: Array<{ id: string; snippet?: Snippet & { publishedAt?: string }; status?: { privacyStatus?: string; publishAt?: string }; contentDetails?: { duration?: string }; statistics?: { viewCount?: string } }> }>(
    accountKey,
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,status,contentDetails,statistics&id=${ids.join(",")}`
  );
  return (v.items ?? []).map((x) => ({
    id: x.id,
    title: x.snippet?.title ?? "",
    publishedAt: x.snippet?.publishedAt ?? null,
    privacy: x.status?.privacyStatus ?? null,
    publishAt: x.status?.publishAt ?? null,
    duration: x.contentDetails?.duration ?? null,
    views: Number(x.statistics?.viewCount ?? 0),
  }));
}

export async function listChannelPlaylists(accountKey: string) {
  const r = await youtubeRequest<{ items?: Array<{ id: string; snippet?: { title?: string }; contentDetails?: { itemCount?: number } }> }>(
    accountKey,
    "https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=50"
  );
  return (r.items ?? []).map((p) => ({ id: p.id, title: p.snippet?.title ?? "", count: p.contentDetails?.itemCount ?? 0 }));
}

/** Basligi/aciklamayi/etiketleri gunceller; snippet once okunup birlestirilir (gonderilmeyen alanlar silinmesin). */
export async function updateVideoSnippet(accountKey: string, videoId: string, patch: { title?: string; description?: string; tags?: string[] }) {
  const cur = await youtubeRequest<{ items?: Array<{ snippet?: Snippet }> }>(accountKey, `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(videoId)}`);
  const sn = cur.items?.[0]?.snippet;
  if (!sn) throw new Error(`Video bulunamadı: ${videoId}`);
  const { thumbnails: _t, localized: _l, channelId: _c, channelTitle: _ct, publishedAt: _p, liveBroadcastContent: _lb, ...keep } = sn as Snippet & Record<string, unknown>;
  void _t; void _l; void _c; void _ct; void _p; void _lb;
  const next = { ...keep, ...(patch.title ? { title: patch.title.slice(0, 100) } : {}), ...(patch.description != null ? { description: patch.description.slice(0, 5000) } : {}), ...(patch.tags ? { tags: patch.tags } : {}) };
  await youtubeRequest(accountKey, "https://www.googleapis.com/youtube/v3/videos?part=snippet", { method: "PUT", json: { id: videoId, snippet: next } });
  return { id: videoId, title: next.title };
}

/** Videoyu listeye ekler (zaten varsa eklemez). */
export async function addVideoToPlaylist(accountKey: string, playlistId: string, videoId: string): Promise<"added" | "exists"> {
  const has = await youtubeRequest<{ items?: unknown[] }>(
    accountKey,
    `https://www.googleapis.com/youtube/v3/playlistItems?part=id&playlistId=${encodeURIComponent(playlistId)}&videoId=${encodeURIComponent(videoId)}`
  );
  if (has.items?.length) return "exists";
  await youtubeRequest(accountKey, "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
    method: "POST",
    json: { snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } } },
  });
  return "added";
}

/** Videoyu listeden cikarir (24.10.2026: Court Lore'un eski Turkce/mac goruntulu videolari yeni Ingilizce listelere yanlislikla eklenmisti). */
export async function removeVideoFromPlaylist(accountKey: string, playlistId: string, videoId: string): Promise<number> {
  const has = await youtubeRequest<{ items?: Array<{ id: string }> }>(
    accountKey,
    `https://www.googleapis.com/youtube/v3/playlistItems?part=id&playlistId=${encodeURIComponent(playlistId)}&videoId=${encodeURIComponent(videoId)}`
  );
  for (const it of has.items ?? []) await youtubeRequest(accountKey, `https://www.googleapis.com/youtube/v3/playlistItems?id=${encodeURIComponent(it.id)}`, { method: "DELETE" });
  return has.items?.length ?? 0;
}

/**
 * Otomatik liste: data/kanallar/<kanal>/oynatma-listeleri.json ({"main": "Legends of the Court", "weekly": "This Week in Tennis",
 * "shorts": "Court Lore Shorts"}) adlariyla, gercek liste kimligi API'den ada gore bulunur. Hata yutulur (yukleme bozulmasin).
 */
export async function autoAddToPlaylist(channelId: string, kind: "main" | "shorts" | "weekly", videoId: string): Promise<string | null> {
  try {
    // Ayri dosya: youtube-ayarlari.json panel tarafindan yeniden yazilirken bilinmeyen alanlar kaybolabiliyor
    const file = path.join(process.cwd(), "data", "kanallar", channelId, "oynatma-listeleri.json");
    const cfg = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")) as Record<string, string>;
    const title = cfg[kind] ?? (kind === "weekly" ? cfg.main : undefined);
    if (!title) return null;
    const lists = await listChannelPlaylists(channelId);
    const pl = lists.find((p) => p.title.trim().toLowerCase() === title.trim().toLowerCase());
    if (!pl) return null;
    await addVideoToPlaylist(channelId, pl.id, videoId);
    return pl.title;
  } catch {
    return null;
  }
}
