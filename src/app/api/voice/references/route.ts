import { handle } from "@/server/lib/api";
import { deleteReferenceVoice, listReferenceVoices, saveReferenceVoice } from "@/server/services/voice-lab";

export const runtime = "nodejs";

/** Referans sesler (Chatterbox sesler/ klasoru; Seed-VC de bunlari kullanir). */
export async function GET() {
  return handle(async () => ({ voices: await listReferenceVoices() }));
}

/** Form: file (wav/mp3/flac, en fazla 60 MB), name (harf, rakam, tire). Ayni ad varsa uzerine yazar. */
export async function POST(request: Request) {
  return handle(async () => {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("Dosya gerekli (form alani: file)");
    const voices = await saveReferenceVoice(String(form.get("name") || ""), Buffer.from(await file.arrayBuffer()));
    return { voices };
  });
}

export async function DELETE(request: Request) {
  return handle(async () => {
    const id = new URL(request.url).searchParams.get("id") || "";
    return { voices: await deleteReferenceVoice(id) };
  });
}
