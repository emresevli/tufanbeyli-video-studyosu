import { handle } from "@/server/lib/api";
import { HttpError } from "@/server/lib/api";
import { sniffError } from "@/server/lib/file-sniff";
import { clearUploadedVoice, saveUploadedVoice } from "@/server/services/longform-uploads";

export const runtime = "nodejs";
export const maxDuration = 1800;

type Params = { params: Promise<{ id: string }> };

/** Kendi sesim: bir veya birden cok ses dosyasi (form alani: files), secilen sirayla birlesir. */
export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const formData = await request.formData();
    const entries = formData.getAll("files").filter((f): f is File => f instanceof File);
    if (entries.length === 0) throw new Error("Dosya bulunamadi (form alani: files)");
    const files = await Promise.all(
      entries.map(async (file) => ({ name: file.name, buffer: Buffer.from(await file.arrayBuffer()) }))
    );
    for (const f of files) {
      const err = sniffError(f.buffer, ["audio", "video"], f.name);
      if (err) throw new HttpError(400, err);
    }
    return saveUploadedVoice(id, files);
  });
}

export async function DELETE(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    await clearUploadedVoice(id);
    return { cleared: true };
  });
}
