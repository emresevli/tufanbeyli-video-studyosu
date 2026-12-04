import { handle } from "@/server/lib/api";
import { HttpError } from "@/server/lib/api";
import { sniffError } from "@/server/lib/file-sniff";
import { refreshAfterImageUpload } from "@/server/services/longform";
import { clearUploadedImages, saveUploadedImages } from "@/server/services/longform-uploads";

export const runtime = "nodejs";
export const maxDuration = 1800;

type Params = { params: Promise<{ id: string }> };

/**
 * Kendi gorsellerim (form alani: files). replace=1 ise once eskiler silinir.
 * Dosya adi sahneyi soyler: S01.png, S01b.png ... (sahne isaretli senaryoda).
 */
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
      const err = sniffError(f.buffer, ["image", "video"], f.name);
      if (err) throw new HttpError(400, err);
    }
    const saved = await saveUploadedImages(id, files, { replace: formData.get("replace") === "1" });
    const assignment = await refreshAfterImageUpload(id);
    return { ...saved, assignment };
  });
}

export async function DELETE(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    await clearUploadedImages(id);
    return { cleared: true };
  });
}
