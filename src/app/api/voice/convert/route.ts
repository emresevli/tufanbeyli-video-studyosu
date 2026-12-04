import { errorResponse } from "@/server/lib/api";
import { convertWithSeedVc } from "@/server/services/voice-lab";

export const runtime = "nodejs";
export const maxDuration = 900;

/**
 * Ses duzeltme (Seed-VC). Form: source (dosya: dogru telaffuzlu kayit), target (referans adi: senin sesin),
 * settings (JSON: vcSteps, vcSimilarityCfg ...). Yanit: audio/wav, X-Seconds.
 */
export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const source = form.get("source");
    if (!(source instanceof File)) throw new Error("Kaynak ses gerekli (form alani: source)");
    let settings: Record<string, unknown> = {};
    try {
      settings = JSON.parse(String(form.get("settings") || "{}")) as Record<string, unknown>;
    } catch {
      settings = {};
    }
    const { wav, seconds } = await convertWithSeedVc({
      source: Buffer.from(await source.arrayBuffer()),
      target: String(form.get("target") || ""),
      settings,
    });
    return new Response(new Uint8Array(wav), {
      headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store", "X-Seconds": seconds.toFixed(2) },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
