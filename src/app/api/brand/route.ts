import { handle } from "@/server/lib/api";
import { HttpError } from "@/server/lib/api";
import { sniffError } from "@/server/lib/file-sniff";
import { BRAND_KINDS, brandSummary, removeBrandFile, saveBrandFile, type BrandKind } from "@/server/services/brand";

export const runtime = "nodejs";

function parseKind(value: unknown): BrandKind {
  const kind = String(value || "");
  if (!(BRAND_KINDS as readonly string[]).includes(kind)) throw new Error("Gecersiz tur (intro, outro, watermark, font)");
  return kind as BrandKind;
}

/** Kanal kimligi dosyalari (tum projelerde ortak). */
export async function GET() {
  return handle(async () => brandSummary());
}

/** form: kind=intro|outro|watermark|font, file */
export async function POST(request: Request) {
  return handle(async () => {
    const formData = await request.formData();
    const kind = parseKind(formData.get("kind"));
    const file = formData.get("file");
    if (!(file instanceof File)) throw new Error("Dosya bulunamadi (form alani: file)");
    if (file.size > 30 * 1024 * 1024) throw new HttpError(400, "Dosya 30 MB'tan büyük olamaz");
    const buffer = Buffer.from(await file.arrayBuffer());
    const bad = sniffError(buffer, kind === "font" ? ["font"] : ["image", "video"], file.name);
    if (bad) throw new HttpError(400, bad);
    saveBrandFile(kind, { name: file.name, buffer });
    return brandSummary();
  });
}

/** ?kind=intro  ya da  ?kind=font&name=tsl-title.ttf */
export async function DELETE(request: Request) {
  return handle(async () => {
    const url = new URL(request.url);
    removeBrandFile(parseKind(url.searchParams.get("kind")), url.searchParams.get("name") || undefined);
    return brandSummary();
  });
}
