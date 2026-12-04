import { errorResponse } from "@/server/lib/api";
import { readReferenceVoice } from "@/server/services/voice-lab";

export const runtime = "nodejs";

/** Referans sesi dinlemek icin: ?id=emre-anlatim */
export async function GET(request: Request) {
  try {
    const { buffer, contentType } = readReferenceVoice(new URL(request.url).searchParams.get("id") || "");
    return new Response(new Uint8Array(buffer), {
      headers: { "Content-Type": contentType, "Cache-Control": "no-store", "Content-Length": String(buffer.length) },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
