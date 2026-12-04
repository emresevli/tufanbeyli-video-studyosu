import fs from "node:fs";
import { facebookAccess, socialAccessToken } from "@/server/services/social";
import { withPublicFile } from "@/server/services/public-tunnel";
import {
  FACEBOOK_API_VERSION,
  FACEBOOK_GRAPH,
  buildAudioSearchUrl,
  buildReelContainerParams,
  explainFacebookError,
  parseAudioList,
  type InstagramAudioItem,
  type InstagramAudioType,
  INSTAGRAM_API_VERSION,
  INSTAGRAM_GRAPH,
  TIKTOK_POST,
  explainInstagramError,
  explainTiktokPostError,
  pickTiktokPrivacy,
  tiktokChunkPlan,
} from "@/lib/social-links";

/**
 * Instagram Reels ve TikTok yüklemesi (23.10.2026). Belirteç `socialAccessToken` (kanal başına, gerekirse yenilenir).
 * Instagram: Instagram API with Instagram Login, video_url (geçici Cloudflare tüneli, public-tunnel.ts) → işlenmeyi bekle → media_publish.
 * TikTok: Content Posting API; video.publish izni varsa doğrudan paylaşım (denetimsiz uygulamada yalnız "Yalnız ben"),
 * yoksa taslak (kullanıcının TikTok gelen kutusuna; uygulamadan bitirilir). Dosya parça parça PUT ile gider.
 */

const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Progress = (sent: number, total: number) => void;

// ---------------------------------------------------------------- Instagram

async function igJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  // 24.10.2026: Court Lore'un ilk Reels'i "fetch failed" ile düştü → bağlantı kopmasında yeniden dene
  const res = await agFetch("Instagram", url, init ?? {});
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !body || body.error) throw new Error(explainInstagramError(body, res.status));
  return body;
}

export interface InstagramReelResult {
  mediaId: string;
  url: string | null;
}

/**
 * Instagram Audio API (27.10.2026): müzik/orijinal ses ara ya da trend listesi (query boş). Yalnız Facebook ile bağlı kanalda çalışır.
 * https://developers.facebook.com/documentation/instagram-platform/content-publishing/audio-api
 */
export async function searchInstagramAudio(channelId: string, opts: { q?: string; trending?: boolean; type?: InstagramAudioType } = {}): Promise<InstagramAudioItem[]> {
  const fb = await facebookAccess(channelId);
  if (!fb) throw new Error("Müzik için kanalın Instagram hesabı Facebook ile bağlı olmalı (Sistem › Instagram · TikTok › Facebook ile bağlan)");
  const res = await agFetch("Instagram müzik araması", buildAudioSearchUrl({ igUserId: fb.igUserId, token: fb.token, type: opts.type, query: opts.q, trending: opts.trending }), { headers: { Accept: "application/json" } });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !body || body.error) throw new Error(explainFacebookError(body, res.status));
  return parseAudioList(body);
}

/**
 * Reel'i yükleyip paylaşır (akışta da görünür). Bitene kadar bekler (~1-3 dk).
 * `audioId` verilirse (Instagram müziği) Facebook ile giriş bağlantısı şart: graph.facebook.com üzerinden `audio_configuration` ile kap açılır.
 * Yoksa mevcut Instagram Login yolu (müziksiz).
 */
export async function uploadInstagramReel(input: {
  accountKey: string;
  filePath: string;
  caption: string;
  audioId?: string;
  audioVolume?: number;
  videoVolume?: number;
  /** 16.11: deneme Reels'i (trial_params, SS_PERFORMANCE) */
  trial?: boolean;
  onProgress?: Progress;
}): Promise<InstagramReelResult> {
  let t: { token: string; accountId: string };
  let api: string;
  // Facebook bağlantısı yoksa audioId yok sayılır: mevcut Instagram Login yolu, videonun kendi sesiyle (Emre kararı 27.10.2026)
  const fb = input.audioId ? await facebookAccess(input.accountKey) : null;
  if (!fb) input = { ...input, audioId: undefined };
  if (fb) {
    t = { token: fb.token, accountId: fb.igUserId };
    api = `${FACEBOOK_GRAPH}/${FACEBOOK_API_VERSION}`;
  } else {
    const ig = await socialAccessToken("instagram", input.accountKey);
    if (!ig) throw new Error("Bu kanalın Instagram hesabı bağlı değil (Sistem › Instagram · TikTok)");
    t = ig;
    api = `${INSTAGRAM_GRAPH}/${INSTAGRAM_API_VERSION}`;
  }
  const size = fs.statSync(input.filePath).size;
  input.onProgress?.(0, size);
  // "Instagram girişi" API'si dosya yüklemeyi (upload_type=resumable) kabul etmiyor, yalnız video_url (23.10.2026 denendi):
  // video geçici Cloudflare tünelinden sunulur, Instagram çekip işleyene kadar açık kalır
  const id = await withPublicFile(input.filePath, async (videoUrl) => {
    const kap = (trial: boolean | undefined) =>
      igJson(`${api}/${t.accountId}/media`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(
          buildReelContainerParams({
            videoUrl,
            caption: input.caption,
            token: t.token,
            audio: input.audioId ? { audioId: input.audioId, audioVolume: input.audioVolume, videoVolume: input.videoVolume } : undefined,
            trial,
          }),
        ).toString(),
      });
    // 16.11 (B3): bu hesabın API izni deneme Reels'ine (trial_params) "İzin eksik" diyor; hikâye/normal Reels geçiyor.
    // Deneme reddedilirse yükleme ölmesin → aynı video normal Reels olarak paylaşılır.
    let container: Record<string, unknown>;
    try {
      container = await kap(input.trial);
    } catch (e) {
      if (!input.trial) throw e;
      container = await kap(false);
    }
    const cid = String(container.id ?? "");
    if (!cid) throw new Error("Instagram yükleme kabı oluşturulamadı");
    // Instagram videoyu çekip işler: FINISHED olana kadar 5 sn arayla (en çok 10 dk)
    for (let i = 0; ; i++) {
      const st = await igJson(`${api}/${cid}?fields=status_code,status&access_token=${encodeURIComponent(t.token)}`);
      if (st.status_code === "FINISHED") return cid;
      if (st.status_code === "ERROR" || st.status_code === "EXPIRED") throw new Error(`Instagram videoyu işleyemedi: ${String(st.status ?? st.status_code)}`);
      if (i > 120) throw new Error("Instagram işleme 10 dakikada bitmedi; sonra Instagram'da kontrol edin");
      // Instagram dosyayı çekmeye başlayınca ilerleme "yarı yolda" gösterilir
      if (i === 1) input.onProgress?.(Math.round(size / 2), size);
      await bekle(5000);
    }
  });
  input.onProgress?.(size, size);
  const pub = await igJson(`${api}/${t.accountId}/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ creation_id: id, access_token: t.token }).toString(),
  });
  const mediaId = String(pub.id ?? "");
  let url: string | null = null;
  try {
    const m = await igJson(`${api}/${mediaId}?fields=permalink&access_token=${encodeURIComponent(t.token)}`);
    url = typeof m.permalink === "string" ? m.permalink : null;
  } catch {
    /* link sonradan da bulunur */
  }
  return { mediaId, url };
}

/**
 * Instagram hikâyesi (24.10.2026): JPEG (image_url) ya da ≤60 sn MP4 (video_url), geçici tünelden; çıkartma/bağlantı API'de yok.
 * Hikâyenin kalıcı bağlantısı olmadığı için yalnız medya kimliği döner.
 */
export async function uploadInstagramStory(input: { accountKey: string; filePath: string }): Promise<{ mediaId: string }> {
  const t = await socialAccessToken("instagram", input.accountKey);
  if (!t) throw new Error("Bu kanalın Instagram hesabı bağlı değil (Sistem › Instagram · TikTok)");
  const api = `${INSTAGRAM_GRAPH}/${INSTAGRAM_API_VERSION}`;
  const resim = /\.jpe?g$/i.test(input.filePath);
  const id = await withPublicFile(input.filePath, async (url) => {
    const c = await igJson(`${api}/${t.accountId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ media_type: "STORIES", [resim ? "image_url" : "video_url"]: url, access_token: t.token }).toString(),
    });
    const cid = String(c.id ?? "");
    if (!cid) throw new Error("Instagram hikâye kabı oluşturulamadı");
    for (let i = 0; ; i++) {
      const st = await igJson(`${api}/${cid}?fields=status_code,status&access_token=${encodeURIComponent(t.token)}`);
      if (st.status_code === "FINISHED") return cid;
      if (st.status_code === "ERROR" || st.status_code === "EXPIRED") throw new Error(`Instagram hikâyeyi işleyemedi: ${String(st.status ?? st.status_code)}`);
      if (i > 120) throw new Error("Instagram hikâye işlemesi 10 dakikada bitmedi");
      await bekle(resim ? 2000 : 5000);
    }
  });
  const pub = await igJson(`${api}/${t.accountId}/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ creation_id: id, access_token: t.token }).toString(),
  });
  return { mediaId: String(pub.id ?? "") };
}

/**
 * Instagram feed gönderisi (27.10.2026): tek JPEG resim (media_type yok), geçici tünelden image_url + caption.
 * Instagram feed yalnız JPEG kabul eder.
 */
export async function uploadInstagramImage(input: { accountKey: string; filePath: string; caption?: string; altText?: string }): Promise<{ mediaId: string; permalink?: string }> {
  if (!/\.jpe?g$/i.test(input.filePath)) throw new Error("Instagram feed gönderisi için yalnız JPEG kabul edilir");
  const t = await socialAccessToken("instagram", input.accountKey);
  if (!t) throw new Error("Bu kanalın Instagram hesabı bağlı değil (Sistem › Instagram · TikTok)");
  const api = `${INSTAGRAM_GRAPH}/${INSTAGRAM_API_VERSION}`;
  const id = await withPublicFile(input.filePath, async (url) => {
    const c = await igJson(`${api}/${t.accountId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      // alt_text (Mart 2025, yalnız resim gönderisi): erişilebilirlik + Instagram araması
      body: new URLSearchParams({ image_url: url, caption: input.caption ?? "", ...(input.altText ? { alt_text: input.altText.slice(0, 1000) } : {}), access_token: t.token }).toString(),
    });
    const cid = String(c.id ?? "");
    if (!cid) throw new Error("Instagram gönderi kabı oluşturulamadı");
    for (let i = 0; ; i++) {
      const st = await igJson(`${api}/${cid}?fields=status_code,status&access_token=${encodeURIComponent(t.token)}`);
      if (st.status_code === "FINISHED") return cid;
      if (st.status_code === "ERROR" || st.status_code === "EXPIRED") throw new Error(`Instagram resmi işleyemedi: ${String(st.status ?? st.status_code)}`);
      if (i > 120) throw new Error("Instagram resim işlemesi 10 dakikada bitmedi");
      await bekle(2000);
    }
  });
  const pub = await igJson(`${api}/${t.accountId}/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ creation_id: id, access_token: t.token }).toString(),
  });
  const mediaId = String(pub.id ?? "");
  let permalink: string | undefined;
  try {
    const m = await igJson(`${api}/${mediaId}?fields=permalink&access_token=${encodeURIComponent(t.token)}`);
    if (typeof m.permalink === "string") permalink = m.permalink;
  } catch {
    /* bağlantı sonradan da bulunur */
  }
  return { mediaId, permalink };
}

// ---------------------------------------------------------------- TikTok

/**
 * Ağ kopmasına dayanıklı fetch (24.10.2026: panelde TikTok iki kez "fetch failed" verdi, elle aynı istek geçti): bağlantı hatasında
 * 3 kez (2, 5, 10 sn) yeniden dener; sonunda hangi adımda ve hangi sebeple (cause) koptuğunu yazan hata atar.
 */
async function agFetch(adim: string, url: string, init: RequestInit): Promise<Response> {
  let son: unknown;
  for (const bekleme of [0, 2000, 5000, 10000]) {
    if (bekleme) await bekle(bekleme);
    try {
      return await fetch(url, init);
    } catch (e) {
      son = e;
    }
  }
  const c = (son as { cause?: { code?: string; message?: string } })?.cause;
  throw new Error(`${adim}: bağlantı koptu (${c?.code ?? ""} ${c?.message ?? (son as Error)?.message ?? ""}`.trim() + ")");
}

async function ttPost(token: string, pathName: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await agFetch(`TikTok ${pathName}`, `${TIKTOK_POST}${pathName}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { data?: Record<string, unknown>; error?: { code?: string; message?: string } };
  const code = json.error?.code ?? (res.ok ? "ok" : `http_${res.status}`);
  if (code !== "ok") {
    const e = new Error(explainTiktokPostError(code, json.error?.message)) as Error & { code?: string };
    e.code = code;
    throw e;
  }
  return json.data ?? {};
}

export interface TiktokUploadResult {
  publishId: string;
  /** direct: profile paylaşıldı · draft: TikTok gelen kutusuna taslak gitti */
  mode: "direct" | "draft";
  privacy: string | null;
  status: string;
}

/** TikTok'a gönderir. video.publish izni yoksa taslak. Durumu en çok 3 dk izler (işleme sürerse "PROCESSING_*" döner). */
export async function uploadTiktokVideo(input: { accountKey: string; filePath: string; caption: string; onProgress?: Progress }): Promise<TiktokUploadResult> {
  const t = await socialAccessToken("tiktok", input.accountKey);
  if (!t) throw new Error("Bu kanalın TikTok hesabı bağlı değil (Sistem › Instagram · TikTok)");
  const size = fs.statSync(input.filePath).size;
  const plan = tiktokChunkPlan(size);
  const source_info = { source: "FILE_UPLOAD", video_size: size, chunk_size: plan.chunkSize, total_chunk_count: plan.count };
  const direct = t.scope.includes("video.publish");
  let mode: TiktokUploadResult["mode"] = direct ? "direct" : "draft";
  let privacy: string | null = null;
  let init: Record<string, unknown>;
  const draft = () => ttPost(t.token, "/inbox/video/init/", { source_info });
  if (direct) {
    const info = await ttPost(t.token, "/creator_info/query/", {});
    privacy = pickTiktokPrivacy(info.privacy_level_options as string[] | undefined);
    const post = (level: string) =>
      ttPost(t.token, "/video/init/", {
        post_info: { title: input.caption, privacy_level: level, disable_duet: false, disable_comment: false, disable_stitch: false, video_cover_timestamp_ms: 1000 },
        source_info,
      });
    try {
      init = await post(privacy);
    } catch (err) {
      // Denetimsiz uygulama yalnız GİZLİ hesaba doğrudan paylaşabilir (23.10.2026 Kırılma Anı'nda görüldü; "Yalnız ben" yetmiyor):
      // açık hesapta taslak olarak TikTok gelen kutusuna gönder, Emre uygulamadan paylaşır
      if ((err as { code?: string }).code !== "unaudited_client_can_only_post_to_private_accounts") throw err;
      init = await draft();
      mode = "draft";
      privacy = null;
    }
  } else {
    init = await draft();
    mode = "draft";
  }
  const publishId = String(init.publish_id ?? "");
  const uploadUrl = String(init.upload_url ?? "");
  if (!publishId || !uploadUrl) throw new Error("TikTok yükleme adresi vermedi");
  const fd = fs.openSync(input.filePath, "r");
  try {
    for (const [start, end] of plan.ranges) {
      const buf = Buffer.alloc(end - start + 1);
      fs.readSync(fd, buf, 0, buf.length, start);
      const res = await agFetch("TikTok video yükleme", uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "video/mp4", "Content-Length": String(buf.length), "Content-Range": `bytes ${start}-${end}/${size}` },
        body: buf,
      });
      if (!res.ok && res.status !== 206) throw new Error(`TikTok parça yüklemesi reddedildi (${res.status})`);
      input.onProgress?.(end + 1, size);
    }
  } finally {
    fs.closeSync(fd);
  }
  let status = "PROCESSING_UPLOAD";
  for (let i = 0; i < 36; i++) {
    await bekle(5000);
    const st = await ttPost(t.token, "/status/fetch/", { publish_id: publishId });
    status = String(st.status ?? status);
    if (status === "FAILED") throw new Error(explainTiktokPostError(String(st.fail_reason ?? "failed")));
    if (status === "PUBLISH_COMPLETE" || status === "SEND_TO_USER_INBOX") break;
  }
  return { publishId, mode, privacy, status };
}
