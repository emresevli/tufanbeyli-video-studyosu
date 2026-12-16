import { HttpError, handle } from "@/server/lib/api";
import { sniffError } from "@/server/lib/file-sniff";
import { isLoopbackHttpUrl } from "@/server/lib/safe-config";
import { listVoiceStudio } from "@/server/services/voicestudio";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Referans ses yukle (Chatterbox sunucusu: POST <url>/profiles/upload?name=...).
 * form: file (wav/mp3/flac), name (profil adi), url (yerel ses sunucusu)
 */
export async function POST(request: Request) {
  return handle(async () => {
    const form = await request.formData();
    const url = String(form.get("url") || "").replace(/\/+$/, "");
    const name = String(form.get("name") || "").trim();
    const file = form.get("file");
    if (!isLoopbackHttpUrl(url)) throw new HttpError(400, "Ses sunucusu bu bilgisayarda olmalı");
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) throw new HttpError(400, "Ad yalnız harf, rakam, tire (ör. anlatim-sesim)");
    if (!(file instanceof File)) throw new HttpError(400, "Dosya gerekli");
    if (file.size > 60 * 1024 * 1024) throw new HttpError(400, "Dosya 60 MB'tan büyük olamaz");
    const buffer = Buffer.from(await file.arrayBuffer());
    const bad = sniffError(buffer, ["audio"], file.name);
    if (bad) throw new HttpError(400, bad);
    const res = await fetch(`${url}/profiles/upload?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: buffer,
    }).catch(() => null);
    if (!res) throw new HttpError(502, "Ses sunucusuna ulaşılamadı (chatterbox-sunucu.bat açık mı?)");
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new HttpError(400, body.error || `Ses sunucusu yüklemeyi reddetti (${res.status})`);
    }
    return listVoiceStudio(url);
  });
}
